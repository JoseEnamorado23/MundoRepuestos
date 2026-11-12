"""Exportación de reportes a CSV (UTF-8 con BOM, `;` como separador para Excel en español) y Excel (.xlsx)."""

from __future__ import annotations

import csv
import io
from decimal import Decimal

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill

from app.aplicacion.reportes import FilaReporte

COLUMNAS = (
    ("etiqueta", "Concepto"),
    ("num_ventas", "Ventas"),
    ("unidades", "Unidades"),
    ("venta_neta", "Venta neta (sin IVA)"),
    ("impuesto", "IVA"),
    ("total", "Total (con IVA)"),
    ("costo", "Costo"),
    ("utilidad", "Utilidad bruta"),
    ("margen_pct", "Margen %"),
)
XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


def _valor(x):
    return float(x) if isinstance(x, Decimal) else x


def _fmt(x) -> str:
    if x is None:
        return ""
    return str(x).replace(".", ",") if isinstance(x, Decimal) else str(x)


def a_csv(filas: list[FilaReporte], totales: dict, concepto: str) -> bytes:
    buf = io.StringIO()
    w = csv.writer(buf, delimiter=";")
    w.writerow([concepto, *[t for _, t in COLUMNAS[1:]]])
    for f in filas:
        w.writerow([f.etiqueta, *[_fmt(getattr(f, c)) for c, _ in COLUMNAS[1:]]])
    w.writerow(["TOTAL", "", *[_fmt(totales.get(c)) for c, _ in COLUMNAS[2:]]])
    return b"\xef\xbb\xbf" + buf.getvalue().encode("utf-8")


def a_xlsx(filas: list[FilaReporte], totales: dict, concepto: str, titulo: str) -> bytes:
    wb = Workbook()
    ws = wb.active
    ws.title = "Reporte"
    ws["A1"] = titulo
    ws["A1"].font = Font(bold=True, size=13)
    ws.append([])
    ws.append([concepto, *[t for _, t in COLUMNAS[1:]]])
    for cell in ws[3]:
        cell.font = Font(bold=True, color="FFFFFF")
        cell.fill = PatternFill("solid", fgColor="1F2937")
        cell.alignment = Alignment(horizontal="center", wrap_text=True)
    for f in filas:
        ws.append([f.etiqueta, *[_valor(getattr(f, c)) for c, _ in COLUMNAS[1:]]])
    ws.append(["TOTAL", None, *[_valor(totales.get(c)) for c, _ in COLUMNAS[2:]]])
    for cell in ws[ws.max_row]:
        cell.font = Font(bold=True)
    for fila in ws.iter_rows(min_row=4, min_col=4, max_col=8):
        for cell in fila:
            cell.number_format = "#,##0.00"
    ws.column_dimensions["A"].width = 42
    for col in "BCDEFGHI":
        ws.column_dimensions[col].width = 18
    ws.freeze_panes = "B4"
    out = io.BytesIO()
    wb.save(out)
    return out.getvalue()
