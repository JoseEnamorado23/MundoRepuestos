"""Reloj de la aplicación, con un modo inyectable que SOLO existe fuera de producción.

Todo el código de dominio pide la hora aquí (`ahora()`, `ahora_bd(db)`) en vez de `datetime.now()` o
`clock_timestamp()` sueltos. Sin nada inyectado devuelve la hora REAL (`ahora()` = reloj del proceso, `ahora_bd(db)` =
`clock_timestamp()` de PostgreSQL, que es el reloj que usan los precios vigentes y el kardex), así que en producción el
comportamiento es el de siempre.

`fijar(instante)` hace que el reloj devuelva ese instante. Lo usa únicamente el generador del historial demo
(`python -m app.cli datos-demo --historial`) para que ventas, turnos, kardex, documentos fiscales y auditoría queden
fechados en el pasado pasando por los MISMOS servicios que la API. Garantías:

* nunca se expone por la API (no hay ruta, cabecera ni variable de entorno que lo fije);
* `fijar()` lanza un error si `ENV=produccion`, y el *listener* que sella las columnas `created_at`/`ocurrido_at`/… NO se
  registra hasta el primer `fijar()`, así que en producción ni siquiera existe;
* el instante vive en un `ContextVar`: vale solo dentro del bloque `with fijar(...)` del hilo que lo abrió.

Las columnas con `server_default now()` que se insertan por el ORM mientras hay un reloj fijo se sellan con ese instante
(las que ya traen valor explícito no se tocan). Las que actualiza un *trigger* de la BD (`updated_at` por `tg_tocar`)
conservan la hora real: no se usan para ninguna regla de negocio.
"""

from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from datetime import UTC, date, datetime
from zoneinfo import ZoneInfo

from sqlalchemy import DateTime, event, func, inspect, select
from sqlalchemy.orm import Session

_fijo: ContextVar[datetime | None] = ContextVar("reloj_fijo", default=None)
_listener_instalado = False
_columnas_por_mapper: dict[type, tuple[str, ...]] = {}


def fijado() -> datetime | None:
    """El instante fijado, o None si el reloj es el real."""
    return _fijo.get()


def ahora() -> datetime:
    """Ahora (UTC, con zona). Es el reloj del proceso salvo que haya uno fijado."""
    f = _fijo.get()
    return f if f is not None else datetime.now(UTC)


def hoy() -> date:
    """El día calendario de negocio (America/Bogota) según este reloj."""
    return ahora().astimezone(ZoneInfo("America/Bogota")).date()


def ahora_bd(db: Session) -> datetime:
    """Ahora según PostgreSQL (`clock_timestamp()`), o el instante fijado. Úselo donde antes iba `clock_timestamp()`."""
    f = _fijo.get()
    return f if f is not None else db.scalar(select(func.clock_timestamp()))


def _columnas_con_now(mapper) -> tuple[str, ...]:
    """Atributos `timestamptz` NOT NULL cuyo valor por defecto en la BD es `now()` (lo que sellamos)."""
    clase = mapper.class_
    if clase not in _columnas_por_mapper:
        nombres = []
        for attr in mapper.column_attrs:
            col = attr.columns[0]
            sd = col.server_default
            texto = str(getattr(sd, "arg", "")) if sd is not None else ""
            if isinstance(col.type, DateTime) and not col.nullable and "now" in texto.lower():
                nombres.append(attr.key)
        _columnas_por_mapper[clase] = tuple(nombres)
    return _columnas_por_mapper[clase]


def _sellar(sesion: Session, _contexto, _instancias) -> None:
    f = _fijo.get()
    if f is None:
        return
    for obj in sesion.new:
        for nombre in _columnas_con_now(inspect(obj).mapper):
            if getattr(obj, nombre, None) is None:
                setattr(obj, nombre, f)


def _instalar_listener() -> None:
    global _listener_instalado
    if not _listener_instalado:
        event.listen(Session, "before_flush", _sellar)
        _listener_instalado = True


@contextmanager
def fijar(instante: datetime) -> Iterator[None]:
    """Fija el reloj en `instante` (con zona) dentro del bloque. Prohibido con ENV=produccion."""
    from app.core.config import get_settings

    if get_settings().es_produccion:
        raise RuntimeError("El reloj inyectable está deshabilitado cuando ENV=produccion.")
    if instante.tzinfo is None:
        raise ValueError("El instante debe tener zona horaria.")
    _instalar_listener()
    token = _fijo.set(instante.astimezone(UTC))
    try:
        yield
    finally:
        _fijo.reset(token)


def avanzar(instante: datetime) -> None:
    """Mueve el reloj fijado a `instante` (solo si ya hay uno fijado por `fijar`; así no se puede activar por accidente)."""
    if _fijo.get() is None:
        raise RuntimeError("No hay un reloj fijado: use `with reloj.fijar(...)`.")
    _fijo.set(instante.astimezone(UTC))
