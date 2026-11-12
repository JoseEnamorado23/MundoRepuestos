"""Etiquetas con código de barras en PDF (rollo de impresora de etiquetas u hoja carta).

El servicio arma los datos (producto, código, precio vigente) y `generar_pdf` dibuja con reportlab. Un código de 13
dígitos con dígito verificador correcto se imprime como EAN-13; cualquier otro (SKU, códigos internos, EAN de otra
longitud) como Code128, que admite todo el ASCII imprimible.
"""

from __future__ import annotations

import io
import uuid
from dataclasses import dataclass
from decimal import Decimal

from reportlab.graphics.barcode import code128, eanbc
from reportlab.lib.pagesizes import letter
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errores import NoEncontrado, ReglaNegocio
from app.modules.catalogo import servicios as svc
from app.modules.catalogo.models import Producto, ProductoCodigoBarras

FORMATOS = ("rollo", "carta")
MAX_PRODUCTOS = 200
MAX_COPIAS = 100
# rollo: una etiqueta por página (50 x 30 mm, la medida más común de impresora de etiquetas)
ROLLO = (50 * mm, 30 * mm)
# carta: cuadrícula de 3 columnas x 8 filas (66 x 33 mm) con márgenes de 6 x 12 mm
CARTA_COLS, CARTA_FILAS = 3, 8
CARTA_MARGEN = (6 * mm, 12 * mm)


@dataclass(frozen=True)
class Etiqueta:
    nombre: str
    sku: str
    codigo: str
    precio: Decimal | None


def ean13_valido(codigo: str) -> bool:
    if len(codigo) != 13 or not codigo.isdigit():
        return False
    suma = sum(int(c) * (3 if i % 2 else 1) for i, c in enumerate(codigo[:12]))
    return (10 - suma % 10) % 10 == int(codigo[12])


def formato_cop(valor: Decimal | None) -> str:
    if valor is None:
        return "Sin precio"
    return "$ " + f"{valor:,.0f}".replace(",", ".")


def datos_etiquetas(db: Session, producto_ids: list[uuid.UUID], sede_id: uuid.UUID | None) -> list[Etiqueta]:
    """Una etiqueta por producto (en el orden pedido). Código: el principal activo; si no hay, el SKU."""
    if not producto_ids:
        raise ReglaNegocio("Seleccione al menos un producto.", code="sin_productos")
    if len(producto_ids) > MAX_PRODUCTOS:
        raise ReglaNegocio(f"Máximo {MAX_PRODUCTOS} productos por PDF.", code="demasiados_productos")
    productos = {p.id: p for p in db.scalars(select(Producto).where(Producto.id.in_(producto_ids)))}
    faltan = [str(i) for i in producto_ids if i not in productos]
    if faltan:
        raise NoEncontrado(f"Producto(s) no encontrado(s): {', '.join(faltan)}.")
    codigos: dict[uuid.UUID, str] = {}
    for pid, codigo in db.execute(
        select(ProductoCodigoBarras.producto_id, ProductoCodigoBarras.codigo)
        .where(ProductoCodigoBarras.producto_id.in_(producto_ids), ProductoCodigoBarras.activo.is_(True))
        .order_by(ProductoCodigoBarras.es_principal)  # el principal queda de último y gana al sobrescribir
    ):
        codigos[pid] = codigo
    out = []
    for pid in producto_ids:
        p = productos[pid]
        precio = svc.precio_vigente(db, pid, sede_id=sede_id)
        out.append(Etiqueta(p.nombre, p.sku, codigos.get(pid) or p.sku, precio.precio if precio else None))
    return out


def _barra(codigo: str, ancho_max: float, alto: float):
    if ean13_valido(codigo):
        b = eanbc.Ean13BarcodeWidget(codigo, barHeight=alto, barWidth=0.33 * mm, humanReadable=False)
        x0, _, x1, _ = b.getBounds()
        return b, x1 - x0
    try:
        b = code128.Code128(codigo, barHeight=alto, barWidth=0.33 * mm, humanReadable=False)
    except Exception as e:  # caracteres fuera del juego Code128
        raise ReglaNegocio(
            f"El código '{codigo}' no se puede imprimir como código de barras.", code="codigo_invalido"
        ) from e
    # si no cabe, se estrecha el módulo hasta que quepa
    ancho = b.width
    if ancho > ancho_max:
        b = code128.Code128(codigo, barHeight=alto, barWidth=0.33 * mm * ancho_max / ancho, humanReadable=False)
        ancho = b.width
    return b, ancho


def _dibujar(c: canvas.Canvas, e: Etiqueta, x: float, y: float, w: float, h: float) -> None:
    """Dibuja una etiqueta en el rectángulo (x, y, w, h) con el origen abajo a la izquierda."""
    pad = 2 * mm
    nombre = e.nombre if len(e.nombre) <= 44 else e.nombre[:43] + "…"
    c.setFont("Helvetica", 6.5)
    # el nombre en hasta dos líneas
    mitad = nombre.rfind(" ", 0, 24) if len(nombre) > 24 else -1
    lineas = [nombre] if mitad < 0 else [nombre[:mitad], nombre[mitad + 1 :]]
    ty = y + h - pad - 6
    for ln in lineas:
        c.drawString(x + pad, ty, ln)
        ty -= 7
    c.setFont("Helvetica-Bold", 11)
    c.drawString(x + pad, ty - 4, formato_cop(e.precio))
    alto_barra = max(h * 0.30, 8 * mm)
    barra, ancho = _barra(e.codigo, w - 2 * pad, alto_barra)
    by = y + 4 * mm
    bx = x + (w - ancho) / 2
    if hasattr(barra, "drawOn"):
        barra.drawOn(c, bx, by)
    else:  # widget EAN-13
        from reportlab.graphics import renderPDF
        from reportlab.graphics.shapes import Drawing

        x0, y0, x1, y1 = barra.getBounds()
        d = Drawing(x1 - x0, y1 - y0)
        d.add(barra)
        renderPDF.draw(d, c, bx - x0, by - y0)
    c.setFont("Helvetica", 6.5)
    c.drawCentredString(x + w / 2, y + 1.4 * mm, e.codigo)


def generar_pdf(etiquetas: list[Etiqueta], formato: str, copias: int = 1) -> bytes:
    if formato not in FORMATOS:
        raise ReglaNegocio(f"Formato inválido. Opciones: {', '.join(FORMATOS)}.", code="formato_invalido")
    if not 1 <= copias <= MAX_COPIAS:
        raise ReglaNegocio(f"Las copias deben estar entre 1 y {MAX_COPIAS}.", code="copias_invalidas")
    todas = [e for e in etiquetas for _ in range(copias)]
    buf = io.BytesIO()
    if formato == "rollo":
        c = canvas.Canvas(buf, pagesize=ROLLO)
        for e in todas:
            _dibujar(c, e, 0, 0, *ROLLO)
            c.showPage()
    else:
        c = canvas.Canvas(buf, pagesize=letter)
        pw, ph = letter
        mx, my = CARTA_MARGEN
        w, h = (pw - 2 * mx) / CARTA_COLS, (ph - 2 * my) / CARTA_FILAS
        por_pagina = CARTA_COLS * CARTA_FILAS
        for i, e in enumerate(todas):
            k = i % por_pagina
            if i and k == 0:
                c.showPage()
            col, fila = k % CARTA_COLS, k // CARTA_COLS
            _dibujar(c, e, mx + col * w, ph - my - (fila + 1) * h, w, h)
            c.setStrokeColorRGB(0.8, 0.8, 0.8)
            c.rect(mx + col * w, ph - my - (fila + 1) * h, w, h)
            c.setStrokeColorRGB(0, 0, 0)
    c.save()
    return buf.getvalue()
