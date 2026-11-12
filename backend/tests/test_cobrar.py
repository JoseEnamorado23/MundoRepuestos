"""Seguridad del cobro (`pos.cobrar`) y cierre de turno por medios con movimientos (0013)."""

from __future__ import annotations

from decimal import Decimal

import pytest

from tests.pos_helpers import Cliente, construir_pos, efectivo, linea, producto, uid7

D = Decimal


@pytest.fixture
def pos(conn, db, client):
    pm = construir_pos(conn, db)
    pid = producto(conn, db, pm, "Filtro de aceite", "10000")
    return pm, pid, Cliente(client, pm, "111111")


def _tarjeta(valor):
    return {"medio_pago_codigo": "48", "valor": str(valor), "referencia": "AP-1234", "canal_pago": "datafono"}


def test_el_vendedor_con_token_valido_no_puede_confirmar_una_venta(pos, client):
    pm, pid, cajero = pos
    cajero.abrir_turno()
    vendedor = Cliente(client, pm, "333333")
    r = vendedor.vender([linea(pid)], [efectivo(10000)])
    assert r.status_code == 403
    assert r.json()["code"] == "permiso_denegado" and "pos.cobrar" in r.json()["detail"]


def test_el_vendedor_no_cobra_una_venta_en_espera_pero_si_la_arma(pos, client):
    pm, pid, cajero = pos
    cajero.abrir_turno()
    vendedor = Cliente(client, pm, "333333")
    vid = uid7()
    r = vendedor.post("/pos/ventas/espera", json={"id": vid, "lineas": [linea(pid)], "notas": "mostrador"})
    assert r.status_code == 201, r.text
    r = vendedor.post("/pos/ventas", json={"id": vid, "lineas": [linea(pid)], "pagos": [efectivo(10000)]})
    assert r.status_code == 403 and "pos.cobrar" in r.json()["detail"]
    # el cajero dueño del turno sí la cobra (mismo id)
    r = cajero.post("/pos/ventas", json={"id": vid, "lineas": [linea(pid)], "pagos": [efectivo(10000)]})
    assert r.status_code == 201, r.text
    assert r.json()["cajero_id"] and r.json()["vendedor_id"]


def test_el_vendedor_no_registra_devoluciones(pos, client):
    pm, pid, cajero = pos
    cajero.abrir_turno()
    v = cajero.vender([linea(pid)], [efectivo(10000)]).json()
    vendedor = Cliente(client, pm, "333333")
    r = vendedor.post(
        "/pos/devoluciones",
        json={
            "id": uid7(),
            "venta_id": v["id"],
            "motivo_codigo": "cliente_desiste",
            "reembolso": "efectivo",
            "items": [{"venta_item_id": v["lineas"][0]["id"], "cantidad": "1"}],
        },
    )
    assert r.status_code == 403 and "pos.cobrar" in r.json()["detail"]


def test_quien_cobra_debe_ser_el_dueno_del_turno_de_la_caja(pos, client):
    pm, pid, cajero = pos
    cajero.abrir_turno()
    otro = Cliente(client, pm, "222222")  # cajero con pos.cobrar pero sin turno propio
    r = otro.vender([linea(pid)], [efectivo(10000)])
    assert r.status_code == 403 and r.json()["code"] == "turno_ajeno"


def test_pos_cobrar_lo_tienen_los_roles_que_abren_turno_y_no_el_vendedor(conn):
    from sqlalchemy import text

    filas = conn.execute(
        text(
            "SELECT r.codigo, bool_or(rp.permiso_codigo = 'pos.cobrar') cobra, "
            "bool_or(rp.permiso_codigo = 'cajas.turno.abrir') abre "
            "FROM identidad.roles r JOIN identidad.roles_permisos rp ON rp.rol_id = r.id GROUP BY r.codigo"
        )
    ).all()
    por_rol = {c: (cobra, abre) for c, cobra, abre in filas}
    assert all(cobra == abre for cobra, abre in por_rol.values())
    assert por_rol["cajero"][0] and not por_rol["vendedor"][0]


def test_medios_usados_no_revela_montos_y_el_efectivo_va_siempre(pos):
    _, pid, cajero = pos
    cajero.abrir_turno()
    r = cajero.get("/pos/turnos/actual/medios-usados")
    assert r.status_code == 200 and [m["codigo"] for m in r.json()] == ["10"]
    assert cajero.vender([linea(pid)], [_tarjeta(10000)]).status_code == 201
    r = cajero.get("/pos/turnos/actual/medios-usados")
    assert [m["codigo"] for m in r.json()] == ["10", "48"]
    assert all(set(m) == {"codigo", "nombre"} for m in r.json())


def test_un_medio_con_movimientos_no_declarado_se_trata_como_declarado_en_cero(pos):
    _, pid, cajero = pos
    cajero.abrir_turno("50000")
    assert cajero.vender([linea(pid)], [_tarjeta(10000)]).status_code == 201
    # solo se declara el efectivo: la tarjeta (con movimientos) queda declarada en 0 -> diferencia de -10 000
    r = cajero.post(
        "/pos/turnos/actual/cierre", json={"conteo": [{"medio_pago_codigo": "10", "valor_contado": "50000"}]}
    )
    assert r.status_code == 200, r.text
    arq = {a["medio_pago_codigo"]: a for a in r.json()["arqueos"]}
    assert D(arq["48"]["esperado"]) == D("10000") and D(arq["48"]["contado"]) == 0
    assert D(arq["48"]["diferencia"]) == D("-10000")
    assert D(r.json()["diferencia_total"]) == D("-10000")


def test_la_espera_recuerda_el_descuento_global_para_avisar_al_retomar(pos, client):
    pm, pid, cajero = pos
    vendedor = Cliente(client, pm, "333333")
    vid = uid7()
    r = vendedor.post("/pos/ventas/espera", json={"id": vid, "lineas": [linea(pid, "2")], "descuento_global_pct": "10"})
    assert r.status_code == 201, r.text
    assert D(r.json()["descuento_global_pct"]) == D("10")
    assert D(r.json()["lineas"][0]["descuento_pct"]) == D("10")  # ya repartido en cada línea
    got = cajero.get(f"/pos/ventas/espera/{vid}").json()
    assert D(got["descuento_global_pct"]) == D("10")
    # una venta sin descuento global informa 0
    r = vendedor.post("/pos/ventas/espera", json={"id": uid7(), "lineas": [linea(pid)]})
    assert D(r.json()["descuento_global_pct"]) == 0
