"""Políticas de autorización por acción de la sede (0010): GET/PUT /organizacion/politicas-autorizacion/{sede_id}."""

from __future__ import annotations

import uuid
from typing import Annotated, Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy import select

from app.api.deps import Actor, Db, get_actor, requiere_permiso, sede_efectiva
from app.core.errores import NoEncontrado, ReglaNegocio
from app.modules.auditoria.servicios import registrar_accion
from app.modules.organizacion import configuracion as cfg
from app.modules.organizacion import politicas
from app.modules.organizacion.models import Sede

router = APIRouter(prefix="/organizacion/politicas-autorizacion", tags=["organizacion"])
sedes_router = APIRouter(prefix="/organizacion", tags=["organizacion"])
Configura = Annotated[Actor, Depends(requiere_permiso("admin.configuracion"))]
Autenticado = Annotated[Actor, Depends(get_actor)]


class PoliticaIn(BaseModel):
    politica: Literal["libre", "revision_posterior", "requiere_autorizacion"]
    umbral: int | None = Field(None, ge=0, description="COP: por encima de este monto aplica 'sobre_umbral'")
    sobre_umbral: Literal["libre", "revision_posterior", "requiere_autorizacion"] | None = None


@router.get("/{sede_id}", response_model=dict[str, dict], summary="Política efectiva de cada una de las 7 acciones")
def ver(sede_id: uuid.UUID, db: Db, actor: Configura):
    sede_efectiva(db, actor, sede_id)
    return politicas.listar(db, sede_id)


@router.put(
    "/{sede_id}/{accion}",
    response_model=dict,
    summary="Cambia la política de una acción (las de inventario se gobiernan con inventario.umbral_aprobacion)",
)
def cambiar(sede_id: uuid.UUID, accion: str, datos: PoliticaIn, db: Db, actor: Configura):
    sede_efectiva(db, actor, sede_id)
    antes = politicas.configuracion_de(db, sede_id, accion) if accion in politicas.ACCIONES else None
    nuevo = politicas.escribir(db, sede_id, accion, datos.model_dump(exclude_none=True), actor.empleado.id)
    registrar_accion(
        db,
        "organizacion.politica_autorizacion_cambiada",
        actor_id=actor.empleado.id,
        sede_id=sede_id,
        entidad_tipo="politica_autorizacion",
        antes={"accion": accion, **(antes or {})},
        despues={"accion": accion, **nuevo},
    )
    return nuevo


# ------------------------------------------------------------------------------------------------ sedes y configuración
class SedeOut(BaseModel):
    id: uuid.UUID
    codigo: str
    nombre: str
    activo: bool


class ConfigItemOut(BaseModel):
    clave: str
    valor: object
    descripcion: str | None
    por_defecto: object


class ConfigIn(BaseModel):
    valor: object


# Claves editables desde el backoffice (las `autorizacion.*` tienen su propia pantalla/endpoint; el umbral de
# inventario también: PUT /inventario/configuracion/{sede}). El tipo del valor debe ser el del valor por defecto.
_EDITABLES = tuple(k for k in cfg.CONFIG_POR_DEFECTO if k.startswith("ventas."))


def _validar_config(clave: str, valor: object) -> object:
    if clave not in _EDITABLES:
        raise ReglaNegocio(f"La clave '{clave}' no es editable aquí.", code="clave_no_editable")
    por_defecto = cfg.CONFIG_POR_DEFECTO[clave][0]
    if isinstance(por_defecto, bool) or isinstance(valor, bool):
        ok = isinstance(valor, bool) and isinstance(por_defecto, bool)
    elif isinstance(por_defecto, int):
        ok = isinstance(valor, int) and valor >= 0
    elif isinstance(por_defecto, dict):
        ok = isinstance(valor, dict) and all(isinstance(v, int) and 0 <= v <= 100 for v in valor.values())
    else:
        ok = type(valor) is type(por_defecto)
    if not ok:
        raise ReglaNegocio(f"Valor inválido para '{clave}'.", code="valor_invalido")
    if clave == "ventas.redondeo_efectivo" and valor not in (0, 50, 100):
        raise ReglaNegocio("El redondeo debe ser 0, 50 o 100.", code="valor_invalido")
    if clave == "ventas.espera_expira_horas" and not 1 <= valor <= 720:
        raise ReglaNegocio("Las horas deben estar entre 1 y 720.", code="valor_invalido")
    return valor


@sedes_router.get("/sedes", response_model=list[SedeOut], summary="Sedes que el empleado puede consultar")
def listar_sedes(db: Db, actor: Autenticado):
    todas = list(db.scalars(select(Sede).order_by(Sede.nombre)))
    if actor.pos is not None:
        return [x for x in todas if x.id == actor.pos.sede_id]
    if "admin.usuarios" in actor.permisos:
        return todas
    propias = sede_efectiva(db, actor, None)
    return [x for x in todas if x.id == propias] if propias else todas


@sedes_router.get(
    "/configuracion/{sede_id}",
    response_model=list[ConfigItemOut],
    summary="Parámetros de la sede editables en el backoffice",
)
def ver_configuracion(sede_id: uuid.UUID, db: Db, actor: Configura):
    sede_efectiva(db, actor, sede_id)
    if db.get(Sede, sede_id) is None:
        raise NoEncontrado("Sede no encontrada.")
    return [
        ConfigItemOut(
            clave=k,
            valor=cfg.obtener(db, sede_id, k),
            descripcion=cfg.CONFIG_POR_DEFECTO[k][1],
            por_defecto=cfg.CONFIG_POR_DEFECTO[k][0],
        )
        for k in _EDITABLES
    ]


@sedes_router.put(
    "/configuracion/{sede_id}/{clave}", response_model=ConfigItemOut, summary="Cambia un parámetro de la sede"
)
def cambiar_configuracion(sede_id: uuid.UUID, clave: str, datos: ConfigIn, db: Db, actor: Configura):
    sede_efectiva(db, actor, sede_id)
    if db.get(Sede, sede_id) is None:
        raise NoEncontrado("Sede no encontrada.")
    valor = _validar_config(clave, datos.valor)
    antes = cfg.obtener(db, sede_id, clave)
    cfg.escribir(db, sede_id, clave, valor, actor.empleado.id)
    registrar_accion(
        db,
        "organizacion.configuracion_cambiada",
        actor_id=actor.empleado.id,
        sede_id=sede_id,
        entidad_tipo="configuracion_sede",
        antes={"clave": clave, "valor": antes},
        despues={"clave": clave, "valor": valor},
    )
    return ConfigItemOut(
        clave=clave,
        valor=valor,
        descripcion=cfg.CONFIG_POR_DEFECTO[clave][1],
        por_defecto=cfg.CONFIG_POR_DEFECTO[clave][0],
    )
