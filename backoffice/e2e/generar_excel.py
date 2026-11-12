"""Genera los Excel de prueba para el E2E de importación (se ejecuta con el venv del backend: tiene openpyxl).

Uso: uv run python ../backoffice/e2e/generar_excel.py <carpeta_salida>

* con_errores.xlsx: 3 filas; la 2 no trae nombre y la 3 usa una bodega que no existe.
* valido.xlsx: 2 productos nuevos (categoría e impuesto válidos).
"""

import sys
from pathlib import Path

from openpyxl import Workbook

COLS = [
    "sku", "nombre", "categoria", "marca", "referencias", "codigos_barras", "impuesto",
    "precio_venta", "costo", "stock_inicial", "bodega", "ubicacion", "stock_minimo",
]  # fmt: skip


def escribir(ruta: Path, filas: list[list]) -> None:
    wb = Workbook()
    ws = wb.active
    ws.title = "productos"
    ws.append(COLS)
    for f in filas:
        ws.append(f)
    wb.save(ruta)


def main(salida: Path) -> None:
    salida.mkdir(parents=True, exist_ok=True)
    escribir(
        salida / "con_errores.xlsx",
        [
            ["E2E-OK-1", "Producto de prueba uno", "Pruebas E2E", "", "", "", "IVA19", 10000, 6000, 5, "B01", "", 1],
            ["E2E-ERR-2", "", "Pruebas E2E", "", "", "", "IVA19", 10000, 6000, "", "", "", ""],
            ["E2E-ERR-3", "Producto con bodega mala", "Pruebas E2E", "", "", "", "IVA19", 9000, 5000, 3, "NOEXISTE", "", ""],
        ],
    )
    escribir(
        salida / "valido.xlsx",
        [
            ["E2E-IMP-1", "Importado E2E uno", "Pruebas E2E", "", "", "", "IVA19", 15000, 9000, 10, "B01", "", 2],
            ["E2E-IMP-2", "Importado E2E dos", "Pruebas E2E", "", "", "", "IVA19", 25000, 15000, 4, "B01", "", 1],
        ],
    )


if __name__ == "__main__":
    main(Path(sys.argv[1]))
