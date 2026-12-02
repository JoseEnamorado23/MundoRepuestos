"""Lo que el POS de escritorio (parte 2) necesita del backend: cantidades devolvibles por línea, búsqueda por el código
del ticket, listado de ventas con estado fiscal, resumen de las ventas en espera e informe de cierre tipado."""

from __future__ import annotations

from datetime import datetime
from decimal import Decimal

import pytest
from sqlalchemy import text

from tests.pos_helpers import Cliente, construir_pos, efectivo, linea, producto, uid7
from tests.test_devoluciones import _devolver

D = Decimal


@pytest.fixture
def pos(conn, db, client):
    pm = construir_pos(conn, db)
    pid = producto(conn, db, pm, "Filtro", "10000", costo="4000")
    cajero = Cliente(client, pm, "111111")
    cajero.abrir_turno("50000")
    return pm, pid, cajero


def _vender(cajero, pid, cantidad="3"):
    v = cajero.vender([linea(pid, cantidad)], [efectivo(int(D(cantidad) * 10000))])
    assert v.status_code == 201, v.text
    return v.json()


# ------------------------------------------------------------------------------------------------ devolvible
def test_el_detalle_de_la_venta_informa_lo_devuelto_y_lo_devolvible_por_linea(pos):
    _, pid, cajero = pos
    v = _vender(cajero, pid, "3")
    item = v["lineas"][0]["id"]
    assert D(v["lineas"][0]["cantidad_devuelta"]) == 0 and D(v["lineas"][0]["cantidad_devolvible"]) == 3
    assert _devolver(cajero, v, item, 1).status_code == 201
    d = cajero.get(f"/pos/ventas/{v['id']}").json()["lineas"][0]
    assert D(d["cantidad_devuelta"]) == 1 and D(d["cantidad_devolvible"]) == 2
    assert _devolver(cajero, v, item, 2).status_code == 201
    d = cajero.get(f"/pos/ventas/{v['id']}").json()["lineas"][0]
    assert D(d["cantidad_devuelta"]) == 3 and D(d["cantidad_devolvible"]) == 0


# ------------------------------------------------------------------------------------------------ búsqueda por ticket
def test_buscar_la_venta_por_el_codigo_del_ticket(conn, db, client, pos):
    pm, pid, cajero = pos
    v = _vender(cajero, pid, "1")
    ticket = cajero.get(f"/pos/ventas/{v['id']}/ticket").json()["venta"]["codigo_barras"]  # p. ej. «C1-000001»
    assert "-" in ticket
    r = cajero.get("/pos/ventas", params={"q": ticket})
    assert [x["id"] for x in r.json()["items"]] == [v["id"]]
    # sin distinguir mayúsculas/minúsculas, y un número de otra caja no coincide
    assert [x["id"] for x in cajero.get("/pos/ventas", params={"q": ticket.lower()}).json()["items"]] == [v["id"]]
    assert cajero.get("/pos/ventas", params={"q": "ZZ9-000001"}).json()["items"] == []
    # el número interno suelto y el nombre del cliente siguen funcionando
    assert [x["id"] for x in cajero.get("/pos/ventas", params={"q": "1"}).json()["items"]] == [v["id"]]


# ------------------------------------------------------------------------------------------------ rango de fechas
def test_listado_de_ventas_filtra_por_rango_de_fechas_en_hora_de_bogota(pos):
    from datetime import timedelta

    from app.aplicacion.reportes import hoy

    _, pid, cajero = pos
    v = _vender(cajero, pid, "1")
    dia = hoy()  # el día de negocio (Bogotá) en que se confirmó la venta
    ids = lambda **p: [x["id"] for x in cajero.get("/pos/ventas", params=p).json()["items"]]  # noqa: E731
    assert ids(desde=dia.isoformat(), hasta=dia.isoformat()) == [v["id"]]
    assert ids(desde=(dia - timedelta(days=7)).isoformat()) == [v["id"]]  # solo «desde»
    assert ids(hasta=dia.isoformat()) == [v["id"]]  # solo «hasta» (inclusive)
    assert ids(desde=(dia + timedelta(days=1)).isoformat()) == []
    assert ids(hasta=(dia - timedelta(days=1)).isoformat()) == []
    r = cajero.get("/pos/ventas", params={"desde": dia.isoformat(), "hasta": (dia - timedelta(days=1)).isoformat()})
    assert r.status_code == 422 or (r.status_code == 400 and r.json()["code"] == "rango_invalido"), r.text


# ------------------------------------------------------------------------------------------------ listado con estado fiscal
def test_el_listado_de_ventas_trae_el_estado_fiscal(pos):
    _, pid, cajero = pos
    v = _vender(cajero, pid, "1")
    fila = cajero.get("/pos/ventas", params={"turno_actual": "true"}).json()["items"][0]
    assert fila["id"] == v["id"]
    assert fila["estado_fiscal"] == "pendiente_envio" and fila["numero_fiscal"] is None


# ------------------------------------------------------------------------------------------------ espera
def test_el_resumen_de_las_ventas_en_espera(conn, db, client, pos):
    pm, pid, cajero = pos
    espera = uid7()
    r = cajero.post(
        "/pos/ventas/espera", json={"id": espera, "notas": "Don Pedro — Spark 2018", "lineas": [linea(pid, "2")]}
    )
    assert r.status_code == 201, r.text
    # otra sesión (el vendedor) la ve: nota, quién la armó, nº de líneas, total y cuándo vence
    vendedor = Cliente(client, pm, "333333")
    fila = vendedor.get("/pos/ventas/espera").json()[0]
    assert fila["id"] == espera and fila["notas"] == "Don Pedro — Spark 2018"
    assert fila["vendedor"] and fila["num_lineas"] == 1 and D(fila["total"]) == D("20000")
    creada, vence = datetime.fromisoformat(fila["creada_at"]), datetime.fromisoformat(fila["expira_at"])
    assert (vence - datetime.fromisoformat(fila["actualizada_at"])).total_seconds() == 24 * 3600  # 24 h por defecto
    assert creada <= datetime.fromisoformat(fila["actualizada_at"])
    # «solo_mias» filtra por vendedor
    assert vendedor.get("/pos/ventas/espera", params={"solo_mias": "true"}).json() == []


# ------------------------------------------------------------------------------------------------ informe de cierre
def test_el_informe_de_cierre_indica_si_quedo_en_revision_posterior(conn, pos):
    _, pid, cajero = pos
    _vender(cajero, pid, "1")
    # esperado: 50000 + 10000 = 60000; se cuentan 50000 → diferencia −10000 (revisión posterior por defecto)
    r = cajero.post(
        "/pos/turnos/actual/cierre", json={"conteo": [{"medio_pago_codigo": "10", "valor_contado": "50000"}]}
    )
    assert r.status_code == 200, r.text
    inf = r.json()
    assert inf["revision_posterior"] is True and D(inf["diferencia_total"]) == D("-10000")
    arq = {a["medio_pago_codigo"]: a for a in inf["arqueos"]}
    assert D(arq["10"]["esperado"]) == D("60000") and D(arq["10"]["contado"]) == D("50000")
    assert D(inf["efectivo"]["base_efectivo"]) == D("50000") and D(inf["efectivo"]["ventas_efectivo"]) == D("10000")
    assert inf["resumen"]["num_ventas"] == 1
    # el informe reimpreso (turno ya cerrado) trae lo mismo
    again = cajero.get(f"/pos/turnos/{inf['turno']['id']}/informe-cierre").json()
    assert again["revision_posterior"] is True


def test_el_informe_de_cierre_sin_diferencia_no_va_a_revision(conn, pos):
    _, pid, cajero = pos
    r = cajero.post(
        "/pos/turnos/actual/cierre", json={"conteo": [{"medio_pago_codigo": "10", "valor_contado": "50000"}]}
    )
    assert r.status_code == 200, r.text
    assert r.json()["revision_posterior"] is False
    assert conn.execute(text("SELECT count(*) FROM auditoria.revisiones")).scalar_one() == 0


def test_el_turno_trae_los_nombres_para_encabezar_comprobantes(pos):
    _, _, cajero = pos
    t = cajero.get("/pos/turnos/actual").json()
    assert t["caja_codigo"] and t["caja_nombre"] and t["sede_nombre"] and t["empresa_nombre"]
