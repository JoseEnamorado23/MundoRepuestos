"""Casos de uso de lectura para el backoffice: pantalla «Hoy» y reportes de ventas/utilidad.

Todo son agregaciones SQL (una consulta por bloque, sin recorrer filas en Python). Las fechas son calendario de
America/Bogota; el rango se traduce a instantes (`confirmada_at >= inicio AND < fin`) para usar los índices por fecha.

Reglas de cifras:

* «Ventas» de una fecha = ventas confirmadas ese día (`ventas.total`, con IVA y redondeo).
* Los reportes por línea (producto, categoría, marca, vendedor, día) suman las líneas de venta y RESTAN las líneas de
  devolución en la fecha de la devolución. La utilidad bruta usa la base gravable (sin IVA) menos el costo snapshot
  (`cantidad * costo_unitario`) de cada línea: nada se recalcula desde los maestros.
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

from sqlalchemy import Date, String, and_, case, cast, func, literal, literal_column, select, union_all
from sqlalchemy.orm import Session

from app.core import reloj
from app.core.errores import ReglaNegocio
from app.modules.auditoria.models import Revision
from app.modules.cajas.models import Caja, Turno
from app.modules.catalogo.models import Categoria, Marca, Producto
from app.modules.fiscal.models import AlertaFiscal
from app.modules.identidad.models import Empleado, SolicitudAutorizacion
from app.modules.inventario import consultas as inv_consultas
from app.modules.inventario.models import SolicitudInventario
from app.modules.referencia.models import MedioPago
from app.modules.ventas.models import Devolucion, DevolucionItem, Venta, VentaItem, VentaPago

ZONA = "America/Bogota"
TZ = ZoneInfo(ZONA)
CERO = Decimal("0.00")
MAX_DIAS = 366
AGRUPACIONES = ("dia", "producto", "categoria", "marca", "vendedor")


def hoy() -> date:
    return reloj.hoy()


def rango(desde: date, hasta: date) -> tuple[datetime, datetime]:
    """[desde 00:00, hasta+1 00:00) en hora de Bogotá, como instantes con zona."""
    return (
        datetime.combine(desde, time.min, tzinfo=TZ).astimezone(UTC),
        datetime.combine(hasta + timedelta(days=1), time.min, tzinfo=TZ).astimezone(UTC),
    )


def validar_rango(desde: date, hasta: date) -> None:
    if hasta < desde:
        raise ReglaNegocio("'hasta' no puede ser anterior a 'desde'.", code="rango_invalido")
    if (hasta - desde).days >= MAX_DIAS:
        raise ReglaNegocio(f"El rango máximo es de {MAX_DIAS} días.", code="rango_demasiado_largo")


def _d(x) -> Decimal:
    return x if isinstance(x, Decimal) else Decimal(str(x or 0))


# ------------------------------------------------------------------------------------------------ Hoy
def _totales_dia(db: Session, sede_id: uuid.UUID, dia: date, hasta: datetime | None = None) -> dict:
    """Totales del día de negocio; con `hasta` solo cuenta lo ocurrido ANTES de ese instante (comparación justa)."""
    ini, fin = rango(dia, dia)
    if hasta is not None:
        fin = min(fin, hasta)
    n, total = db.execute(
        select(func.count(Venta.id), func.coalesce(func.sum(Venta.total), 0)).where(
            Venta.sede_id == sede_id,
            Venta.estado == "confirmada",
            Venta.confirmada_at >= ini,
            Venta.confirmada_at < fin,
        )
    ).one()
    dev = db.scalar(
        select(func.coalesce(func.sum(Devolucion.total), 0)).where(
            Devolucion.sede_id == sede_id,
            Devolucion.estado == "confirmada",
            Devolucion.confirmada_at >= ini,
            Devolucion.confirmada_at < fin,
        )
    )
    return {
        "fecha": dia,
        "num_ventas": int(n),
        "total": _d(total),
        "devoluciones": _d(dev),
        "ticket_promedio": (_d(total) / n).quantize(Decimal("0.01")) if n else CERO,
    }


def resumen_hoy(db: Session, sede_id: uuid.UUID, fecha: date | None = None) -> dict:
    dia = fecha or hoy()
    ini, fin = rango(dia, dia)
    # Comparación justa: si «hoy» está en curso, el mismo día de la semana anterior se corta a la MISMA hora local.
    # Un día pasado (o futuro) se compara completo contra completo.
    ahora = reloj.ahora()
    parcial = dia == ahora.astimezone(TZ).date()
    corte = ahora if parcial else None
    corte_anterior = (ahora.astimezone(TZ) - timedelta(days=7)).astimezone(UTC) if parcial else None
    actual = _totales_dia(db, sede_id, dia, corte)
    anterior = _totales_dia(db, sede_id, dia - timedelta(days=7), corte_anterior)
    variacion = None
    if anterior["total"] > 0:
        variacion = ((actual["total"] - anterior["total"]) / anterior["total"] * 100).quantize(Decimal("0.1"))

    en_dia = and_(
        Venta.sede_id == sede_id, Venta.estado == "confirmada", Venta.confirmada_at >= ini, Venta.confirmada_at < fin
    )

    por_medio = [
        {"codigo": c, "nombre": n, "total": _d(t), "num_pagos": int(k)}
        for c, n, t, k in db.execute(
            select(VentaPago.medio_pago_codigo, MedioPago.nombre, func.sum(VentaPago.valor), func.count())
            .join(Venta, Venta.id == VentaPago.venta_id)
            .join(MedioPago, MedioPago.codigo == VentaPago.medio_pago_codigo)
            .where(en_dia)
            .group_by(VentaPago.medio_pago_codigo, MedioPago.nombre)
            .order_by(func.sum(VentaPago.valor).desc())
        )
    ]

    quien = func.coalesce(Venta.vendedor_id, Venta.cajero_id)
    por_vendedor = [
        {
            "empleado_id": e,
            "nombre": f"{nom} {ape}".strip() if nom else "Sin asignar",
            "num_ventas": int(k),
            "total": _d(t),
        }
        for e, nom, ape, k, t in db.execute(
            select(quien, Empleado.nombres, Empleado.apellidos, func.count(Venta.id), func.sum(Venta.total))
            .outerjoin(Empleado, Empleado.id == quien)
            .where(en_dia)
            .group_by(quien, Empleado.nombres, Empleado.apellidos)
            .order_by(func.sum(Venta.total).desc())
        )
    ]

    top = [
        {"producto_id": p, "sku": sku, "nombre": nom, "unidades": _d(u), "total": _d(t)}
        for p, sku, nom, u, t in db.execute(
            select(
                VentaItem.producto_id,
                func.min(VentaItem.sku),
                func.min(VentaItem.descripcion),
                func.sum(VentaItem.cantidad),
                func.sum(VentaItem.total_linea),
            )
            .join(Venta, Venta.id == VentaItem.venta_id)
            .where(en_dia)
            .group_by(VentaItem.producto_id)
            .order_by(func.sum(VentaItem.total_linea).desc())
            .limit(10)
        )
    ]

    # turnos abiertos: solo cuántas ventas y cuánto se ha vendido (el efectivo esperado NO se muestra: conteo ciego)
    ventas_turno = (
        select(Venta.turno_id.label("t"), func.count(Venta.id).label("n"), func.sum(Venta.total).label("total"))
        .where(Venta.estado == "confirmada", Venta.turno_id.is_not(None))
        .group_by(Venta.turno_id)
        .subquery()
    )
    turnos = [
        {
            "id": t.id,
            "caja_codigo": caja,
            "caja_nombre": cnom,
            "cajero": f"{nom} {ape}",
            "abierto_at": t.abierto_at,
            "num_ventas": int(n or 0),
            "total_ventas": _d(tot),
        }
        for t, caja, cnom, nom, ape, n, tot in db.execute(
            select(
                Turno,
                Caja.codigo,
                Caja.nombre,
                Empleado.nombres,
                Empleado.apellidos,
                ventas_turno.c.n,
                ventas_turno.c.total,
            )
            .join(Caja, Caja.id == Turno.caja_id)
            .join(Empleado, Empleado.id == Turno.abierto_por_id)
            .outerjoin(ventas_turno, ventas_turno.c.t == Turno.id)
            .where(Caja.sede_id == sede_id, Turno.estado == "abierto")
            .order_by(Turno.abierto_at)
        )
    ]

    stock_bajo = db.scalar(select(func.count()).select_from(inv_consultas.bajo_minimo(sede_id, None).subquery()))
    fiscales = db.scalar(
        select(func.count()).where(
            AlertaFiscal.sede_id == sede_id, AlertaFiscal.estado == "abierta", AlertaFiscal.tipo == "rechazado"
        )
    )
    fiscales_total = db.scalar(
        select(func.count()).where(AlertaFiscal.sede_id == sede_id, AlertaFiscal.estado == "abierta")
    )
    revisiones = db.scalar(select(func.count()).where(Revision.sede_id == sede_id, Revision.estado == "pendiente"))
    solicitudes = db.scalar(
        select(func.count()).where(
            SolicitudAutorizacion.sede_id == sede_id,
            SolicitudAutorizacion.estado == "pendiente",
            SolicitudAutorizacion.expira_at > func.now(),
        )
    )
    inventario = db.scalar(
        select(func.count()).where(
            SolicitudInventario.sede_id == sede_id, SolicitudInventario.estado == "pendiente_aprobacion"
        )
    )
    return {
        "fecha": dia,
        "hoy": actual,
        "mismo_dia_semana_anterior": anterior,
        "comparacion_parcial": parcial,
        "corte_at": ahora if parcial else None,
        "variacion_pct": variacion,
        "por_medio_pago": por_medio,
        "por_vendedor": por_vendedor,
        "top_productos": top,
        "turnos_abiertos": turnos,
        "alertas": {
            "stock_bajo": int(stock_bajo or 0),
            "fiscal_rechazados": int(fiscales or 0),
            "fiscal_abiertas": int(fiscales_total or 0),
            "revisiones_pendientes": int(revisiones or 0),
            "solicitudes_autorizacion": int(solicitudes or 0),
            "inventario_pendiente_aprobacion": int(inventario or 0),
        },
    }


# ------------------------------------------------------------------------------------------------ reportes
@dataclass
class FilaReporte:
    clave: str
    etiqueta: str
    num_ventas: int
    unidades: Decimal
    venta_neta: Decimal  # base gravable (sin IVA) neta de devoluciones
    impuesto: Decimal
    total: Decimal  # con IVA, neto de devoluciones
    costo: Decimal
    utilidad: Decimal
    margen_pct: Decimal | None


def _movimientos(sede_id: uuid.UUID, ini: datetime, fin: datetime):
    """Líneas de venta (+) y de devolución (−) del rango, con la misma forma, para agrupar de una vez."""
    ventas = (
        select(
            Venta.confirmada_at.label("fecha"),
            Venta.id.label("venta_id"),
            func.coalesce(Venta.vendedor_id, Venta.cajero_id).label("vendedor_id"),
            VentaItem.producto_id.label("producto_id"),
            VentaItem.cantidad.label("cantidad"),
            VentaItem.base_gravable.label("base"),
            VentaItem.impuesto_valor.label("impuesto"),
            VentaItem.total_linea.label("total"),
            (VentaItem.cantidad * VentaItem.costo_unitario).label("costo"),
            literal(1).label("signo"),
        )
        .join(VentaItem, VentaItem.venta_id == Venta.id)
        .where(
            Venta.sede_id == sede_id,
            Venta.estado == "confirmada",
            Venta.confirmada_at >= ini,
            Venta.confirmada_at < fin,
        )
    )
    devs = (
        select(
            Devolucion.confirmada_at.label("fecha"),
            Venta.id.label("venta_id"),
            func.coalesce(Venta.vendedor_id, Venta.cajero_id).label("vendedor_id"),
            DevolucionItem.producto_id.label("producto_id"),
            DevolucionItem.cantidad.label("cantidad"),
            DevolucionItem.base_gravable.label("base"),
            DevolucionItem.impuesto_valor.label("impuesto"),
            DevolucionItem.total_linea.label("total"),
            (DevolucionItem.cantidad * DevolucionItem.costo_unitario).label("costo"),
            literal(-1).label("signo"),
        )
        .join(DevolucionItem, DevolucionItem.devolucion_id == Devolucion.id)
        .join(Venta, Venta.id == Devolucion.venta_id)
        .where(
            Devolucion.sede_id == sede_id,
            Devolucion.estado == "confirmada",
            Devolucion.confirmada_at >= ini,
            Devolucion.confirmada_at < fin,
        )
    )
    return union_all(ventas, devs).subquery("mov")


def consulta_reporte(sede_id: uuid.UUID, desde: date, hasta: date, agrupar: str):
    """SELECT de las filas agrupadas (útil también para EXPLAIN)."""
    if agrupar not in AGRUPACIONES:
        raise ReglaNegocio(f"Agrupación inválida. Opciones: {', '.join(AGRUPACIONES)}.", code="agrupacion_invalida")
    validar_rango(desde, hasta)
    ini, fin = rango(desde, hasta)
    m = _movimientos(sede_id, ini, fin)

    if agrupar == "dia":
        clave = cast(func.timezone(ZONA, m.c.fecha), Date)
        stmt = select(cast(clave, String).label("clave"), cast(clave, String).label("etiqueta")).select_from(m)
        grupo = [clave]
    elif agrupar == "producto":
        stmt = (
            select(
                cast(Producto.id, String).label("clave"),
                (Producto.sku + literal(" · ") + Producto.nombre).label("etiqueta"),
            )
            .select_from(m)
            .join(Producto, Producto.id == m.c.producto_id)
        )
        grupo = [Producto.id, Producto.sku, Producto.nombre]
    elif agrupar == "categoria":
        stmt = (
            select(cast(Categoria.id, String).label("clave"), Categoria.nombre.label("etiqueta"))
            .select_from(m)
            .join(Producto, Producto.id == m.c.producto_id)
            .join(Categoria, Categoria.id == Producto.categoria_id)
        )
        grupo = [Categoria.id, Categoria.nombre]
    elif agrupar == "marca":
        etiqueta = func.coalesce(Marca.nombre, "Sin marca")
        stmt = (
            select(func.coalesce(cast(Marca.id, String), "sin-marca").label("clave"), etiqueta.label("etiqueta"))
            .select_from(m)
            .join(Producto, Producto.id == m.c.producto_id)
            .outerjoin(Marca, Marca.id == Producto.marca_id)
        )
        grupo = [Marca.id, Marca.nombre]
    else:  # vendedor
        etiqueta = func.coalesce(func.nullif(Empleado.nombres + literal(" ") + Empleado.apellidos, ""), "Sin asignar")
        stmt = (
            select(func.coalesce(cast(Empleado.id, String), "sin-asignar").label("clave"), etiqueta.label("etiqueta"))
            .select_from(m)
            .outerjoin(Empleado, Empleado.id == m.c.vendedor_id)
        )
        grupo = [Empleado.id, Empleado.nombres, Empleado.apellidos]

    s = m.c.signo
    venta_neta = func.sum(m.c.base * s)
    costo = func.sum(m.c.costo * s)
    stmt = stmt.add_columns(
        func.count(func.distinct(case((s == 1, m.c.venta_id)))).label("num_ventas"),
        func.sum(m.c.cantidad * s).label("unidades"),
        venta_neta.label("venta_neta"),
        func.sum(m.c.impuesto * s).label("impuesto"),
        func.sum(m.c.total * s).label("total"),
        costo.label("costo"),
        (venta_neta - costo).label("utilidad"),
    ).group_by(*grupo)
    return stmt.order_by(literal_column("clave") if agrupar == "dia" else literal_column("total").desc())


def reporte(db: Session, sede_id: uuid.UUID, desde: date, hasta: date, agrupar: str) -> list[FilaReporte]:
    filas = []
    for r in db.execute(consulta_reporte(sede_id, desde, hasta, agrupar)):
        neta, util = _d(r.venta_neta), _d(r.utilidad)
        filas.append(
            FilaReporte(
                clave=r.clave,
                etiqueta=r.etiqueta,
                num_ventas=int(r.num_ventas),
                unidades=_d(r.unidades),
                venta_neta=neta.quantize(Decimal("0.01")),
                impuesto=_d(r.impuesto).quantize(Decimal("0.01")),
                total=_d(r.total).quantize(Decimal("0.01")),
                costo=_d(r.costo).quantize(Decimal("0.01")),
                utilidad=util.quantize(Decimal("0.01")),
                margen_pct=(util / neta * 100).quantize(Decimal("0.1")) if neta else None,
            )
        )
    return filas


def totales_reporte(filas: list[FilaReporte]) -> dict:
    neta = sum((f.venta_neta for f in filas), CERO)
    util = sum((f.utilidad for f in filas), CERO)
    return {
        "unidades": sum((f.unidades for f in filas), Decimal("0")),
        "venta_neta": neta,
        "impuesto": sum((f.impuesto for f in filas), CERO),
        "total": sum((f.total for f in filas), CERO),
        "costo": sum((f.costo for f in filas), CERO),
        "utilidad": util,
        "margen_pct": (util / neta * 100).quantize(Decimal("0.1")) if neta else None,
    }
