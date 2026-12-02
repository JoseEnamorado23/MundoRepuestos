"""Reloj inyectable (app/core/reloj.py) y generador del historial demo (app/aplicacion/historial_demo.py).

El generador hace commit por operación (como la API), así que NO usa la transacción revertida de `conn`: corre sobre
una base de datos propia `mundorepuestos_test_historial`, creada y borrada por la prueba.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest
from alembic import command
from sqlalchemy import func, select, text

import app.core.db as db_mod
from app.core import reloj
from app.core.config import get_settings
from tests.conftest import borrar_bd, config_alembic, crear_bd

BD = "mundorepuestos_test_historial"
PASADO = datetime(2026, 3, 4, 15, 30, tzinfo=UTC)


# ------------------------------------------------------------------------------------------------ reloj
def test_sin_reloj_fijado_devuelve_la_hora_real(conn):
    assert reloj.fijado() is None
    assert abs(reloj.ahora() - datetime.now(UTC)) < timedelta(seconds=2)
    assert abs(reloj.ahora_bd(_db(conn)) - datetime.now(UTC)) < timedelta(seconds=5)


def test_fijar_devuelve_el_instante_y_se_restaura_al_salir(conn):
    db = _db(conn)
    with reloj.fijar(PASADO):
        assert reloj.ahora() == PASADO and reloj.ahora_bd(db) == PASADO
        assert reloj.hoy().isoformat() == "2026-03-04"
        reloj.avanzar(PASADO + timedelta(hours=1))
        assert reloj.ahora() == PASADO + timedelta(hours=1)
    assert reloj.fijado() is None


def test_el_reloj_exige_zona_y_no_se_puede_avanzar_sin_fijar(conn):
    with pytest.raises(ValueError), reloj.fijar(datetime(2026, 1, 1)):  # noqa: DTZ001  (sin zona a propósito)
        pass
    with pytest.raises(RuntimeError):
        reloj.avanzar(PASADO)


def test_el_reloj_esta_bloqueado_en_produccion(monkeypatch):
    monkeypatch.setattr(get_settings(), "env", "produccion")
    with pytest.raises(RuntimeError, match="produccion"), reloj.fijar(PASADO):
        pass
    assert reloj.fijado() is None


def test_las_filas_nuevas_con_now_por_defecto_se_sellan_con_el_instante_fijado(conn):
    from app.modules.auditoria.servicios import registrar_accion

    db = _db(conn)
    with reloj.fijar(PASADO):
        registrar_accion(db, "prueba.reloj", despues={"x": 1})
        db.flush()
    from app.modules.auditoria.models import LogAccion

    fila = db.scalar(select(LogAccion).where(LogAccion.accion == "prueba.reloj"))
    assert fila.ocurrido_at == PASADO
    assert fila.created_at == PASADO  # server_default now() sellado por el listener


def _db(conn):
    from sqlalchemy.orm import Session

    return Session(bind=conn, join_transaction_mode="create_savepoint", expire_on_commit=False)


# ------------------------------------------------------------------------------------------------ generador
@pytest.fixture
def bd_historial(url_base, monkeypatch):
    cfg = get_settings()
    url = crear_bd(url_base, BD)
    command.upgrade(config_alembic(url), "head")
    monkeypatch.setattr(cfg, "database_url", url.render_as_string(hide_password=False))
    monkeypatch.setattr(cfg, "nodo_id", None)
    monkeypatch.setattr(db_mod, "_engine", None)
    monkeypatch.setattr(db_mod, "_Session", None)
    try:
        yield url
    finally:
        if db_mod._engine is not None:
            db_mod._engine.dispose()
        borrar_bd(url_base, BD)


def test_generar_historial_realista_e_idempotente(bd_historial, monkeypatch):
    from app.aplicacion import historial_demo
    from app.modules.auditoria.models import Revision
    from app.modules.cajas.models import Turno
    from app.modules.fiscal.models import AlertaFiscal, DocumentoFiscal
    from app.modules.identidad.models import SolicitudAutorizacion
    from app.modules.inventario.verificacion import verificar
    from app.modules.ventas.models import Devolucion, Venta

    r = historial_demo.generar(dias=14, semilla=1)
    assert not r.ya_existia and r.ventas >= 14 * 20 and r.omitidas <= r.ventas * 0.02
    assert r.token_dispositivo and r.solicitud_remota_id and r.nodo_edge_id

    with db_mod.get_sessionmaker()() as db:
        # ventas fechadas en el pasado, entre 20 y 60 por día, sábados > domingos
        dia = func.date(func.timezone("America/Bogota", Venta.confirmada_at))
        por_dia = dict(db.execute(select(dia, func.count()).where(Venta.estado == "confirmada").group_by(dia)).all())
        completos = {d: n for d, n in por_dia.items() if d != r.hasta}
        assert completos and all(20 <= n <= 60 for n in completos.values()), completos
        sabados = [n for d, n in completos.items() if d.weekday() == 5]
        domingos = [n for d, n in completos.items() if d.weekday() == 6]
        assert sabados and domingos and min(sabados) > max(domingos)
        primera = db.scalar(select(func.min(Venta.confirmada_at)))
        assert primera < datetime.now(UTC) - timedelta(days=12)
        assert db.scalar(select(func.max(Venta.confirmada_at))) < datetime.now(UTC)  # nada en el futuro

        # vendedor distinto del cajero, pagos mixtos, clientes con NIT
        assert db.scalar(select(func.count()).select_from(Venta).where(Venta.vendedor_id != Venta.cajero_id)) > 0
        assert (
            db.scalar(text("select count(*) from ventas.ventas_pagos group by venta_id having count(*) > 1 limit 1"))
            == 2
        )

        # turnos: cerrados salvo el de hoy; retiros; diferencias en revisión posterior
        abiertos = db.scalar(select(func.count()).select_from(Turno).where(Turno.estado == "abierto"))
        assert abiertos <= 1
        assert db.scalar(select(func.count()).select_from(Turno).where(Turno.estado == "cerrado")) >= 10
        assert r.retiros > 0

        # fiscal: aceptados por el simulado, 2 rechazadas recientes con alerta, devoluciones con nota crédito aceptada
        estados = dict(db.execute(select(DocumentoFiscal.estado, func.count()).group_by(DocumentoFiscal.estado)).all())
        assert estados.get("rechazado") == 2 and estados.get("aceptado", 0) > r.ventas * 0.97, estados
        assert db.scalar(select(func.count()).select_from(AlertaFiscal)) >= 2
        assert db.scalar(select(func.count()).select_from(Devolucion)) == r.devoluciones
        assert not db.scalar(
            select(func.count())
            .select_from(DocumentoFiscal)
            .where(DocumentoFiscal.tipo_documento_codigo == "NC", DocumentoFiscal.estado != "aceptado")
        )
        numeros = list(
            db.scalars(select(DocumentoFiscal.numero_completo).where(DocumentoFiscal.numero_completo.is_not(None)))
        )
        assert len(numeros) == len(set(numeros)) and all("98" in n for n in numeros)  # rango propio (980 000 000+)

        # pendiente para la demo
        assert db.scalar(select(func.count()).select_from(Revision).where(Revision.estado == "pendiente")) == 2
        assert (
            db.scalar(
                select(func.count())
                .select_from(SolicitudAutorizacion)
                .where(SolicitudAutorizacion.estado == "pendiente")
            )
            == 1
        )

        # todo pasó por los servicios: eventos y auditoría; el kardex cuadra con las existencias
        assert db.scalar(text("select count(*) from sync.outbox_eventos")) > r.ventas
        assert db.scalar(text("select count(*) from auditoria.log_acciones where accion like 'cajas.turno_%'")) > 0
        assert not verificar(db, reparar=False, actor_id=None)

    # idempotente: la segunda corrida no hace nada
    otra = historial_demo.generar(dias=14, semilla=1)
    assert otra.ya_existia and otra.ventas == 0


def test_el_generador_esta_bloqueado_en_produccion(monkeypatch):
    from app.aplicacion import historial_demo
    from app.core.errores import ReglaNegocio

    monkeypatch.setattr(get_settings(), "env", "produccion")
    with pytest.raises(ReglaNegocio) as e:
        historial_demo.generar(dias=14)
    assert e.value.code == "bloqueado_en_produccion"


def test_la_api_no_expone_el_reloj():
    from app.main import create_app

    rutas = " ".join(getattr(r, "path", "") for r in create_app().routes)
    assert "reloj" not in rutas.lower() and "clock" not in rutas.lower()
    assert not hasattr(create_app().state, "reloj")
