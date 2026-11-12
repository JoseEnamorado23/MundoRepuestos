"""Una sola corrida de pytest a la vez sobre la BD de pruebas (advisory lock tomado en `pytest_sessionstart`)."""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

from sqlalchemy import create_engine, text

from tests.conftest import CLAVE_BLOQUEO_SESION, url_de

RAIZ = Path(__file__).resolve().parents[1]


def test_esta_corrida_tiene_el_bloqueo_y_otra_conexion_no_puede_tomarlo(url_base):
    eng = create_engine(url_de(url_base, "postgres"), isolation_level="AUTOCOMMIT")
    with eng.connect() as c:
        assert c.execute(text("SELECT pg_try_advisory_lock(:k)"), {"k": CLAVE_BLOQUEO_SESION}).scalar() is False
    eng.dispose()


def test_una_segunda_corrida_se_detiene_con_un_mensaje_claro_sin_tocar_la_bd():
    r = subprocess.run(
        [sys.executable, "-m", "pytest", "tests/test_bloqueo_sesion.py", "-q", "-p", "no:cacheprovider"],
        cwd=RAIZ,
        capture_output=True,
        text=True,
        timeout=120,
    )
    salida = r.stdout + r.stderr
    assert r.returncode == 3, salida
    assert "otra corrida de pytest" in salida
