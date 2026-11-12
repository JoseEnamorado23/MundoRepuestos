// Contador de billetes y monedas (denominaciones colombianas) para el conteo ciego del cierre de turno.

export interface Denominacion {
  valor: number
  tipo: 'billete' | 'moneda'
}

/** Billetes y monedas de curso legal en Colombia, de mayor a menor. */
export const DENOMINACIONES: readonly Denominacion[] = [
  { valor: 100_000, tipo: 'billete' },
  { valor: 50_000, tipo: 'billete' },
  { valor: 20_000, tipo: 'billete' },
  { valor: 10_000, tipo: 'billete' },
  { valor: 5_000, tipo: 'billete' },
  { valor: 2_000, tipo: 'billete' },
  { valor: 1_000, tipo: 'moneda' },
  { valor: 500, tipo: 'moneda' },
  { valor: 200, tipo: 'moneda' },
  { valor: 100, tipo: 'moneda' },
  { valor: 50, tipo: 'moneda' },
]

/** Cantidad de piezas por denominación (clave = valor). Las cantidades inválidas cuentan como 0. */
export type Conteo = Record<number, number>

const piezas = (n: unknown): number => {
  const x = typeof n === 'number' ? n : Number(n)
  return Number.isFinite(x) && x > 0 ? Math.floor(x) : 0
}

/** Total en pesos: Σ valor × piezas. Solo suma denominaciones conocidas. */
export function totalConteo(conteo: Conteo): number {
  return DENOMINACIONES.reduce((suma, d) => suma + d.valor * piezas(conteo[d.valor]), 0)
}

/** Subtotal de una denominación. */
export const subtotalDenominacion = (conteo: Conteo, valor: number): number => valor * piezas(conteo[valor])

/** Cantidad total de piezas contadas. */
export const totalPiezas = (conteo: Conteo): number =>
  DENOMINACIONES.reduce((suma, d) => suma + piezas(conteo[d.valor]), 0)

/** Cambia las piezas de una denominación (devuelve un conteo nuevo; nunca negativo). */
export function fijarPiezas(conteo: Conteo, valor: number, cantidad: number): Conteo {
  return { ...conteo, [valor]: piezas(cantidad) }
}
