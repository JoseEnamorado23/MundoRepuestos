"""Rutas de lectura del backoffice: pantalla «Hoy» y reportes de ventas/utilidad (/reportes/...).

Solo validan y delegan en `app.aplicacion.reportes` (agregaciones SQL). Permisos: «Hoy» `ventas.ver`; reportes y
exportaciones `reportes.ver`.
"""

from __future__ import annotations

import uuid
from dataclasses import asdict
from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query, Response
from pydantic import BaseModel

from app.api.deps import Actor, Db, requiere_permiso, sede_efectiva
from app.aplicacion import reportes as uc
from app.aplicacion import reportes_export as export
from app.core.errores import ReglaNegocio

router = APIRouter(prefix="/reportes", tags=["reportes"])
VeHoy = Annotated[Actor, Depends(requiere_permiso("ventas.ver", canal="backoffice"))]
VeReportes = Annotated[Actor, Depends(requiere_permiso("reportes.ver", canal="backoffice"))]
Dinero = Decimal


class TotalesDiaOut(BaseModel):
    fecha: date
    num_ventas: int
    total: Dinero
    devoluciones: Dinero
    ticket_promedio: Dinero


class MedioOut(BaseModel):
    codigo: str
    nombre: str
    total: Dinero
    num_pagos: int


class VendedorOut(BaseModel):
    empleado_id: uuid.UUID | None
    nombre: str
    num_ventas: int
    total: Dinero


class TopProductoOut(BaseModel):
    producto_id: uuid.UUID
    sku: str
    nombre: str
    unidades: Decimal
    total: Dinero


class TurnoAbiertoOut(BaseModel):
    id: uuid.UUID
    caja_codigo: str
    caja_nombre: str
    cajero: str
    abierto_at: datetime
    num_ventas: int
    total_ventas: Dinero


class AlertasOut(BaseModel):
    stock_bajo: int
    fiscal_rechazados: int
    fiscal_abiertas: int
    revisiones_pendientes: int
    solicitudes_autorizacion: int
    inventario_pendiente_aprobacion: int


class HoyOut(BaseModel):
    fecha: date
    hoy: TotalesDiaOut
    mismo_dia_semana_anterior: TotalesDiaOut
    # True si «hoy» está en curso: el día anterior se cortó a la misma hora (`corte_at`); si no, día completo vs día completo.
    comparacion_parcial: bool
    corte_at: datetime | None
    variacion_pct: Decimal | None
    por_medio_pago: list[MedioOut]
    por_vendedor: list[VendedorOut]
    top_productos: list[TopProductoOut]
    turnos_abiertos: list[TurnoAbiertoOut]
    alertas: AlertasOut


class FilaReporteOut(BaseModel):
    clave: str
    etiqueta: str
    num_ventas: int
    unidades: Decimal
    venta_neta: Dinero
    impuesto: Dinero
    total: Dinero
    costo: Dinero
    utilidad: Dinero
    margen_pct: Decimal | None


class TotalesReporteOut(BaseModel):
    unidades: Decimal
    venta_neta: Dinero
    impuesto: Dinero
    total: Dinero
    costo: Dinero
    utilidad: Dinero
    margen_pct: Decimal | None


class ReporteOut(BaseModel):
    desde: date
    hasta: date
    agrupar: str
    filas: list[FilaReporteOut]
    totales: TotalesReporteOut


Agrupar = Annotated[
    Literal["dia", "producto", "categoria", "marca", "vendedor"], Query(description="Cómo agrupar las líneas")
]
_CONCEPTO = {"dia": "Día", "producto": "Producto", "categoria": "Categoría", "marca": "Marca", "vendedor": "Vendedor"}


def _sede(db, actor: Actor, sede_id: uuid.UUID | None) -> uuid.UUID:
    s = sede_efectiva(db, actor, sede_id)
    if s is None:
        raise ReglaNegocio("Indique la sede (sede_id).", code="sede_requerida")
    return s


@router.get(
    "/hoy",
    response_model=HoyOut,
    summary="Pantalla «Hoy»: ventas del día vs. mismo día de la semana anterior, medios, vendedores, top 10, turnos y alertas",
)
def hoy(
    db: Db,
    actor: VeHoy,
    fecha: Annotated[date | None, Query(description="Por defecto, hoy (America/Bogota)")] = None,
    sede_id: Annotated[uuid.UUID | None, Query()] = None,
):
    return uc.resumen_hoy(db, _sede(db, actor, sede_id), fecha)


@router.get(
    "/ventas",
    response_model=ReporteOut,
    summary="Ventas y utilidad bruta por rango de fechas, agrupadas por día/producto/categoría/marca/vendedor",
)
def ventas(
    db: Db,
    actor: VeReportes,
    desde: Annotated[date, Query()],
    hasta: Annotated[date, Query()],
    agrupar: Agrupar = "dia",
    sede_id: Annotated[uuid.UUID | None, Query()] = None,
):
    filas = uc.reporte(db, _sede(db, actor, sede_id), desde, hasta, agrupar)
    return ReporteOut(
        desde=desde, hasta=hasta, agrupar=agrupar, filas=[asdict(f) for f in filas], totales=uc.totales_reporte(filas)
    )


@router.get(
    "/ventas/exportar",
    response_class=Response,
    responses={200: {"content": {"text/csv": {}, export.XLSX: {}}}},
    summary="El mismo reporte en Excel (.xlsx) o CSV",
)
def exportar(
    db: Db,
    actor: VeReportes,
    desde: Annotated[date, Query()],
    hasta: Annotated[date, Query()],
    formato: Annotated[Literal["xlsx", "csv"], Query()] = "xlsx",
    agrupar: Agrupar = "dia",
    sede_id: Annotated[uuid.UUID | None, Query()] = None,
):
    filas = uc.reporte(db, _sede(db, actor, sede_id), desde, hasta, agrupar)
    totales = uc.totales_reporte(filas)
    concepto = _CONCEPTO[agrupar]
    nombre = f"ventas-{agrupar}-{desde}-{hasta}.{formato}"
    if formato == "csv":
        cuerpo, tipo = export.a_csv(filas, totales, concepto), "text/csv; charset=utf-8"
    else:
        cuerpo = export.a_xlsx(filas, totales, concepto, f"Ventas por {concepto.lower()} · {desde} a {hasta}")
        tipo = export.XLSX
    return Response(cuerpo, media_type=tipo, headers={"Content-Disposition": f'attachment; filename="{nombre}"'})
