"""Rutas de ventas POS, ventas en espera, devoluciones y terceros rápidos (/pos/...).

Los routers solo validan la entrada, llaman al caso de uso (`app.aplicacion`) y responden.
"""

from __future__ import annotations

import uuid
from datetime import date, datetime, time, timedelta
from decimal import Decimal
from typing import Annotated
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Query, Response
from pydantic import BaseModel
from sqlalchemy import select

from app.api.deps import Actor, Db, requiere_permiso, sede_efectiva
from app.api.paginacion import Pag, Pagina, paginar
from app.aplicacion import devoluciones as uc_dev
from app.aplicacion import turnos as uc_turnos
from app.aplicacion import ventas as uc
from app.aplicacion.devoluciones import DevolucionDetalle
from app.aplicacion.ventas import VentaDetalle
from app.core.errores import ReglaNegocio
from app.modules.ventas import devoluciones as svc_dev
from app.modules.ventas import servicios as svc
from app.modules.ventas.models import MotivoDevolucion
from app.modules.ventas.schemas import (
    DevolucionIn,
    DevolucionOut,
    DocumentoResumenOut,
    EsperaIn,
    EsperaResumenOut,
    EstadoFiscalVentaOut,
    LineaOut,
    TerceroOut,
    TerceroRapidoIn,
    TicketOut,
    VentaIn,
    VentaOut,
    VentaResumenOut,
)


class MotivoOut(BaseModel):
    codigo: str
    nombre: str


ZONA_NEGOCIO = ZoneInfo("America/Bogota")
router = APIRouter(prefix="/pos", tags=["ventas"])
Vende = Annotated[Actor, Depends(requiere_permiso("pos.vender", canal="pos"))]
# Cobrar (confirmar la venta, también una que estaba en espera) y devolver exigen `pos.cobrar` ADEMÁS de ser el dueño
# del turno abierto de la caja (lo comprueba el servicio). El vendedor arma ventas, no las cobra.
Cobra = Annotated[Actor, Depends(requiere_permiso("pos.cobrar", canal="pos"))]
Ve = Annotated[Actor, Depends(requiere_permiso("ventas.ver"))]


def _doc(doc) -> DocumentoResumenOut | None:
    return DocumentoResumenOut.model_validate(doc) if doc else None


def _venta_out(d: VentaDetalle, repetida: bool = False) -> VentaOut:
    v = d.venta
    lineas = []
    for it in d.items:
        dev = d.devuelto.get(it.id, Decimal("0"))
        lineas.append(
            LineaOut.model_validate(it, from_attributes=True).model_copy(
                update={"cantidad_devuelta": dev, "cantidad_devolvible": max(it.cantidad - dev, Decimal("0"))}
            )
        )
    return VentaOut.model_validate(
        {
            **{c: getattr(v, c) for c in VentaOut.model_fields if hasattr(v, c) and c not in ("lineas", "pagos")},
            "lineas": lineas,
            "pagos": d.pagos,
            "cambio": d.cambio,
            "documento_fiscal": _doc(d.documento),
            "repetida": repetida,
        },
        from_attributes=True,
    )


def _resumen(v, cliente: str | None = None, fiscal: tuple[str, str | None] | None = None) -> VentaResumenOut:
    estado, numero = fiscal if fiscal else (None, None)
    return VentaResumenOut.model_validate(
        {
            **{
                c: getattr(v, c)
                for c in VentaResumenOut.model_fields
                if c not in ("cliente", "estado_fiscal", "numero_fiscal")
            },
            "cliente": cliente,
            "estado_fiscal": estado,
            "numero_fiscal": numero,
        }
    )


def _sede(db, actor: Actor, sede_id: uuid.UUID | None) -> uuid.UUID:
    s = sede_efectiva(db, actor, sede_id)
    if s is None:
        raise ReglaNegocio("Indique la sede (sede_id).", code="sede_requerida")
    return s


# ------------------------------------------------------------------------------------------------ ventas
@router.post(
    "/ventas",
    response_model=VentaOut,
    status_code=201,
    summary="Confirma una venta COMPLETA (idempotente por id). 201 = creada; 200 = el id ya existía",
)
def confirmar_venta(datos: VentaIn, db: Db, actor: Cobra, response: Response) -> VentaOut:
    d = uc.confirmar_venta(db, actor, datos)
    if not d.creada:
        response.status_code = 200
    return _venta_out(d, repetida=not d.creada)


@router.get(
    "/ventas",
    response_model=Pagina[VentaResumenOut],
    summary="Ventas confirmadas (del turno actual, por nº interno, cliente, vendedor o cajero)",
)
def listar_ventas(
    db: Db,
    actor: Ve,
    pag: Pag,
    turno_id: Annotated[uuid.UUID | None, Query()] = None,
    turno_actual: Annotated[bool, Query(description="Solo las del turno abierto de esta caja (POS)")] = False,
    q: Annotated[str | None, Query(description="Nº interno exacto, o texto del nombre/documento del cliente")] = None,
    vendedor_id: Annotated[uuid.UUID | None, Query(description="Solo las armadas por este vendedor")] = None,
    cajero_id: Annotated[uuid.UUID | None, Query(description="Solo las cobradas por este cajero")] = None,
    sede_id: Annotated[uuid.UUID | None, Query(description="Backoffice: sede a consultar")] = None,
    desde: Annotated[date | None, Query(description="Desde este día, inclusive (hora de Bogotá)")] = None,
    hasta: Annotated[date | None, Query(description="Hasta este día, inclusive (hora de Bogotá)")] = None,
):
    sede = _sede(db, actor, sede_id)
    if desde is not None and hasta is not None and hasta < desde:
        raise ReglaNegocio("'hasta' no puede ser anterior a 'desde'.", code="rango_invalido")
    ini = datetime.combine(desde, time.min, tzinfo=ZONA_NEGOCIO) if desde else None
    fin = datetime.combine(hasta + timedelta(days=1), time.min, tzinfo=ZONA_NEGOCIO) if hasta else None
    caja_id = None
    if turno_actual:
        if actor.pos is None:
            raise ReglaNegocio("'turno_actual' solo aplica con sesión POS.", code="canal_no_permitido")
        turno_id = uc_turnos.turno_actual(db, actor).id
    elif actor.pos is not None and turno_id is None:
        caja_id = actor.pos.caja_id  # el POS ve las ventas de su caja
    consulta = svc.consulta_ventas(
        db,
        sede,
        turno_id=turno_id,
        q=q,
        caja_id=caja_id,
        vendedor_id=vendedor_id,
        cajero_id=cajero_id,
        confirmada_desde=ini,
        confirmada_antes_de=fin,
    )
    filas, total = paginar(db, consulta, pag, scalars=False)
    fiscales = uc.estados_fiscales(db, [v.id for v, _ in filas])
    return Pagina[VentaResumenOut](
        items=[_resumen(v, cli, fiscales.get(v.id)) for v, cli in filas],
        total=total,
        limit=pag.limit,
        offset=pag.offset,
    )


# --- ventas en espera (antes de /ventas/{id} para que 'espera' no se lea como id) ---
@router.post(
    "/ventas/espera",
    response_model=VentaOut,
    status_code=201,
    summary="Suspende un carrito (sin inventario ni numeración; no exige turno abierto)",
)
def suspender(datos: EsperaIn, db: Db, actor: Vende) -> VentaOut:
    return _venta_out(uc.suspender_venta(db, actor, datos))


@router.get(
    "/ventas/espera",
    response_model=list[EsperaResumenOut],
    summary="Ventas en espera de la sede (se retoman en cualquier caja): nota, vendedor, total y vencimiento",
)
def listar_espera(
    db: Db,
    actor: Vende,
    solo_mias: Annotated[bool, Query(description="Solo las que armé yo (vendedor)")] = False,
):
    return svc.resumen_espera(db, actor.pos, solo_mias=solo_mias)


@router.get(
    "/ventas/espera/{venta_id}", response_model=VentaOut, summary="Retoma una venta en espera (carrito recalculado)"
)
def obtener_espera(venta_id: uuid.UUID, db: Db, actor: Vende) -> VentaOut:
    return _venta_out(uc.retomar_espera(db, actor, venta_id))


@router.delete("/ventas/espera/{venta_id}", status_code=204, summary="Descarta una venta en espera")
def descartar_espera(venta_id: uuid.UUID, db: Db, actor: Vende) -> Response:
    svc.descartar_espera(db, actor.pos, venta_id)
    return Response(status_code=204)


@router.get("/ventas/{venta_id}", response_model=VentaOut, summary="Detalle de una venta")
def detalle_venta(
    venta_id: uuid.UUID, db: Db, actor: Ve, sede_id: Annotated[uuid.UUID | None, Query()] = None
) -> VentaOut:
    return _venta_out(uc.detalle_venta(db, venta_id, _sede(db, actor, sede_id)))


@router.get(
    "/ventas/{venta_id}/ticket",
    response_model=TicketOut,
    summary="Todos los datos de la tirilla (empresa, sede, resolución, ítems, impuestos, totales, pagos, estado fiscal)",
)
def ticket(venta_id: uuid.UUID, db: Db, actor: Ve, sede_id: Annotated[uuid.UUID | None, Query()] = None):
    return uc.ticket(db, venta_id, _sede(db, actor, sede_id))


@router.get(
    "/ventas/{venta_id}/estado-fiscal",
    response_model=EstadoFiscalVentaOut,
    summary="Estado de la factura electrónica de la venta (consulta liviana; el POS la repite hasta `definitivo`)",
)
def estado_fiscal(venta_id: uuid.UUID, db: Db, actor: Ve, sede_id: Annotated[uuid.UUID | None, Query()] = None):
    return uc.estado_fiscal(db, venta_id, _sede(db, actor, sede_id))


# ------------------------------------------------------------------------------------------------ devoluciones
def _devolucion_out(d: DevolucionDetalle, repetida: bool = False) -> DevolucionOut:
    dev = d.devolucion
    return DevolucionOut.model_validate(
        {
            "id": dev.id,
            "venta_id": dev.venta_id,
            "estado": dev.estado,
            "turno_id": dev.turno_id,
            "subtotal": dev.subtotal,
            "impuesto_total": dev.impuesto_total,
            "total": dev.total,
            "confirmada_at": dev.confirmada_at,
            "lineas": d.items,
            "reembolsos": d.pagos,
            "documento_fiscal": _doc(d.nota_credito),
            "repetida": repetida,
        },
        from_attributes=True,
    )


@router.post(
    "/devoluciones",
    response_model=DevolucionOut,
    status_code=201,
    summary="Devolución parcial o total (política 'devolucion': libre hasta el umbral; reembolso; nota crédito)",
)
def crear_devolucion(datos: DevolucionIn, db: Db, actor: Cobra, response: Response) -> DevolucionOut:
    d = uc_dev.registrar_devolucion(db, actor, datos)
    if not d.creada:
        response.status_code = 200
    return _devolucion_out(d, repetida=not d.creada)


class DevolucionResumenOut(BaseModel):
    id: uuid.UUID
    venta_id: uuid.UUID
    numero_ticket: str | None
    total: Decimal
    estado: str
    motivo: str
    confirmada_at: datetime | None
    registrada_por: str | None


@router.get(
    "/devoluciones",
    response_model=Pagina[DevolucionResumenOut],
    summary="Devoluciones de la sede (más recientes primero)",
)
def listar_devoluciones(
    db: Db,
    actor: Ve,
    pag: Pag,
    desde: Annotated[datetime | None, Query(description="Confirmadas desde (inclusive)")] = None,
    hasta: Annotated[datetime | None, Query(description="Confirmadas hasta (exclusive)")] = None,
    venta_id: Annotated[uuid.UUID | None, Query()] = None,
    sede_id: Annotated[uuid.UUID | None, Query()] = None,
):
    consulta = svc_dev.consulta_devoluciones(_sede(db, actor, sede_id), desde=desde, hasta=hasta, venta_id=venta_id)
    filas, total = paginar(db, consulta, pag, scalars=False)
    return Pagina[DevolucionResumenOut](
        items=[
            DevolucionResumenOut(
                id=d.id,
                venta_id=d.venta_id,
                numero_ticket=f"{caja}-{num:06d}" if caja and num else None,
                total=d.total,
                estado=d.estado,
                motivo=motivo,
                confirmada_at=d.confirmada_at,
                registrada_por=f"{nom} {ape}" if nom else None,
            )
            for d, caja, num, motivo, nom, ape in filas
        ],
        total=total,
        limit=pag.limit,
        offset=pag.offset,
    )


@router.get("/devoluciones/{devolucion_id}", response_model=DevolucionOut, summary="Detalle de una devolución")
def detalle_devolucion(
    devolucion_id: uuid.UUID, db: Db, actor: Ve, sede_id: Annotated[uuid.UUID | None, Query()] = None
):
    return _devolucion_out(uc_dev.detalle_devolucion(db, devolucion_id, _sede(db, actor, sede_id)))


@router.get("/motivos-devolucion", response_model=list[MotivoOut], summary="Motivos de devolución")
def motivos_devolucion(db: Db, actor: Ve):
    return [
        MotivoOut(codigo=m.codigo, nombre=m.nombre)
        for m in db.scalars(select(MotivoDevolucion).where(MotivoDevolucion.activo).order_by(MotivoDevolucion.nombre))
    ]


# ------------------------------------------------------------------------------------------------ terceros
@router.get("/terceros", response_model=list[TerceroOut], summary="Búsqueda rápida de clientes por documento o texto")
def buscar_terceros(
    db: Db,
    actor: Vende,
    documento: Annotated[str | None, Query(description="Número de documento exacto")] = None,
    q: Annotated[str | None, Query(description="Nombre o inicio del documento")] = None,
):
    return svc.buscar_terceros(db, documento=documento, q=q)


@router.post(
    "/terceros",
    response_model=TerceroOut,
    status_code=201,
    summary="Alta rápida de cliente con lo mínimo para facturar (200 si el documento ya existía)",
)
def crear_tercero(datos: TerceroRapidoIn, db: Db, actor: Vende, response: Response):
    t, creado = svc.crear_tercero_rapido(db, actor, datos)
    if not creado:
        response.status_code = 200
    return t
