"""Auditoría automatizada de permisos: TODAS las rutas de la app y la matriz de roles del POS.

1. Toda ruta declara un permiso (`requiere_permiso`) salvo una lista blanca explícita y justificada.
2. La lista blanca no acumula entradas muertas (si una ruta desaparece o gana permiso, hay que quitarla).
3. Cada ruta del POS exige el permiso ESPERADO (tabla `PERMISO_ESPERADO_POS`, escrita a mano: cambiar el permiso de una
   ruta obliga a editarla a propósito, igual que `DEPENDENCIAS` en test_arquitectura.py).
4. Matriz de roles (propietario, cajero, vendedor, sin rol): donde falta el permiso el servidor responde 403
   `permiso_denegado`; donde lo hay, nunca 401/403 por permiso ni 500.
"""

from __future__ import annotations

import uuid
from datetime import timedelta

import pytest

from app.core.seguridad import crear_jwt
from app.main import create_app
from tests.api_helpers import bearer, crear_empleado, sesion_pos
from tests.pos_helpers import construir_pos

API = "/api/v1"

# ------------------------------------------------------------------------------------------------ lista blanca
# (método, ruta) -> por qué NO lleva `requiere_permiso`. Cada entrada se justifica; nada más puede quedar sin permiso.
LISTA_BLANCA: dict[tuple[str, str], str] = {
    ("GET", f"{API}/health"): "sondeo de salud (monitoreo, POS y Docker); no expone datos",
    ("POST", f"{API}/auth/login"): "login de backoffice: la credencial va en el cuerpo (con bloqueo por intentos)",
    ("POST", f"{API}/auth/refresh"): "el refresh token es la credencial",
    (
        "POST",
        f"{API}/auth/logout",
    ): "el refresh token es la credencial; revocar un token ajeno es imposible sin conocerlo",
    ("POST", f"{API}/auth/verificar-administrador"): (
        "credenciales en el cuerpo; el servicio exige `admin.configuracion` y audita (lo usa el POS)"
    ),
    ("GET", f"{API}/auth/me"): "devuelve solo los datos y permisos del propio token; no hay permiso que pedir",
    ("POST", f"{API}/pos/auth/pin"): (
        "login del POS: token de dispositivo + PIN/carné; el servicio exige `pos.acceder` y sede asignada"
    ),
    ("GET", f"{API}/organizacion/sedes"): (
        "cualquier sesión ve SOLO su propia sede (todas únicamente con `admin.usuarios`); lo usan los selectores"
    ),
    ("GET", f"{API}/catalogo/archivos/{{clave:path}}"): (
        "imágenes públicas del catálogo (las pide un <img> sin cabecera; también la tienda en línea)"
    ),
}

# Rutas que no son `APIRoute`: documentación y estáticos del backoffice (decididas en app/main.py).
OTRAS_RUTAS_PERMITIDAS = {f"{API}/openapi.json", f"{API}/docs", f"{API}/redoc", "/docs/oauth2-redirect", "/admin"}

# ------------------------------------------------------------------------------------------------ POS esperado
PERMISO_ESPERADO_POS: dict[tuple[str, str], str] = {
    ("POST", f"{API}/pos/autorizaciones"): "pos.acceder",
    ("POST", f"{API}/pos/turnos"): "cajas.turno.abrir",
    ("GET", f"{API}/pos/turnos/actual"): "cajas.turno.abrir",
    ("POST", f"{API}/pos/turnos/actual/movimientos"): "cajas.movimientos",
    ("GET", f"{API}/pos/turnos/actual/movimientos"): "cajas.movimientos",
    ("GET", f"{API}/pos/turnos/actual/medios-usados"): "cajas.turno.cerrar",
    ("POST", f"{API}/pos/turnos/actual/cierre"): "cajas.turno.cerrar",
    ("GET", f"{API}/pos/turnos/{{turno_id}}/informe-cierre"): "ventas.ver",
    ("GET", f"{API}/pos/motivos-movimiento-caja"): "cajas.movimientos",
    ("POST", f"{API}/pos/ventas"): "pos.cobrar",
    ("GET", f"{API}/pos/ventas"): "ventas.ver",
    ("POST", f"{API}/pos/ventas/espera"): "pos.vender",
    ("GET", f"{API}/pos/ventas/espera"): "pos.vender",
    ("GET", f"{API}/pos/ventas/espera/{{venta_id}}"): "pos.vender",
    ("DELETE", f"{API}/pos/ventas/espera/{{venta_id}}"): "pos.vender",
    ("GET", f"{API}/pos/ventas/{{venta_id}}"): "ventas.ver",
    ("GET", f"{API}/pos/ventas/{{venta_id}}/ticket"): "ventas.ver",
    ("GET", f"{API}/pos/ventas/{{venta_id}}/estado-fiscal"): "ventas.ver",
    ("POST", f"{API}/pos/devoluciones"): "pos.cobrar",
    ("GET", f"{API}/pos/devoluciones"): "ventas.ver",
    ("GET", f"{API}/pos/devoluciones/{{devolucion_id}}"): "ventas.ver",
    ("GET", f"{API}/pos/motivos-devolucion"): "ventas.ver",
    ("GET", f"{API}/pos/terceros"): "pos.vender",
    ("POST", f"{API}/pos/terceros"): "pos.vender",
    ("POST", f"{API}/pos/solicitudes-autorizacion"): "pos.acceder",
    ("GET", f"{API}/pos/solicitudes-autorizacion/{{solicitud_id}}"): "pos.acceder",
    ("GET", f"{API}/pos/productos/codigo/{{codigo}}"): "catalogo.ver",
}


# ------------------------------------------------------------------------------------------------ recorrido
def _llamadas(dependant, acumulado: list) -> list:
    for sub in dependant.dependencies:
        acumulado.append(sub.call)
        _llamadas(sub, acumulado)
    return acumulado


def _rutas(app):
    """(método, ruta, permiso|None, canal|None) de cada `APIRoute`, incluidas las de los routers incluidos."""
    visto = []
    for r in app.routes:
        contextos = list(r.effective_route_contexts()) if hasattr(r, "effective_route_contexts") else [r]
        for c in contextos:
            dependant = getattr(c, "dependant", None)
            if dependant is None:
                continue
            exigencias = [x for x in _llamadas(dependant, []) if hasattr(x, "permiso")]
            permiso = exigencias[0].permiso if exigencias else None
            canal = exigencias[0].canal if exigencias else None
            for m in sorted(c.methods - {"HEAD", "OPTIONS"}):
                visto.append((m, c.path, permiso, canal))
    return visto


@pytest.fixture(scope="module")
def rutas():
    return _rutas(create_app())


def test_se_recorren_todas_las_rutas(rutas):
    assert len(rutas) > 100, "el recorrido de rutas dejó de ver las rutas incluidas (¿cambió FastAPI?)"
    assert any(r[:3] == ("POST", f"{API}/pos/ventas", "pos.cobrar") for r in rutas)


def test_toda_ruta_declara_un_permiso_o_esta_en_la_lista_blanca(rutas):
    sin_permiso = sorted((m, p) for m, p, perm, _ in rutas if perm is None)
    no_justificadas = [x for x in sin_permiso if x not in LISTA_BLANCA]
    assert not no_justificadas, f"rutas SIN permiso y fuera de la lista blanca: {no_justificadas}"


def test_la_lista_blanca_no_tiene_entradas_muertas(rutas):
    por_clave = {(m, p): perm for m, p, perm, _ in rutas}
    muertas = [k for k in LISTA_BLANCA if k not in por_clave]
    con_permiso = [k for k in LISTA_BLANCA if por_clave.get(k) is not None]
    assert not muertas, f"entradas de la lista blanca que ya no existen: {muertas}"
    assert not con_permiso, f"entradas de la lista blanca que ya declaran permiso (quitarlas): {con_permiso}"
    assert all(LISTA_BLANCA[k].strip() for k in LISTA_BLANCA)


def test_las_demas_rutas_son_solo_documentacion_y_estaticos():
    app = create_app()
    otras = {
        getattr(r, "path", "")
        for r in app.routes
        if not hasattr(r, "effective_route_contexts") and not hasattr(r, "dependant")
    }
    assert otras <= OTRAS_RUTAS_PERMITIDAS, f"rutas fuera de API no previstas: {otras - OTRAS_RUTAS_PERMITIDAS}"


def test_cada_ruta_pos_exige_el_permiso_esperado(rutas):
    pos = {(m, p): perm for m, p, perm, _ in rutas if p.startswith(f"{API}/pos/") and (m, p) not in LISTA_BLANCA}
    assert pos == PERMISO_ESPERADO_POS, (
        f"sobran/faltan: {set(pos) ^ set(PERMISO_ESPERADO_POS)}; distintas: "
        f"{ {k: (pos[k], PERMISO_ESPERADO_POS[k]) for k in pos if k in PERMISO_ESPERADO_POS and pos[k] != PERMISO_ESPERADO_POS[k]} }"
    )


# ------------------------------------------------------------------------------------------------ matriz de roles
ROLES = ["propietario", "cajero", "vendedor", "sin_rol"]
_SUSTITUTOS = {"codigo": "ABC123"}


def _url(ruta: str) -> str:
    out = ruta
    for nombre in ("turno_id", "venta_id", "devolucion_id", "solicitud_id"):
        out = out.replace("{" + nombre + "}", str(uuid.uuid4()))
    for nombre, valor in _SUSTITUTOS.items():
        out = out.replace("{" + nombre + "}", valor)
    return out


@pytest.fixture
def matriz(conn, db, client):
    """Un empleado por rol en la misma sede y un token de sesión POS para cada uno (el de «sin rol» se firma a mano:
    por la API ni siquiera podría iniciar sesión, ver `test_sin_rol_no_entra_al_pos`)."""
    pm = construir_pos(conn, db)
    sede = uuid.UUID(pm.sede)
    emps = {
        "propietario": crear_empleado(db, roles=["propietario"], sedes=[sede], pin="246810"),
        "cajero": pm.mundo.cajero,
        "vendedor": pm.vendedor,
        "sin_rol": crear_empleado(db, roles=[], sedes=[sede], pin="555555"),
    }
    db.commit()
    tokens = {}
    for rol, emp in emps.items():
        tokens[rol], _ = crear_jwt(
            {"sub": str(emp.id), "typ": "pos", "dsp": str(pm.mundo.dispositivo_id), "caja": pm.caja, "sede": pm.sede},
            timedelta(minutes=5),
        )
    from app.modules.identidad.servicios import permisos_de

    permisos = {rol: permisos_de(db, emp.id) for rol, emp in emps.items()}
    return pm, tokens, permisos


def test_sin_rol_no_entra_al_pos(client, matriz):
    pm, _, permisos = matriz
    assert permisos["sin_rol"] == frozenset()
    r = client.post(f"{API}/pos/auth/pin", json={"pin": "555555"}, headers=pm.mundo.cabecera_disp())
    assert r.status_code == 403 and r.json()["code"] == "permiso_denegado"


def test_los_roles_esperados_tienen_los_permisos_que_se_asumen(matriz):
    """Ancla la matriz a la realidad documentada (docs/permisos.md): vendedor no cobra, cajero sí, etc."""
    _, _, p = matriz
    assert "pos.cobrar" in p["cajero"] and "pos.cobrar" not in p["vendedor"]
    assert "pos.vender" in p["vendedor"] and "cajas.turno.abrir" not in p["vendedor"]
    assert "pos.acceder" in p["vendedor"] and "pos.acceder" not in p["sin_rol"]
    assert {"pos.cobrar", "ventas.ver", "catalogo.ver"} <= p["propietario"]


def test_matriz_de_roles_en_todas_las_rutas_pos(client, rutas, matriz):
    _, tokens, permisos = matriz
    fallos: list[str] = []
    for metodo, ruta, permiso, _canal in sorted(r for r in rutas if r[1].startswith(f"{API}/pos/") and r[2]):
        for rol in ROLES:
            r = client.request(
                metodo, _url(ruta), headers=bearer(tokens[rol]), json={} if metodo in ("POST",) else None
            )
            esperado_403 = permiso not in permisos[rol]
            etiqueta = f"{rol:11} {metodo:6} {ruta} (exige {permiso})"
            if esperado_403:
                if r.status_code != 403 or r.json().get("code") != "permiso_denegado":
                    fallos.append(f"{etiqueta}: esperaba 403 permiso_denegado y fue {r.status_code} {r.text[:120]}")
            elif r.status_code in (401, 403) or r.status_code >= 500:
                fallos.append(f"{etiqueta}: con el permiso no debía fallar así: {r.status_code} {r.text[:120]}")
    assert not fallos, "\n".join(fallos)


def test_un_token_de_backoffice_no_sirve_en_rutas_de_canal_pos(client, rutas, matriz):
    pm, _, _ = matriz
    from tests.api_helpers import token_de

    admin_token = token_de(client, pm.mundo.admin.usuario)
    solo_pos = sorted((m, p) for m, p, perm, canal in rutas if canal == "pos")
    assert solo_pos, "debería haber rutas con canal='pos'"
    for metodo, ruta in solo_pos:
        r = client.request(metodo, _url(ruta), headers=bearer(admin_token), json={} if metodo == "POST" else None)
        assert r.status_code in (401, 403), f"{metodo} {ruta} aceptó un token de backoffice: {r.status_code}"


def test_sesion_pos_sirve_para_login_real(client, matriz):
    """Sanidad: el login real del cajero entrega un token que las rutas aceptan."""
    pm, _, _ = matriz
    token = sesion_pos(client, pm.mundo, "111111")
    r = client.get(f"{API}/pos/motivos-devolucion", headers=bearer(token))
    assert r.status_code == 200


# ------------------------------------------------------------------------------------------------ admin.configuracion
def test_verificar_administrador_lo_decide_el_servidor(client, db, matriz):
    """El POS protege su configuración con este endpoint: sin `admin.configuracion` el SERVIDOR responde 403 y no deja
    sesión de refresh (a diferencia del login)."""
    from sqlalchemy import func, select

    from app.modules.identidad.models import SesionRefresh
    from tests.api_helpers import PASSWORD

    pm, _, _ = matriz
    antes = db.scalar(select(func.count()).select_from(SesionRefresh))
    verificar = f"{API}/auth/verificar-administrador"

    ok = client.post(verificar, json={"usuario": pm.mundo.admin.usuario, "password": PASSWORD})
    assert ok.status_code == 204, ok.text
    cajero = client.post(verificar, json={"usuario": pm.mundo.cajero.usuario, "password": PASSWORD})
    assert cajero.status_code == 403 and cajero.json()["code"] == "permiso_denegado"
    mala = client.post(verificar, json={"usuario": pm.mundo.admin.usuario, "password": "incorrecta"})
    assert mala.status_code == 401 and mala.json()["code"] == "credenciales_invalidas"
    inexistente = client.post(verificar, json={"usuario": "no_existe", "password": PASSWORD})
    assert inexistente.status_code == 401

    assert db.scalar(select(func.count()).select_from(SesionRefresh)) == antes, "no debe dejar sesiones de refresh"
