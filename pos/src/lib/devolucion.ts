// Cantidades devolvibles de una venta y armado de la devolución. Las cantidades del dominio van con 3 decimales
// (NUMERIC(14,3)); se trabaja en milésimas enteras para no arrastrar errores de coma flotante.

const MIL = 1000
const aMilesimas = (x: number | string): number => Math.round(Number(x) * MIL)
const deMilesimas = (m: number): number => m / MIL

export interface LineaDevolvible {
  /** `venta_items.id` */
  id: string
  cantidad: number | string
  /** Lo ya devuelto en devoluciones anteriores (0 si nada). */
  cantidad_devuelta?: number | string | null
}

/** vendido − ya devuelto (nunca negativo). */
export function cantidadDevolvible(vendida: number | string, devuelta: number | string | null | undefined): number {
  return deMilesimas(Math.max(0, aMilesimas(vendida) - aMilesimas(devuelta ?? 0)))
}

/** Normaliza el texto que escribe el cajero: coma o punto decimal, sin signos ni letras. */
export function parsearCantidad(txt: string): number {
  const limpio = txt.replace(',', '.').replace(/[^\d.]/g, '')
  const n = Number(limpio)
  return Number.isFinite(n) ? Math.round(n * MIL) / MIL : 0
}

export interface SeleccionDevolucion {
  [lineaId: string]: { cantidad: number; destino: 'vendible' | 'averias' }
}

/** Ajusta la cantidad pedida a [0, devolvible]. */
export function acotarCantidad(pedida: number, devolvible: number): number {
  return deMilesimas(Math.min(Math.max(0, aMilesimas(pedida)), aMilesimas(devolvible)))
}

/** Errores de la selección (vacía, por encima de lo devolvible). Lista vacía = válida. */
export function validarSeleccion(lineas: LineaDevolvible[], sel: SeleccionDevolucion): string[] {
  const errores: string[] = []
  const elegidas = lineas.filter((l) => (sel[l.id]?.cantidad ?? 0) > 0)
  if (elegidas.length === 0) errores.push('Elija al menos un ítem con cantidad mayor que cero.')
  for (const l of elegidas) {
    const max = cantidadDevolvible(l.cantidad, l.cantidad_devuelta)
    if (aMilesimas(sel[l.id]!.cantidad) > aMilesimas(max)) errores.push(`La cantidad supera lo devolvible (${max}).`)
  }
  return errores
}

/** Ítems del cuerpo de POST /pos/devoluciones (cantidades como texto). */
export function itemsDeDevolucion(lineas: LineaDevolvible[], sel: SeleccionDevolucion) {
  return lineas
    .filter((l) => (sel[l.id]?.cantidad ?? 0) > 0)
    .map((l) => ({
      venta_item_id: l.id,
      cantidad: String(sel[l.id]!.cantidad),
      destino: sel[l.id]!.destino,
    }))
}

/** Valor estimado a reembolsar: proporcional al total de cada línea (el servidor calcula el definitivo). */
export function estimarReembolso(
  lineas: (LineaDevolvible & { total_linea: number | string })[],
  sel: SeleccionDevolucion,
): number {
  let total = 0
  for (const l of lineas) {
    const q = sel[l.id]?.cantidad ?? 0
    const vendida = Number(l.cantidad)
    if (q > 0 && vendida > 0) total += (Number(l.total_linea) * q) / vendida
  }
  return Math.round(total * 100) / 100
}
