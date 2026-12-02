"""Rendimiento de «Hoy» y de los reportes con el historial demo: `uv run python -m scripts.perf_demo [--explain]`.

Usa la base apuntada por DATABASE_URL (la de la demo: `mundorepuestos_demo` tras `demo-reiniciar`; pase
`DATABASE_URL=...` para elegirla). Mide cada caso de uso 10 veces (con 2 de calentamiento) e informa mediana y p95;
con `--explain` muestra el plan EXPLAIN (ANALYZE, BUFFERS) de las 2 sentencias más lentas de cada caso.

Objetivos: «Hoy» < 500 ms; cada reporte de 60 días < 2 s.
"""

from __future__ import annotations

import argparse
import statistics
import time
from datetime import timedelta

from sqlalchemy import event, select

from app.aplicacion import reportes
from app.core.db import cargar_modelos, get_engine, get_sessionmaker
from app.modules.organizacion.models import Sede

OBJETIVO_HOY_MS = 500
OBJETIVO_REPORTE_MS = 2000


def _medir(fn, veces: int = 10, calentamiento: int = 2) -> tuple[float, float]:
    for _ in range(calentamiento):
        fn()
    t = []
    for _ in range(veces):
        t0 = time.perf_counter()
        fn()
        t.append((time.perf_counter() - t0) * 1000)
    t.sort()
    return statistics.median(t), t[min(len(t) - 1, int(len(t) * 0.95))]


def _sentencias_lentas(fn, n: int = 2) -> list[tuple[float, str, object]]:
    visto: list[tuple[float, str, object]] = []
    eng = get_engine()

    def antes(conn, cursor, statement, parameters, context, executemany):
        context._t0 = time.perf_counter()

    def despues(conn, cursor, statement, parameters, context, executemany):
        visto.append(((time.perf_counter() - context._t0) * 1000, statement, parameters))

    event.listen(eng, "before_cursor_execute", antes)
    event.listen(eng, "after_cursor_execute", despues)
    try:
        fn()
    finally:
        event.remove(eng, "before_cursor_execute", antes)
        event.remove(eng, "after_cursor_execute", despues)
    return sorted(visto, key=lambda x: -x[0])[:n]


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--explain", action="store_true", help="muestra EXPLAIN ANALYZE de las sentencias más lentas")
    ap.add_argument("--dias", type=int, default=60)
    args = ap.parse_args()
    cargar_modelos()
    Sesion = get_sessionmaker()
    with Sesion() as db:
        sede_id = db.scalar(select(Sede.id).order_by(Sede.created_at))
    hasta = reportes.hoy()
    desde = hasta - timedelta(days=args.dias - 1)

    casos: list[tuple[str, int, object]] = [
        ("Hoy (/reportes/hoy)", OBJETIVO_HOY_MS, lambda s: reportes.resumen_hoy(s, sede_id))
    ]
    for agr in reportes.AGRUPACIONES:
        casos.append(
            (
                f"Ventas {args.dias} d por {agr}",
                OBJETIVO_REPORTE_MS,
                lambda s, a=agr: reportes.reporte(s, sede_id, desde, hasta, a),
            )
        )

    ok = True
    print(f"{'caso':34} {'mediana':>9} {'p95':>9}  objetivo")
    for nombre, objetivo, fn in casos:

        def correr(fn=fn):
            with Sesion() as s:
                fn(s)

        mediana, p95 = _medir(correr)
        cumple = p95 < objetivo
        ok &= cumple
        print(f"{nombre:34} {mediana:8.0f}ms {p95:8.0f}ms  < {objetivo} ms  {'OK' if cumple else 'NO CUMPLE'}")
        if args.explain:
            for ms, sql, params in _sentencias_lentas(correr):
                print(f"   · sentencia de {ms:.0f} ms: {' '.join(sql.split())[:160]}…")
                with get_engine().connect() as c:
                    plan = c.exec_driver_sql("EXPLAIN (ANALYZE, BUFFERS) " + sql, params).all()
                for (linea,) in plan:
                    print("       " + linea)
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
