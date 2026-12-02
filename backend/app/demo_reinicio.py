"""`python -m app.cli demo-reiniciar`: deja lista, de cero, la base de datos DEDICADA de la demo (`mundorepuestos_demo`).

Borra y recrea SOLO esa base (el nombre es una constante: nunca la de desarrollo ni la de pruebas), con confirmación
interactiva; aplica las migraciones, siembra empresa/sede/nodo/catálogo/historial (`datos-demo --catalogo --historial`),
crea el administrador, registra el dispositivo de caja del POS y escribe en pantalla todo lo que hace falta para la
demo: variables de `.env`, credenciales y pasos para configurar el POS. Bloqueado con ENV=produccion.
"""

from __future__ import annotations

import os
import sys
import time
from pathlib import Path

from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url

from app.core.config import ConfiguracionInvalida, get_settings

BD_DEMO = "mundorepuestos_demo"
ADMIN_USUARIO = "admin"
ADMIN_CLAVE = "Demo-Admin-2026"  # solo para la demo: la base se recrea cada vez
RAIZ_BACKEND = Path(__file__).resolve().parent.parent


def _apuntar_a(url: str) -> None:
    """Redirige TODO el proceso (configuración y engine cacheados) a otra base de datos."""
    import app.core.db as db

    os.environ["DATABASE_URL"] = url
    os.environ["NODO_ID"] = ""
    os.environ["FISCAL_PROVEEDOR"] = "simulado"
    get_settings.cache_clear()
    if db._engine is not None:
        db._engine.dispose()
    db._engine = None
    db._Session = None


def _recrear_bd(url_base: str) -> str:
    base = make_url(url_base)
    admin = create_engine(base.set(database="postgres"), isolation_level="AUTOCOMMIT")
    try:
        with admin.connect() as c:
            c.execute(text(f'DROP DATABASE IF EXISTS "{BD_DEMO}" WITH (FORCE)'))
            c.execute(text(f'CREATE DATABASE "{BD_DEMO}"'))
    finally:
        admin.dispose()
    return base.set(database=BD_DEMO).render_as_string(hide_password=False)


def _migrar(url: str) -> None:
    cfg = Config(str(RAIZ_BACKEND / "alembic.ini"))
    cfg.set_main_option("script_location", str(RAIZ_BACKEND / "migrations"))
    cfg.set_main_option("sqlalchemy.url", url.replace("%", "%%"))
    command.upgrade(cfg, "head")


def reiniciar(*, dias: int = 60, entrada=input) -> int:
    from app.aplicacion import historial_demo
    from app.aplicacion.demo import EMPLEADOS_DEMO
    from app.core.db import cargar_modelos, sesion
    from app.modules.identidad import empleados as svc_emp
    from app.modules.organizacion.servicios import nodo_como

    cfg = get_settings()
    if cfg.es_produccion:
        print("demo-reiniciar está bloqueado cuando ENV=produccion.", file=sys.stderr)
        return 1
    if not cfg.database_url:
        raise ConfiguracionInvalida("Falta DATABASE_URL: sirve para conectarse al servidor de PostgreSQL.")
    destino = make_url(cfg.database_url)
    print(
        f"Se BORRARÁ y recreará la base de datos «{BD_DEMO}» en {destino.host}:{destino.port}.\n"
        f"(No toca «{destino.database}» —la de .env— si es otra, ni mundorepuestos_test.)"
    )
    if entrada(f"Escriba {BD_DEMO} para confirmar: ").strip() != BD_DEMO:
        print("Cancelado: no se tocó nada.", file=sys.stderr)
        return 1

    t0 = time.monotonic()
    url = _recrear_bd(cfg.database_url)
    _apuntar_a(url)
    cargar_modelos()
    print("1/4 Base recreada. Aplicando migraciones…")
    _migrar(url)
    print(f"2/4 Sembrando catálogo e historial de {dias} días (tarda unos minutos)…")
    r = historial_demo.generar(dias=dias)
    print("3/4 Creando el administrador…")
    get_settings().nodo_id = r.nodo_edge_id
    with sesion() as db, nodo_como(r.nodo_edge_id):
        svc_emp.crear(
            db,
            datos=dict(
                tipo_documento_codigo="13",
                numero_documento="1000000100",
                nombres="Ana",
                apellidos="Administradora Demo",
                usuario=ADMIN_USUARIO,
                codigo_carne="ADMIN1",
            ),  # fmt: skip
            password=ADMIN_CLAVE,
            roles=["administrador"],
            sedes=[r.sede_id],
            actor_id=None,
        )
    print(f"4/4 Listo en {time.monotonic() - t0:0.0f} s.\n")
    _imprimir_guia(url, r, EMPLEADOS_DEMO)
    return 0


def _imprimir_guia(url: str, r, empleados) -> None:
    u = make_url(url)
    print("=" * 78)
    print(f"DEMO LISTA · base «{BD_DEMO}» · historial {r.desde} → {r.hasta} ({r.ventas} ventas, {r.turnos} turnos)")
    print("=" * 78)
    print("\n1) .env para arrancar la API y el worker contra la base de la demo (proveedor fiscal SIMULADO):")
    print(
        f"   ENV=desarrollo\n   MODE=edge\n   DATABASE_URL={u.render_as_string(hide_password=True)}   (con la contraseña de su .env actual)"
    )
    print(f"   NODO_ID={r.nodo_edge_id}\n   FISCAL_PROVEEDOR=simulado")
    print("\n2) Arrancar (cada uno en su terminal, desde backend/):")
    print("   uv run uvicorn app.main:app --port 8000          # API (+ backoffice en /admin si hay build)")
    print("   uv run python -m app.workers.fiscal              # worker fiscal (simulado)")
    print("\n3) Credenciales")
    print(f"   Backoffice: usuario {ADMIN_USUARIO} / clave {ADMIN_CLAVE}")
    for e in empleados:
        extra = f"  ·  backoffice: {e.usuario} / {e.password}" if e.usuario else ""
        print(f"   {e.rol.capitalize():12} carné {e.carne:10} PIN {e.pin}{extra}")
    print("\n4) POS: abrir la app → Configuración del equipo:")
    print("   URL del servidor : http://127.0.0.1:8000")
    print(f"   Token del dispositivo ({r.dispositivo_nombre}, SE MUESTRA UNA SOLA VEZ):\n   {r.token_dispositivo}")
    print(f"   caja_id = {r.caja_id}   sede_id = {r.sede_id}")
    print("\n5) Pendiente para mostrar en la demo: 1 solicitud de aprobación remota (vence en 24 h) y")
    print(
        "   2 revisiones posteriores sin revisar; 2 facturas rechazadas recientes (Facturación → corregir y reemitir)."
    )
    print(f"   Solicitud remota: {r.solicitud_remota_id}")
    print("   El turno de HOY queda abierto; el cajero Carlos lo continúa al entrar con su PIN.\n")
