// Formatos compartidos (es-CO, America/Bogota). La API entrega decimales como texto ("12500.00") y fechas ISO con zona.

const ZONA = 'America/Bogota'
const fmtCOP = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 })
const fmtNum = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 3 })
const fmtPct = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 1, minimumFractionDigits: 1 })
const fmtFecha = new Intl.DateTimeFormat('es-CO', { timeZone: ZONA, day: '2-digit', month: 'short', year: 'numeric' })
// Se arman por partes (no con `format().replace(...)`): según la versión de ICU el texto trae «12 de nov», espacios duros
// o «p. m.» con/sin puntos, y quitar puntos a ciegas dejaba «02:09 p m».
const FECHA_HORA = { timeZone: ZONA, day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true } as const
const fmtFechaHora = new Intl.DateTimeFormat('es-CO', FECHA_HORA)
const fmtHora = new Intl.DateTimeFormat('es-CO', { timeZone: ZONA, hour: 'numeric', minute: '2-digit', hour12: true })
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

function partes(fmt: Intl.DateTimeFormat, d: Date): Record<string, string> {
  return Object.fromEntries(fmt.formatToParts(d).map((p) => [p.type, p.value]))
}

/** «a. m.» / «p. m.» siempre con puntos y un espacio normal, venga como venga de ICU («PM», «p. m.», «p. m.»). */
function jornada(valor: string | undefined): string {
  const m = /^\s*([ap])\.?\s*m\.?\s*$/i.exec(valor ?? '')
  return m ? `${m[1]!.toLowerCase()}. m.` : (valor ?? '').trim()
}

/** «2:09 p. m.» (12 horas, sin cero a la izquierda: lo que se lee en un tiquete o en pantalla). */
export function formatoHora(v: string | Date | null | undefined): string {
  const d = aFecha(v)
  if (!d) return '—'
  const p = partes(fmtHora, d)
  return `${p.hour}:${p.minute} ${jornada(p.dayPeriod)}`
}

/** «12 nov, 2:09 p. m.» (día y hora de Bogotá; el año no se muestra: use `formatoFecha` si hace falta). */
export function formatoFechaHora(v: string | Date | null | undefined): string {
  const d = aFecha(v)
  if (!d) return '—'
  const p = partes(fmtFechaHora, d)
  return `${p.day} ${p.month!.replace(/\./g, '')}, ${p.hour}:${p.minute} ${jornada(p.dayPeriod)}`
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
