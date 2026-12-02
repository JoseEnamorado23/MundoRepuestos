"""Historial demo realista: `python -m app.cli datos-demo --historial --dias 60`. Solo desarrollo y demostración.

Genera ~N días de operación de la tienda de la demo con un patrón creíble y, sobre todo, **pasando por los mismos
servicios y casos de uso que la API** (ventas, turnos, devoluciones, entradas de mercancía, worker fiscal, revisiones…),
así que cada operación deja su kardex, su evento en el outbox y su auditoría. Para fechar en el pasado usa el reloj
inyectable de `app/core/reloj.py` (solo existe cuando ENV != produccion y la API no lo expone).

Patrón (sembrado y determinista: la misma `semilla` da el mismo historial):

* más ventas los sábados (45-60), menos los domingos (20-28), entre semana 25-45; horas pico a media mañana y en la tarde;
* ticket de repuestos: 1-4 líneas (más a clientes con NIT), 20 % de las ventas las arma el vendedor y las cobra el cajero;
* pagos: efectivo, tarjeta, QR/transferencia y mixtos; clientes con NIT y con cédula entre los clientes de la demo;
* un turno por día (a veces dividido en dos cajeros), con retiros de caja, algunas diferencias de arqueo pequeñas que
  quedan en revisión posterior (las antiguas ya revisadas por el propietario; las dos últimas SIN revisar);
* devoluciones ocasionales con su nota crédito; entradas de mercancía que reponen lo que baja del mínimo;
* documentos fiscales aceptados por el proveedor SIMULADO (rango de numeración propio, para no chocar con el worker
  que atienda la demo en vivo) y 2 facturas rechazadas recientes para mostrar «corregir y reemitir»;
* hoy: ventas hasta hace un par de minutos y el turno de hoy ABIERTO; una solicitud de autorización remota pendiente.

Idempotente: si la sede ya tiene ventas confirmadas no hace nada. El catálogo, los precios y el stock inicial se crean
fechados el día anterior al inicio del historial, de modo que los precios ya estaban vigentes cuando se vendió.
"""

from __future__ import annotations

import logging
import math
import random
import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal
from types import SimpleNamespace
from zoneinfo import ZoneInfo

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.aplicacion import demo
from app.aplicacion import turnos as uc_turnos
from app.aplicacion import ventas as uc_ventas
from app.aplicacion.devoluciones import registrar_devolucion
from app.core import reloj
from app.core.base import uuid7
from app.core.config import get_settings
from app.core.db import get_sessionmaker
from app.core.errores import ErrorDominio, ReglaNegocio
from app.modules.auditoria import revisiones as svc_rev
from app.modules.auditoria.models import Revision
from app.modules.cajas import servicios as svc_cajas
from app.modules.cajas import solicitudes as svc_solicitudes
from app.modules.cajas import turnos as svc_turnos
from app.modules.cajas.models import Dispositivo, MotivoMovimientoCaja
from app.modules.catalogo.models import Precio, Producto
from app.modules.fiscal.proveedores.simulado import ProveedorFiscalSimulado
from app.modules.identidad.models import Empleado, Tercero
from app.modules.identidad.servicios import permisos_de
from app.modules.inventario import servicios as svc_inv
from app.modules.inventario.models import Existencia
from app.modules.organizacion import configuracion as cfg_sede
from app.modules.organizacion.servicios import nodo_como
from app.modules.ventas.models import MotivoDevolucion, Venta
from app.modules.ventas.schemas import DevolucionIn, DevolucionItemIn, EsperaIn, LineaIn, PagoIn, VentaIn
from app.workers.fiscal import ejecutar_ciclo

log = logging.getLogger("historial_demo")
ZONA = ZoneInfo("America/Bogota")
PRIMER_CONSECUTIVO_HISTORIAL = 980_000_000  # el worker de la demo en vivo numera desde 990 000 000
EFECTIVO, TARJETA_CREDITO, TARJETA_DEBITO, QR, TRANSFERENCIA = "10", "48", "49", "47", "42"
MARGEN_HOY = timedelta(minutes=3)  # lo generado hoy termina un poco antes de «ahora»: lo real siempre queda después

# ventas por día de la semana (lunes=0): media y amplitud del ruido
BASE_VENTAS = {0: 30, 1: 29, 2: 32, 3: 33, 4: 40, 5: 52, 6: 22}
# pesos por hora (hora local) según el tipo de día: pico a media mañana y en la tarde, valle al almuerzo
HORAS_SEMANA = {8: 2, 9: 4, 10: 8, 11: 9, 12: 4, 13: 3, 14: 5, 15: 8, 16: 8, 17: 5}
HORAS_SABADO = {8: 4, 9: 9, 10: 11, 11: 11, 12: 8, 13: 6, 14: 8, 15: 6}
HORAS_DOMINGO = {9: 4, 10: 8, 11: 8, 12: 6}
APERTURA = {5: (7.9, 16.2), 6: (8.9, 13.2)}  # sábado, domingo; el resto 7.9 - 18.2
PAGOS_PESOS = (("efectivo", 52), ("tarjeta", 20), ("qr", 9), ("transferencia", 6), ("mixto", 13))


@dataclass
class ResumenHistorial:
    dias: int = 0
    ventas: int = 0
    omitidas: int = 0
    devoluciones: int = 0
    turnos: int = 0
    entradas: int = 0
    retiros: int = 0
    rechazadas: int = 0
    revisiones_pendientes: int = 0
    desde: date | None = None
    hasta: date | None = None
    ya_existia: bool = False
    solicitud_remota_id: uuid.UUID | None = None
    dispositivo_nombre: str = ""
    token_dispositivo: str | None = None  # solo si este comando CREÓ el dispositivo (el token se muestra una única vez)
    nodo_edge_id: uuid.UUID | None = None
    sede_id: uuid.UUID | None = None
    caja_id: uuid.UUID | None = None
    total_vendido: Decimal = Decimal(0)


@dataclass
class _Producto:
    id: uuid.UUID
    sku: str
    precio: Decimal
    stock: Decimal
    minimo: Decimal
    peso: float


@dataclass
class _VentaHecha:
    id: uuid.UUID
    at: datetime
    items: list[tuple[uuid.UUID, Decimal, Decimal]]  # (venta_item_id, cantidad, total_linea)
    pago: str
    fiscal_ok: bool = True


@dataclass
class _Ctx:
    Sesion: object
    rng: random.Random
    cfg: object
    proveedor: ProveedorFiscalSimulado
    almacen: object
    sede_id: uuid.UUID
    caja_id: uuid.UUID
    bodega_id: uuid.UUID
    dispositivo_id: uuid.UUID
    actores: dict[str, SimpleNamespace]
    clientes: list[uuid.UUID]
    clientes_nit: list[uuid.UUID]
    productos: list[_Producto] = field(default_factory=list)
    recientes: list[_VentaHecha] = field(default_factory=list)
    motivos_retiro: list[str] = field(default_factory=list)
    motivo_ingreso: str | None = None
    motivos_devolucion: list[str] = field(default_factory=list)
    resumen: ResumenHistorial = field(default_factory=ResumenHistorial)
    pendientes_fiscal: int = 0
    contador_factura: int = 0
    diferencias: dict = field(default_factory=dict)  # (día, nº de turno) -> diferencia de arqueo en efectivo
    forzar_rechazos: set = field(default_factory=set)  # (día, nº de venta del día) cuya FE se rechaza


# ----------------------------------------------------------------------------------------------- utilidades
@contextmanager
def _tx(Sesion) -> Iterator[Session]:
    s = Sesion()
    try:
        yield s
        s.commit()
    except BaseException:
        s.rollback()
        raise
    finally:
        s.close()


def _local(dia: date, hora: float) -> datetime:
    """`dia` a la `hora` decimal (13.5 = 13:30) en hora de Bogotá, como instante UTC."""
    return (datetime.combine(dia, time(0, 0), tzinfo=ZONA) + timedelta(hours=hora)).astimezone(UTC)


def _ponderado(rng: random.Random, pesos: tuple[tuple[str, int], ...]) -> str:
    return rng.choices([p[0] for p in pesos], weights=[p[1] for p in pesos])[0]


def _actor(emp, permisos, ctx_ids) -> SimpleNamespace:
    sede_id, caja_id, dispositivo_id = ctx_ids
    pos = SimpleNamespace(empleado=emp, dispositivo_id=dispositivo_id, caja_id=caja_id, sede_id=sede_id)
    return SimpleNamespace(empleado=emp, permisos=frozenset(permisos), canal="pos", pos=pos)


def _redondea(x: Decimal) -> Decimal:
    return x.quantize(Decimal("0.01"))


def _proximo_mil(x: Decimal) -> Decimal:
    return Decimal(math.ceil(x / 1000) * 1000)


# ----------------------------------------------------------------------------------------------- plan del día
def _horas(dia: date) -> dict[int, int]:
    return {5: HORAS_SABADO, 6: HORAS_DOMINGO}.get(dia.weekday(), HORAS_SEMANA)


def _instantes_de_ventas(rng: random.Random, dia: date, tendencia: float, hasta: datetime | None) -> list[datetime]:
    base = BASE_VENTAS[dia.weekday()] * tendencia
    n = int(round(rng.gauss(base, base * 0.14)))
    n = max(20, min(60, n))
    pesos = _horas(dia)
    horas = rng.choices(list(pesos), weights=list(pesos.values()), k=n)
    instantes = sorted(_local(dia, h + rng.random()) for h in horas)
    if hasta is not None:
        instantes = [t for t in instantes if t < hasta]
    return instantes


# ----------------------------------------------------------------------------------------------- catálogo en memoria
def _cargar_productos(ctx: _Ctx) -> None:
    """Productos vendibles con precio y stock actual de la bodega de la caja; la popularidad sigue una ley de potencias."""
    with _tx(ctx.Sesion) as db:
        ahora = reloj.ahora_bd(db)
        filas = db.execute(
            select(Producto.id, Producto.sku, Precio.precio, Existencia.cantidad_disponible, Producto.stock_minimo)
            .join(Precio, Precio.producto_id == Producto.id)
            .join(Existencia, (Existencia.producto_id == Producto.id) & (Existencia.bodega_id == ctx.bodega_id))
            .where(
                Producto.activo.is_(True),
                Producto.es_inventariable.is_(True),
                Precio.sede_id.is_(None),
                Precio.vigente_hasta.is_(None),
                Precio.vigente_desde <= ahora,
            )
            .order_by(Producto.sku)
        ).all()
    rng = random.Random(7)
    orden = list(range(len(filas)))
    rng.shuffle(orden)
    rango = {i: r for r, i in enumerate(orden)}
    ctx.productos = [
        _Producto(pid, sku, Decimal(precio), Decimal(stock), Decimal(minimo or 0), 1.0 / (1 + rango[i]) ** 0.75)
        for i, (pid, sku, precio, stock, minimo) in enumerate(filas)
    ]


# ----------------------------------------------------------------------------------------------- venta
def _armar_lineas(ctx: _Ctx, n_lineas: int) -> list[tuple[_Producto, Decimal, Decimal]]:
    rng = ctx.rng
    disponibles = [p for p in ctx.productos if p.stock >= 1]
    elegidos: list[tuple[_Producto, Decimal, Decimal]] = []
    usados: set[uuid.UUID] = set()
    for _ in range(n_lineas):
        p = rng.choices(disponibles, weights=[x.peso for x in disponibles])[0]
        if p.id in usados:
            continue
        usados.add(p.id)
        barato = p.precio < 40_000
        cantidad = Decimal(rng.choice((1, 1, 1, 2, 2, 3, 4) if barato else (1, 1, 1, 1, 2)))
        cantidad = min(cantidad, p.stock.to_integral_value(rounding="ROUND_FLOOR"))
        if cantidad < 1:
            continue
        desc = Decimal(5) if rng.random() < 0.06 else Decimal(0)  # el tope del cajero es 5 %
        elegidos.append((p, cantidad, desc))
    return elegidos


def _total_linea(p: _Producto, cantidad: Decimal, desc: Decimal) -> Decimal:
    bruto = _redondea(cantidad * p.precio)
    return bruto - _redondea(bruto * desc / 100)


def _pagos(ctx: _Ctx, total: Decimal) -> tuple[list[PagoIn], str]:
    tipo = _ponderado(ctx.rng, PAGOS_PESOS)
    ref = f"{ctx.rng.randrange(10**6):06d}"
    if tipo == "efectivo":
        recibido = _proximo_mil(total) if ctx.rng.random() < 0.7 else _proximo_mil(total) + Decimal(5000)
        return [PagoIn(medio_pago_codigo=EFECTIVO, valor_recibido=recibido)], "efectivo"
    if tipo == "tarjeta":
        cod = ctx.rng.choice((TARJETA_CREDITO, TARJETA_DEBITO))
        return [PagoIn(medio_pago_codigo=cod, valor=total, referencia=ref, canal_pago="datafono",
                       ultimos_digitos=f"{ctx.rng.randrange(10**4):04d}", franquicia=ctx.rng.choice(("VISA", "MASTERCARD")))], "tarjeta"  # fmt: skip
    if tipo == "qr":
        return [PagoIn(medio_pago_codigo=QR, valor=total, referencia=f"QR{ref}", canal_pago="qr")], "qr"
    if tipo == "transferencia":
        return [PagoIn(medio_pago_codigo=TRANSFERENCIA, valor=total, referencia=f"TR{ref}")], "transferencia"
    tarjeta = Decimal(math.floor(total * Decimal("0.6") / 1000) * 1000)
    if tarjeta < 1000 or total - tarjeta < 1:
        return [PagoIn(medio_pago_codigo=EFECTIVO, valor_recibido=_proximo_mil(total))], "efectivo"
    resto = total - tarjeta
    return [
        PagoIn(medio_pago_codigo=TARJETA_CREDITO, valor=tarjeta, referencia=ref, canal_pago="datafono"),
        PagoIn(medio_pago_codigo=EFECTIVO, valor_recibido=_proximo_mil(resto)),
    ], "mixto"


def _vender(ctx: _Ctx, cajero: SimpleNamespace, instante: datetime, *, forzar_nit: bool = False) -> _VentaHecha | None:
    rng = ctx.rng
    con_nit = forzar_nit or rng.random() < 0.06
    cliente = None
    if con_nit and ctx.clientes_nit:
        cliente = rng.choice(ctx.clientes_nit)
    elif rng.random() < 0.10 and ctx.clientes:
        cliente = rng.choice(ctx.clientes)
    n = rng.choice((2, 3, 4, 5)) if con_nit else rng.choices((1, 2, 3, 4), weights=(38, 34, 20, 8))[0]
    lineas = _armar_lineas(ctx, n)
    if not lineas:
        return None
    total = sum((_total_linea(p, c, d) for p, c, d in lineas), Decimal(0))
    pagos, tipo_pago = _pagos(ctx, total)
    vid = uuid7()
    lin_in = [LineaIn(producto_id=p.id, cantidad=c, descuento_pct=d) for p, c, d in lineas]
    por_vendedor = rng.random() < 0.20
    with reloj.fijar(instante):
        with _tx(ctx.Sesion) as db:
            if por_vendedor:
                armado = instante - timedelta(seconds=rng.randint(40, 240))
                with reloj.fijar(armado):
                    uc_ventas.suspender_venta(
                        db, ctx.actores["vendedor"], EsperaIn(id=vid, tercero_id=cliente, lineas=lin_in)
                    )
                    db.flush()
            det = uc_ventas.confirmar_venta(db, cajero, VentaIn(id=vid, tercero_id=cliente, lineas=lin_in, pagos=pagos))
            hecho = _VentaHecha(vid, instante, [(i.id, i.cantidad, i.total_linea) for i in det.items], tipo_pago)
            ctx.resumen.total_vendido += det.venta.total
    for p, c, _ in lineas:
        p.stock -= c
    return hecho


# ----------------------------------------------------------------------------------------------- fiscal
def _procesar_fiscal(ctx: _Ctx, instante: datetime) -> None:
    with reloj.fijar(instante):
        ejecutar_ciclo(ctx.proveedor, ctx.cfg, ctx.almacen)
    ctx.pendientes_fiscal = 0


# ----------------------------------------------------------------------------------------------- devolución
def _devolver(ctx: _Ctx, cajero: SimpleNamespace, instante: datetime) -> bool:
    candidatas = [
        v
        for v in ctx.recientes
        if v.fiscal_ok and v.at < instante - timedelta(minutes=20) and instante - v.at < timedelta(days=3)
    ]
    if not candidatas or not ctx.motivos_devolucion:
        return False
    v = ctx.rng.choice(candidatas)
    item_id, cantidad, total = ctx.rng.choice(v.items)
    precio_unit = total / cantidad
    if precio_unit > Decimal(150_000):  # por encima de 200 000 la política pide supervisor: la demo no lo necesita
        return False
    ctx.recientes.remove(v)
    reembolso = "efectivo" if v.pago in ("efectivo", "mixto") else "medio_original"
    with reloj.fijar(instante):
        with _tx(ctx.Sesion) as db:
            try:
                registrar_devolucion(
                    db,
                    cajero,
                    DevolucionIn(
                        id=uuid7(),
                        venta_id=v.id,
                        motivo_codigo=ctx.rng.choice(ctx.motivos_devolucion),
                        observaciones="Devolución de la demo",
                        items=[DevolucionItemIn(venta_item_id=item_id, cantidad=Decimal(1), destino="vendible")],
                        reembolso=reembolso,
                        referencia_reembolso=None if reembolso == "efectivo" else f"RV{ctx.rng.randrange(10**6):06d}",
                    ),
                )
            except ErrorDominio as e:
                log.warning("devolución omitida: %s", e.detail)
                db.rollback()
                return False
    ctx.resumen.devoluciones += 1
    return True


# ----------------------------------------------------------------------------------------------- turno
def _abrir_turno(ctx: _Ctx, cajero: SimpleNamespace, instante: datetime, base: Decimal) -> uuid.UUID:
    with reloj.fijar(instante), _tx(ctx.Sesion) as db:
        t = uc_turnos.abrir_turno(db, cajero, base)
        ctx.resumen.turnos += 1
        return t.id


def _movimiento(ctx: _Ctx, cajero: SimpleNamespace, instante: datetime, tipo: str, valor: Decimal) -> None:
    motivo = ctx.rng.choice(ctx.motivos_retiro) if tipo == "retiro" else ctx.motivo_ingreso
    if motivo is None:
        return
    with reloj.fijar(instante), _tx(ctx.Sesion) as db:
        uc_turnos.registrar_movimiento_caja(
            db,
            cajero,
            tipo=tipo,
            valor=valor,
            motivo_codigo=motivo,
            descripcion="Movimiento de la demo" if motivo == "otro" else None,
            autorizacion_id=None,
        )
    if tipo == "retiro":
        ctx.resumen.retiros += 1


def _cerrar_turno(ctx: _Ctx, cajero: SimpleNamespace, instante: datetime, diferencia: Decimal) -> None:
    """Conteo ciego: lo esperado más una diferencia pequeña en efectivo (0 = cuadra). Las tarjetas siempre cuadran."""
    with reloj.fijar(instante), _tx(ctx.Sesion) as db:
        turno = svc_turnos.bloquear_turno_del_cajero(db, cajero.pos)
        from app.modules.ventas.servicios import totales_turno

        esperado, _ = svc_turnos.calcular_esperado(db, turno, totales_turno(db, turno.id))
        efectivo = svc_turnos.codigo_efectivo(db)
        conteo = {m: v for m, v in esperado.items()}
        conteo[efectivo] = max(Decimal(0), esperado[efectivo] + diferencia)
        uc_turnos.cerrar_turno(db, cajero, conteo=conteo, observaciones=None)


# ----------------------------------------------------------------------------------------------- entradas
def _reponer(ctx: _Ctx, instante: datetime, *, hasta_tope: bool = True) -> None:
    """Entrada de mercancía (compra simple) de lo que bajó del mínimo: el propietario la registra por el servicio."""
    bajos = [p for p in ctx.productos if p.minimo > 0 and p.stock < p.minimo]
    if not bajos:
        return
    ctx.rng.shuffle(bajos)
    bajos = bajos[: ctx.rng.randint(8, 18)]
    with reloj.fijar(instante), _tx(ctx.Sesion) as db:
        costos = dict(
            db.execute(
                select(Existencia.producto_id, Existencia.costo_promedio).where(
                    Existencia.bodega_id == ctx.bodega_id, Existencia.producto_id.in_([p.id for p in bajos])
                )
            ).all()
        )
        lineas = []
        for p in bajos:
            costo = Decimal(costos.get(p.id) or p.precio * Decimal("0.55"))
            costo = (costo * Decimal(str(round(ctx.rng.uniform(0.98, 1.05), 3)))).quantize(Decimal("0.0001"))
            cantidad = (p.minimo * 3 + Decimal(ctx.rng.randint(0, 8))).to_integral_value()
            lineas.append(dict(producto_id=p.id, cantidad=cantidad, costo_unitario=costo))
        ctx.contador_factura += 1
        svc_inv.registrar_entrada(
            db,
            ctx.actores["propietario"].empleado.id,
            bodega_id=ctx.bodega_id,
            tercero_id=None,
            numero_factura=f"FV-{1000 + ctx.contador_factura}",
            lineas=lineas,
            observaciones="Reposición de la demo",
        )
    for ln, p in zip(lineas, bajos, strict=True):
        p.stock += ln["cantidad"]
    ctx.resumen.entradas += 1


# ----------------------------------------------------------------------------------------------- un día
def _dia(ctx: _Ctx, dia: date, indice: int, total_dias: int, hoy: date, ahora_real: datetime) -> None:
    rng = ctx.rng
    tendencia = 0.92 + 0.16 * indice / max(1, total_dias - 1)  # el negocio crece un poco
    limite = ahora_real - MARGEN_HOY if dia == hoy else None
    ventas_t = _instantes_de_ventas(rng, dia, tendencia, limite)
    if not ventas_t:
        return
    ini_h, fin_h = APERTURA.get(dia.weekday(), (7.9, 18.2))
    apertura, cierre = _local(dia, ini_h), _local(dia, fin_h)
    domingo = dia.weekday() == 6
    dividido = not domingo and dia.weekday() < 5 and dia != hoy and rng.random() < 0.16
    corte = _local(dia, 13.0)
    turnos = [("propietario" if domingo else "cajero", apertura, corte if dividido else cierre)]
    if dividido:
        turnos.append(("propietario", corte, cierre))

    ultimos = dia >= hoy - timedelta(days=6)
    for k, (quien, t_ini, t_fin) in enumerate(turnos):
        cajero = ctx.actores[quien]
        tramo = [t for t in ventas_t if t_ini < t < t_fin] if dividido else [t for t in ventas_t if t > t_ini]
        if not tramo and dia != hoy:
            continue
        _abrir_turno(ctx, cajero, t_ini + timedelta(minutes=1), Decimal(rng.choice((50_000, 80_000, 100_000, 120_000))))
        retiro_hecho = False
        for j, t in enumerate(tramo):
            # el rechazo forzado: dos FE recientes a clientes con NIT
            forzar = (dia, j) in ctx.forzar_rechazos
            hecho = _vender(ctx, cajero, t, forzar_nit=forzar)
            if hecho is None:
                ctx.resumen.omitidas += 1
                continue
            ctx.resumen.ventas += 1
            ctx.recientes.append(hecho)
            if forzar:
                hecho.fiscal_ok = False
                with _tx(ctx.Sesion) as db:
                    from app.modules.fiscal.models import DocumentoFiscal

                    doc_id = db.scalar(select(DocumentoFiscal.id).where(DocumentoFiscal.venta_id == hecho.id))
                ctx.proveedor.rechazar(doc_id)
                ctx.resumen.rechazadas += 1
            ctx.pendientes_fiscal += 1
            if ctx.pendientes_fiscal >= 6 or forzar:
                _procesar_fiscal(ctx, t + timedelta(seconds=5))
            if not retiro_hecho and t.astimezone(ZONA).hour >= 12 and rng.random() < 0.5:
                _movimiento(
                    ctx,
                    cajero,
                    t + timedelta(minutes=2),
                    "retiro",
                    Decimal(rng.choice((100_000, 150_000, 200_000, 250_000))),
                )
                retiro_hecho = True
            if rng.random() < 0.022:
                _devolver(ctx, cajero, t + timedelta(minutes=rng.randint(25, 70)))
        _procesar_fiscal(ctx, (tramo[-1] if tramo else t_ini) + timedelta(minutes=1))
        if dia == hoy:
            continue  # el turno de hoy queda ABIERTO (la demo en vivo lo continúa)
        diferencia = ctx.diferencias.get((dia, k), Decimal(0))
        _cerrar_turno(ctx, cajero, t_fin + timedelta(minutes=rng.randint(4, 20)), diferencia)
    # reposición: lunes y jueves, salvo la última semana (así quedan productos bajo el mínimo para la alerta)
    if dia.weekday() in (0, 3) and not ultimos and dia != hoy:
        _reponer(ctx, _local(dia, 9.2))
    ctx.recientes = [v for v in ctx.recientes if v.at > _local(dia, 0) - timedelta(days=4)]
    ctx.resumen.dias += 1


# ----------------------------------------------------------------------------------------------- orquestación
def _planificar(ctx: _Ctx, dias: list[date], hoy: date) -> None:
    """Qué días tienen diferencia de arqueo y qué ventas se rechazan (decidido de antemano, con la semilla)."""
    rng = ctx.rng
    for d in dias:
        if d == hoy:
            continue
        if rng.random() < 0.22:
            signo = -1 if rng.random() < 0.7 else 1
            ctx.diferencias[(d, 0)] = Decimal(signo * rng.choice((1_000, 2_000, 5_000, 10_000, 15_000)))
    cerrados = [d for d in dias if d != hoy]
    # las dos últimas diferencias quedan sin revisar: garantiza al menos dos diferencias en los últimos 8 días
    for d in cerrados[-8:][::-4][:2]:
        ctx.diferencias.setdefault((d, 0), Decimal(-5_000))
    if len(cerrados) >= 4:
        ctx.forzar_rechazos.add((cerrados[-1], 4))  # ayer
        ctx.forzar_rechazos.add((cerrados[-3], 6))  # hace 3 días


def _revisar_antiguas(ctx: _Ctx, hoy: date) -> int:
    """El propietario ya revisó las revisiones posteriores antiguas; quedan SIN revisar las dos últimas."""
    with _tx(ctx.Sesion) as db:
        pendientes = list(
            db.execute(
                select(Revision.id, Revision.created_at)
                .where(Revision.sede_id == ctx.sede_id, Revision.estado == "pendiente")
                .order_by(Revision.created_at)
            )
        )
    a_revisar = pendientes[:-2] if len(pendientes) > 2 else []
    prop = ctx.actores["propietario"].empleado
    for rid, creada in a_revisar:
        momento = min(creada + timedelta(days=1, hours=1), reloj.ahora() - MARGEN_HOY)
        with reloj.fijar(momento), _tx(ctx.Sesion) as db:
            svc_rev.marcar_revisada(db, rid, prop.id, "Revisado: diferencia de arqueo menor, sin novedad.")
    return min(2, len(pendientes))


def _solicitud_remota(ctx: _Ctx) -> uuid.UUID | None:
    """Una solicitud de aprobación remota PENDIENTE (con el reloj real). Vence a las 24 h en la demo."""
    cajero = ctx.actores["cajero"]
    with _tx(ctx.Sesion) as db:
        cfg_sede.escribir(db, ctx.sede_id, "autorizacion.solicitud_expira_min", 1440, None)
        s = svc_solicitudes.crear_solicitud(
            db,
            cajero.pos,
            accion="pos.descuento_mayor",
            monto=Decimal("42000"),
            motivo="Cliente frecuente pide el 15 % en el juego de pastillas",
            contexto={"cliente": "Taller Automotriz El Pistón S.A.S.", "descuento_pct": 15},
            entidad_tipo=None,
            entidad_id=None,
        )
        return s.id


def _ya_hay_historial(Sesion, sede_id: uuid.UUID) -> bool:
    with _tx(Sesion) as db:
        return bool(
            db.scalar(
                select(func.count()).select_from(Venta).where(Venta.sede_id == sede_id, Venta.estado == "confirmada")
            )
        )


def generar(*, dias: int = 60, semilla: int = 2026, dispositivo_nombre: str = "POS demo") -> ResumenHistorial:
    """Siembra la demo base + catálogo (fechados antes del inicio) y genera el historial. Ver el docstring del módulo."""
    cfg = get_settings()
    if cfg.es_produccion:
        raise ReglaNegocio(
            "datos-demo --historial está bloqueado cuando ENV=produccion.", code="bloqueado_en_produccion"
        )
    if not 7 <= dias <= 366:
        raise ReglaNegocio("--dias debe estar entre 7 y 366.", code="dias_invalidos")
    Sesion = get_sessionmaker()
    ahora_real = datetime.now(UTC)
    hoy = ahora_real.astimezone(ZONA).date()
    primer_dia = hoy - timedelta(days=dias - 1)
    t_base = _local(primer_dia - timedelta(days=1), 12.0)

    # --- base y catálogo, fechados el día anterior al inicio (los precios ya estaban vigentes al vender) ---
    with reloj.fijar(t_base):
        with _tx(Sesion) as db:
            base = demo.sembrar(db, catalogo=True)
    resumen = ResumenHistorial(desde=primer_dia, hasta=hoy, dispositivo_nombre=dispositivo_nombre)
    resumen.nodo_edge_id, resumen.sede_id, resumen.caja_id = base.nodo_edge_id, base.sede_id, base.caja_id
    with nodo_como(base.nodo_edge_id):
        if _ya_hay_historial(Sesion, base.sede_id):
            resumen.ya_existia = True
            return resumen
        with _tx(Sesion) as db:
            primer_precio = db.scalar(select(func.min(Precio.vigente_desde)))
            if primer_precio is not None and primer_precio > t_base + timedelta(hours=12):
                raise ReglaNegocio(
                    "El catálogo de esta base de datos se cargó DESPUÉS del inicio del historial, así que no hay "
                    "precios vigentes en el pasado. Recree la base con `python -m app.cli demo-reiniciar`.",
                    code="catalogo_posterior",
                )
        return _generar(Sesion, cfg, base, resumen, dias, semilla, dispositivo_nombre, hoy, ahora_real)


def _generar(Sesion, cfg, base, resumen, dias, semilla, dispositivo_nombre, hoy, ahora_real) -> ResumenHistorial:
    from app.core.almacenamiento import get_almacenamiento

    rng = random.Random(semilla)
    with reloj.fijar(_local(hoy - timedelta(days=dias), 12.5)):
        with _tx(Sesion) as db:
            empleados = {
                clave: db.get(Empleado, eid)
                for clave, eid in (
                    ("cajero", base.cajero_id),
                    ("propietario", base.propietario_id),
                    ("vendedor", base.vendedor_id),
                )
            }
            disp = db.scalar(
                select(Dispositivo).where(
                    Dispositivo.caja_id == base.caja_id,
                    Dispositivo.nombre == dispositivo_nombre,
                    Dispositivo.estado == "activo",
                )
            )
            if disp is None:
                disp, resumen.token_dispositivo = svc_cajas.crear_dispositivo(
                    db, base.caja_id, dispositivo_nombre, base.propietario_id
                )
            ids = (base.sede_id, base.caja_id, disp.id)
            actores = {c: _actor(e, permisos_de(db, e.id), ids) for c, e in empleados.items()}
            terceros = list(
                db.execute(
                    select(Tercero.id, Tercero.tipo_documento_codigo).where(
                        Tercero.numero_documento.in_(["901234567", "800123456", "79123456", "52123456", "1020304050"])
                    )
                )
            )
            motivos_mov = list(
                db.execute(
                    select(MotivoMovimientoCaja.codigo, MotivoMovimientoCaja.tipo).where(MotivoMovimientoCaja.activo)
                )
            )
            motivos_dev = list(db.scalars(select(MotivoDevolucion.codigo).where(MotivoDevolucion.activo)))
    ctx = _Ctx(
        Sesion=Sesion,
        rng=rng,
        cfg=cfg,
        proveedor=ProveedorFiscalSimulado(primer_consecutivo=PRIMER_CONSECUTIVO_HISTORIAL),
        almacen=get_almacenamiento(),
        sede_id=base.sede_id,
        caja_id=base.caja_id,
        bodega_id=base.bodega_id,
        dispositivo_id=disp.id,
        actores=actores,
        clientes=[t for t, td in terceros if td != "31"],
        clientes_nit=[t for t, td in terceros if td == "31"],
        motivos_retiro=[c for c, t in motivos_mov if t in ("retiro", "ambos") and c != "otro"]
        or [c for c, t in motivos_mov if t in ("retiro", "ambos")],
        motivo_ingreso=next((c for c, t in motivos_mov if t in ("ingreso", "ambos")), None),
        motivos_devolucion=motivos_dev,
        resumen=resumen,
    )
    _cargar_productos(ctx)
    lista_dias = [hoy - timedelta(days=dias - 1 - i) for i in range(dias)]
    _planificar(ctx, lista_dias, hoy)
    for i, dia in enumerate(lista_dias):
        _dia(ctx, dia, i, dias, hoy, ahora_real)
        if (i + 1) % 10 == 0:
            log.info("historial demo: %s/%s días, %s ventas", i + 1, dias, ctx.resumen.ventas)
    resumen.revisiones_pendientes = _revisar_antiguas(ctx, hoy)
    resumen.solicitud_remota_id = _solicitud_remota(ctx)
    return resumen
