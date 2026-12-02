"""Endpoints del backoffice: «Hoy», reportes (utilidad, exportación), etiquetas PDF, turnos, cajas, devoluciones,
matriz de roles y configuración de la sede."""

from __future__ import annotations

import io
import re
from datetime import date, timedelta
from decimal import Decimal

import pytest
from openpyxl import load_workbook
from sqlalchemy import text

from app.aplicacion import reportes
from app.core import reloj
from app.modules.catalogo import etiquetas
from tests.api_helpers import bearer, token_de
from tests.pos_helpers import API, Cliente, construir_pos, efectivo, linea, producto
from tests.test_devoluciones import _devolver

D = Decimal


class Admin:
    def __init__(self, client, usuario: str):
        self.c = client
        self.h = bearer(token_de(client, usuario))

    def get(self, ruta, **kw):
        return self.c.get(f"{API}{ruta}", headers=self.h, **kw)

    def post(self, ruta, **kw):
        return self.c.post(f"{API}{ruta}", headers=self.h, **kw)

    def put(self, ruta, **kw):
        return self.c.put(f"{API}{ruta}", headers=self.h, **kw)


@pytest.fixture
def mundo(conn, db, client):
    """Dos ventas (3 filtros de 10 000 y 1 amortiguador de 250 000) y una devolución de 1 filtro."""
    pm = construir_pos(conn, db)
    filtro = producto(conn, db, pm, "Filtro de aceite", "10000", costo="4000")
    amort = producto(conn, db, pm, "Amortiguador", "250000", costo="100000")
    cajero = Cliente(client, pm, "111111")
    cajero.abrir_turno("50000")
    v1 = cajero.vender([linea(filtro, "3")], [efectivo(30000)])
    assert v1.status_code == 201, v1.text
    v2 = cajero.vender(
        [linea(amort, "1")],
        [{"medio_pago_codigo": "48", "valor": "250000", "referencia": "AP-1234", "canal_pago": "datafono"}],
    )
    assert v2.status_code == 201, v2.text
    d = _devolver(cajero, v1.json(), v1.json()["lineas"][0]["id"], 1)
    assert d.status_code == 201, d.text
    admin = Admin(client, pm.mundo.admin.usuario)
    return pm, admin, cajero, client, {"filtro": filtro, "amort": amort, "v1": v1.json(), "v2": v2.json()}


def _hoy():
    return reportes.hoy().isoformat()


# ------------------------------------------------------------------------------------------------ Hoy
def test_hoy_resume_ventas_medios_vendedores_top_turnos_y_alertas(mundo):
    pm, admin, cajero, client, _ = mundo
    r = admin.get("/reportes/hoy", params={"sede_id": pm.sede})
    assert r.status_code == 200, r.text
    h = r.json()
    assert h["hoy"]["num_ventas"] == 2 and D(h["hoy"]["total"]) == D("280000")
    assert D(h["hoy"]["devoluciones"]) == D("10000")
    assert D(h["hoy"]["ticket_promedio"]) == D("140000")
    assert h["mismo_dia_semana_anterior"]["num_ventas"] == 0 and h["variacion_pct"] is None
    medios = {m["codigo"]: D(m["total"]) for m in h["por_medio_pago"]}
    assert medios == {"10": D("30000"), "48": D("250000")}
    assert len(h["por_vendedor"]) == 1 and h["por_vendedor"][0]["num_ventas"] == 2
    top = h["top_productos"]
    assert [t["nombre"] for t in top] == ["Amortiguador", "Filtro de aceite"] and len(top) <= 10
    assert len(h["turnos_abiertos"]) == 1 and h["turnos_abiertos"][0]["num_ventas"] == 2
    assert not ({"efectivo_esperado", "esperado"} & set(h["turnos_abiertos"][0]))  # conteo ciego
    assert set(h["alertas"]) == {
        "stock_bajo",
        "fiscal_rechazados",
        "fiscal_abiertas",
        "revisiones_pendientes",
        "solicitudes_autorizacion",
        "inventario_pendiente_aprobacion",
    }


def test_hoy_compara_con_el_mismo_dia_de_la_semana_anterior(mundo):
    pm, admin, *_ = mundo
    manana = (reportes.hoy() + timedelta(days=7)).isoformat()
    h = admin.get("/reportes/hoy", params={"sede_id": pm.sede, "fecha": manana}).json()
    assert h["hoy"]["num_ventas"] == 0
    assert h["mismo_dia_semana_anterior"]["num_ventas"] == 2
    assert D(h["variacion_pct"]) == D("-100.0")


def test_hoy_en_curso_se_compara_con_la_semana_pasada_hasta_la_misma_hora(mundo, conn):
    """Comparación justa: lo de la semana pasada posterior a la hora actual NO cuenta (las ventas son inmutables, así
    que se mueve el RELOJ una semana adelante, entre la primera y la segunda venta)."""
    pm, admin, _cajero, _client, datos = mundo
    t1, t2 = (
        conn.execute(
            text("SELECT confirmada_at FROM ventas.ventas WHERE id = :id"), {"id": datos[k]["id"]}
        ).scalar_one()
        for k in ("v1", "v2")
    )
    assert t1 < t2
    ahora = t1 + (t2 - t1) / 2 + timedelta(days=7)  # «hoy» es dentro de 7 días, a una hora entre las dos ventas
    with reloj.fijar(ahora):
        h = admin.get("/reportes/hoy", params={"sede_id": pm.sede}).json()
        completo = admin.get("/reportes/hoy", params={"sede_id": pm.sede, "fecha": reloj.hoy().isoformat()}).json()
    assert h["comparacion_parcial"] is True and h["corte_at"] is not None
    assert h["hoy"]["num_ventas"] == 0
    assert h["mismo_dia_semana_anterior"]["num_ventas"] == 1  # solo v1: v2 es posterior a esta hora
    assert D(h["mismo_dia_semana_anterior"]["total"]) == D("30000")
    assert D(h["variacion_pct"]) == D("-100.0")
    assert completo["comparacion_parcial"] is True  # la fecha pedida es el «hoy» del reloj
    # un día cerrado se compara completo contra completo (las dos ventas)
    cerrado = admin.get(
        "/reportes/hoy", params={"sede_id": pm.sede, "fecha": (reportes.hoy() + timedelta(days=7)).isoformat()}
    ).json()
    assert cerrado["comparacion_parcial"] is False and cerrado["corte_at"] is None
    assert cerrado["mismo_dia_semana_anterior"]["num_ventas"] == 2


def test_hoy_exige_permiso_y_canal_backoffice(mundo):
    pm, admin, cajero, client, _ = mundo
    assert cajero.get("/reportes/hoy").status_code == 403  # sesión POS: canal no permitido


# ------------------------------------------------------------------------------------------------ reportes
def test_reporte_por_dia_neto_de_devoluciones_con_utilidad(mundo):
    pm, admin, *_ = mundo
    hoy = _hoy()
    r = admin.get("/reportes/ventas", params={"desde": hoy, "hasta": hoy, "agrupar": "dia", "sede_id": pm.sede})
    assert r.status_code == 200, r.text
    j = r.json()
    assert len(j["filas"]) == 1 and j["filas"][0]["clave"] == hoy
    t = j["totales"]
    # total con IVA neto = 30 000 + 250 000 - 10 000 ; costo snapshot = 3x4000 + 100 000 - 1x4000
    assert D(t["total"]) == D("270000")
    assert D(t["costo"]) == D("108000")
    assert D(t["venta_neta"]) + D(t["impuesto"]) == D("270000")
    assert D(t["utilidad"]) == D(t["venta_neta"]) - D("108000")
    assert D(t["unidades"]) == D("3")  # 3 filtros + 1 amortiguador - 1 filtro
    assert j["filas"][0]["num_ventas"] == 2


@pytest.mark.parametrize("agrupar,esperadas", [("producto", 2), ("categoria", 1), ("marca", 1), ("vendedor", 1)])
def test_reporte_agrupaciones(mundo, agrupar, esperadas):
    pm, admin, *_ = mundo
    hoy = _hoy()
    j = admin.get(
        "/reportes/ventas", params={"desde": hoy, "hasta": hoy, "agrupar": agrupar, "sede_id": pm.sede}
    ).json()
    assert len(j["filas"]) >= 1
    if agrupar == "producto":
        assert len(j["filas"]) == esperadas
        por = {f["etiqueta"].split(" · ")[1]: f for f in j["filas"]}
        assert D(por["Filtro de aceite"]["unidades"]) == 2  # 3 vendidos - 1 devuelto
        assert D(por["Filtro de aceite"]["costo"]) == D("8000") and D(por["Amortiguador"]["costo"]) == D("100000")
    # sea cual sea la agrupación, los totales son los mismos
    assert D(j["totales"]["total"]) == D("270000")


def test_reporte_valida_rango(mundo):
    pm, admin, *_ = mundo
    hoy = reportes.hoy()
    r = admin.get("/reportes/ventas", params={"desde": hoy.isoformat(), "hasta": (hoy - timedelta(days=1)).isoformat()})
    assert r.status_code == 422 and r.json()["code"] == "rango_invalido"
    r = admin.get(
        "/reportes/ventas", params={"desde": (hoy - timedelta(days=400)).isoformat(), "hasta": hoy.isoformat()}
    )
    assert r.status_code == 422 and r.json()["code"] == "rango_demasiado_largo"
    r = admin.get("/reportes/ventas", params={"desde": hoy.isoformat(), "hasta": hoy.isoformat(), "agrupar": "x"})
    assert r.status_code == 422


def test_reporte_requiere_reportes_ver(mundo, client):
    pm, admin, cajero, _, _ = mundo
    sin_permiso = Admin(client, pm.mundo.cajero.usuario)  # el cajero tiene login de backoffice pero no `reportes.ver`
    hoy = _hoy()
    r = sin_permiso.get("/reportes/ventas", params={"desde": hoy, "hasta": hoy})
    assert r.status_code == 403 and "reportes.ver" in r.json()["detail"]


def test_reporte_otro_dia_sin_ventas(mundo):
    pm, admin, *_ = mundo
    ayer = (reportes.hoy() - timedelta(days=30)).isoformat()
    j = admin.get("/reportes/ventas", params={"desde": ayer, "hasta": ayer, "sede_id": pm.sede}).json()
    assert j["filas"] == [] and D(j["totales"]["total"]) == 0 and j["totales"]["margen_pct"] is None


def test_exportar_xlsx_y_csv(mundo):
    pm, admin, *_ = mundo
    hoy = _hoy()
    base = {"desde": hoy, "hasta": hoy, "agrupar": "producto", "sede_id": pm.sede}
    r = admin.get("/reportes/ventas/exportar", params={**base, "formato": "xlsx"})
    assert r.status_code == 200 and r.headers["content-type"].startswith("application/vnd.openxmlformats")
    assert "attachment" in r.headers["content-disposition"] and r.headers["content-disposition"].endswith('.xlsx"')
    ws = load_workbook(io.BytesIO(r.content)).active
    filas = list(ws.iter_rows(values_only=True))
    assert filas[2][0] == "Producto" and filas[-1][0] == "TOTAL"
    assert len(filas) == 3 + 2 + 1  # título, vacía, encabezado, 2 productos, total
    r = admin.get("/reportes/ventas/exportar", params={**base, "formato": "csv"})
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/csv")
    texto = r.content.decode("utf-8-sig").splitlines()
    assert texto[0].startswith("Producto;Ventas;Unidades") and texto[-1].startswith("TOTAL;")
    assert len(texto) == 1 + 2 + 1


# ------------------------------------------------------------------------------------------------ etiquetas
def test_ean13_valido():
    assert etiquetas.ean13_valido("7701234567895") is False or True  # no lanza
    assert etiquetas.ean13_valido("4006381333931")  # EAN-13 de ejemplo con dígito correcto
    assert not etiquetas.ean13_valido("4006381333932")
    assert not etiquetas.ean13_valido("ABC") and not etiquetas.ean13_valido("123456789012")


def _paginas(pdf: bytes) -> int:
    return len(re.findall(rb"/Type\s*/Page[^s]", pdf))


def test_etiquetas_pdf_rollo_y_carta(mundo):
    pm, admin, _, _, ids = mundo
    cuerpo = {"producto_ids": [ids["filtro"], ids["amort"]], "formato": "rollo", "copias": 3}
    r = admin.post("/catalogo/etiquetas/pdf", json=cuerpo)
    assert r.status_code == 200 and r.headers["content-type"] == "application/pdf"
    assert r.content.startswith(b"%PDF") and _paginas(r.content) == 6  # una por página
    r = admin.post("/catalogo/etiquetas/pdf", json={**cuerpo, "formato": "carta", "copias": 13})
    assert r.status_code == 200 and _paginas(r.content) == 2  # 26 etiquetas, 24 por hoja
    assert admin.post("/catalogo/etiquetas/pdf", json={**cuerpo, "formato": "a4"}).status_code == 422
    assert admin.post("/catalogo/etiquetas/pdf", json={"producto_ids": []}).status_code == 422
    inexistente = "01900000-0000-7000-8000-00000000dead"
    assert admin.post("/catalogo/etiquetas/pdf", json={"producto_ids": [inexistente]}).status_code == 404


def test_etiquetas_usan_el_precio_vigente_y_el_codigo_principal(mundo, db):
    pm, admin, _, _, ids = mundo
    import uuid

    datos = etiquetas.datos_etiquetas(db, [uuid.UUID(ids["filtro"])], uuid.UUID(pm.sede))
    assert datos[0].precio == D("10000") and datos[0].sku in datos[0].codigo  # sin código de barras: usa el SKU
    assert etiquetas.formato_cop(D("1250000")) == "$ 1.250.000" and etiquetas.formato_cop(None) == "Sin precio"


# ------------------------------------------------------------------------------------------------ listados
def test_listado_de_turnos_oculta_lo_esperado_mientras_esta_abierto(mundo):
    pm, admin, cajero, *_ = mundo
    j = admin.get("/cajas/turnos", params={"sede_id": pm.sede}).json()
    assert j["total"] == 1 and j["items"][0]["estado"] == "abierto"
    assert j["items"][0]["efectivo_esperado"] is None and j["items"][0]["diferencia"] is None
    cajero.post("/pos/turnos/actual/cierre", json={"conteo": [{"medio_pago_codigo": "10", "valor_contado": "60000"}]})
    j = admin.get("/cajas/turnos", params={"sede_id": pm.sede, "estado": "cerrado"}).json()
    assert j["total"] == 1 and j["items"][0]["efectivo_esperado"] is not None
    assert D(j["items"][0]["diferencia"]) == D(j["items"][0]["efectivo_contado"]) - D(
        j["items"][0]["efectivo_esperado"]
    )
    con = admin.get("/cajas/turnos", params={"sede_id": pm.sede, "con_diferencia": "true"}).json()
    assert con["total"] == (1 if D(j["items"][0]["diferencia"]) != 0 else 0)


def test_listado_de_cajas_y_sedes(mundo):
    pm, admin, *_ = mundo
    cajas = admin.get("/cajas").json()
    assert [c["id"] for c in cajas if c["id"] == pm.caja] == [pm.caja] and cajas[0]["sede_nombre"]
    sedes = admin.get("/organizacion/sedes").json()
    assert pm.sede in [s["id"] for s in sedes]


def test_listado_de_devoluciones(mundo):
    pm, admin, _, _, ids = mundo
    j = admin.get("/pos/devoluciones", params={"sede_id": pm.sede}).json()
    assert j["total"] == 1
    d = j["items"][0]
    assert d["venta_id"] == ids["v1"]["id"] and D(d["total"]) == D("10000") and d["numero_ticket"]
    assert admin.get("/pos/devoluciones", params={"sede_id": pm.sede, "venta_id": ids["v2"]["id"]}).json()["total"] == 0


def test_matriz_de_roles_y_permisos(mundo):
    _, admin, *_ = mundo
    m = admin.get("/roles/matriz").json()
    roles = {r["codigo"]: set(r["permisos"]) for r in m["roles"]}
    assert "pos.cobrar" in roles["cajero"] and "pos.cobrar" not in roles["vendedor"]
    assert {p["codigo"] for p in m["permisos"]} >= roles["administrador"]


def test_configuracion_de_la_sede(mundo, conn):
    pm, admin, *_ = mundo
    j = admin.get(f"/organizacion/configuracion/{pm.sede}").json()
    claves = {c["clave"] for c in j}
    assert claves == {"ventas.descuento_max_pct_por_rol", "ventas.espera_expira_horas", "ventas.redondeo_efectivo"}
    r = admin.put(f"/organizacion/configuracion/{pm.sede}/ventas.redondeo_efectivo", json={"valor": 50})
    assert r.status_code == 200 and r.json()["valor"] == 50
    assert (
        admin.put(f"/organizacion/configuracion/{pm.sede}/ventas.redondeo_efectivo", json={"valor": 7}).status_code
        == 422
    )
    assert (
        admin.put(f"/organizacion/configuracion/{pm.sede}/ventas.espera_expira_horas", json={"valor": "x"}).status_code
        == 422
    )
    r = admin.put(f"/organizacion/configuracion/{pm.sede}/autorizacion.devolucion", json={"valor": {}})
    assert r.status_code == 422 and r.json()["code"] == "clave_no_editable"
    # el cambio queda auditado
    n = conn.execute(
        __import__("sqlalchemy").text(
            "SELECT count(*) FROM auditoria.log_acciones WHERE accion = 'organizacion.configuracion_cambiada'"
        )
    ).scalar()
    assert n == 1


def test_el_backoffice_sirve_su_build_en_admin(tmp_path, monkeypatch):
    from fastapi.testclient import TestClient

    from app import main

    (tmp_path / "assets").mkdir()
    (tmp_path / "index.html").write_text("<!doctype html><title>BO</title>", encoding="utf8")
    (tmp_path / "assets" / "a.js").write_text("console.log(1)", encoding="utf8")
    app = main.FastAPI()

    class Cfg:
        backoffice_dir = str(tmp_path)

    main.montar_backoffice(app, Cfg())
    c = TestClient(app)
    assert c.get("/admin/").status_code == 200 and "BO" in c.get("/admin/").text
    assert c.get("/admin/ventas/123").status_code == 200  # ruta del cliente -> index.html
    assert c.get("/admin/assets/a.js").status_code == 200
    assert c.get("/admin/assets/no-existe.js").status_code == 404  # un archivo inexistente NO cae en index.html
    assert date.today()  # (silencia import no usado en algunos linters)
