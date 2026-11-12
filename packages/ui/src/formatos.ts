// Formatos compartidos (es-CO, America/Bogota). La API entrega decimales como texto ("12500.00") y fechas ISO con zona.

const ZONA = 'America/Bogota'
const fmtCOP = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 })
const fmtNum = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 3 })
const fmtPct = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 1, minimumFractionDigits: 1 })
const fmtFecha = new Intl.DateTimeFormat('es-CO', { timeZone: ZONA, day: '2-digit', month: 'short', year: 'numeric' })
const fmtFechaHora = new Intl.DateTimeFormat('es-CO', {
  timeZone: ZONA,
  day: '2-digit',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
})
const fmtHora = new Intl.DateTimeFormat('es-CO', { timeZone: ZONA, hour: '2-digit', minute: '2-digit' })
const fmtDia = new Intl.DateTimeFormat('en-CA', { timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit' })

export function aNumero(v: string | number | null | undefined): number {
  if (v === null || v === undefined || v === '') return 0
  const n = typeof v === 'number' ? v : Number(v)
  return Number.isFinite(n) ? n : 0
}

/** "$ 12.500" (sin decimales; el espacio duro de Intl se normaliza a un espacio normal). */
export function formatoCOP(v: string | number | null | undefined): string {
  return fmtCOP.format(Math.round(aNumero(v))).replace(/ /g, ' ')
}

export function formatoCantidad(v: string | number | null | undefined): string {
  return fmtNum.format(aNumero(v))
}

/** "12,5 %" a partir de 12.5. */
export function formatoPorcentaje(v: string | number | null | undefined): string {
  return `${fmtPct.format(aNumero(v))} %`
}

function aFecha(v: string | Date | null | undefined): Date | null {
  if (!v) return null
  const d = v instanceof Date ? v : new Date(v)
  return Number.isNaN(d.getTime()) ? null : d
}

/** "12 nov 2026". */
export function formatoFecha(v: string | Date | null | undefined): string {
  const d = aFecha(v)
  return d ? fmtFecha.format(d).replace(/\./g, '') : '—'
}

/** "12 nov, 03:45 p. m." */
export function formatoFechaHora(v: string | Date | null | undefined): string {
  const d = aFecha(v)
  return d ? fmtFechaHora.format(d).replace(/\./g, '').replace(/ /g, ' ') : '—'
}

export function formatoHora(v: string | Date | null | undefined): string {
  const d = aFecha(v)
  return d ? fmtHora.format(d).replace(/ /g, ' ') : '—'
}

/** "2026-11-12" del día calendario de Bogotá (lo que el backend espera en `fecha`, `desde`, `hasta`). */
export function diaISO(v: Date = new Date()): string {
  return fmtDia.format(v)
}

/** Suma `n` días a un "YYYY-MM-DD" (sin depender de la zona del navegador). */
export function sumarDias(dia: string, n: number): string {
  const [a, m, d] = dia.split('-').map(Number)
  const f = new Date(Date.UTC(a!, m! - 1, d! + n))
  return f.toISOString().slice(0, 10)
}

/** Hace cuánto: "hace 5 min", "hace 2 h". */
export function hace(v: string | Date | null | undefined, ahora: Date = new Date()): string {
  const d = aFecha(v)
  if (!d) return '—'
  const s = Math.max(0, Math.round((ahora.getTime() - d.getTime()) / 1000))
  if (s < 60) return 'hace un momento'
  if (s < 3600) return `hace ${Math.floor(s / 60)} min`
  if (s < 86400) return `hace ${Math.floor(s / 3600)} h`
  return `hace ${Math.floor(s / 86400)} d`
}
