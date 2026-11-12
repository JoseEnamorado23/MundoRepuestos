// Comprobantes de caja (devolución, ingreso/retiro de efectivo, informe de cierre). Misma idea que la tirilla de venta:
// una representación intermedia (`Tirilla`) que consumen el renderer ESC/POS y la vista previa HTML.
import type { Devolucion, InformeCierre, MovimientoCaja, Ticket } from '@/api/pos'
import { aNumero, formatoCantidad, formatoCOP } from '@/lib/dinero'
import { columnasDe, envolver, fecha, type Bloque, type OpcionesTirilla, type Tirilla } from './tirilla'

const centro = (s: string, negrita = false): Bloque => ({ t: 'texto', s, alinear: 'centro', negrita })

function lineasCentradas(s: string, cols: number, negrita = false): Bloque[] {
  return envolver(s, cols).map((x) => centro(x, negrita))
}

function pie(cols: number): Bloque[] {
  return [
    { t: 'espacio', n: 2 },
    { t: 'texto', s: '_'.repeat(Math.min(cols, 32)), alinear: 'centro' },
    centro('Firma'),
    { t: 'espacio', n: 3 },
    { t: 'corte' },
  ]
}

const NOMBRES_MEDIO: Record<string, string> = { '10': 'Efectivo', '48': 'Tarjeta crédito', '49': 'Tarjeta débito', '47': 'Transferencia / QR' }
const medio = (codigo: string, nombre?: string | null) => nombre ?? NOMBRES_MEDIO[codigo] ?? `Medio ${codigo}`

// ------------------------------------------------------------------------------------------------ devolución
export interface DatosDevolucion {
  devolucion: Devolucion
  /** Ticket de la venta original: da la empresa, la sede y el número del ticket. */
  ticket: Ticket
  /** Descripción de cada ítem devuelto, por `venta_item_id`. */
  descripciones: Record<string, string>
  motivo: string
  cajero: string
}

const LEYENDA_NC: Record<string, string> = {
  pendiente_envio: 'Nota crédito pendiente de envío a la DIAN',
  enviado: 'Nota crédito en validación ante la DIAN',
  aceptado: 'Nota crédito electrónica aceptada',
  rechazado: 'Nota crédito en revisión (rechazada por la DIAN)',
}

export function construirTirillaDevolucion(d: DatosDevolucion, op: OpcionesTirilla): Tirilla {
  const cols = columnasDe(op.ancho)
  const { devolucion: dev, ticket: t } = d
  const b: Bloque[] = []
  b.push(...lineasCentradas(t.empresa.nombre_comercial || t.empresa.razon_social, cols, true))
  b.push(centro(`NIT ${t.empresa.nit}`), ...lineasCentradas(`Sede ${t.sede.nombre}`, cols))
  b.push({ t: 'sep' })
  b.push(centro('COMPROBANTE DE DEVOLUCIÓN', true))
  b.push({ t: 'sep' })
  b.push({ t: 'fila', izq: 'Venta', der: t.venta.numero_ticket })
  b.push({ t: 'fila', izq: 'Devolución', der: dev.id.slice(-8).toUpperCase() })
  b.push({ t: 'fila', izq: 'Fecha', der: fecha(dev.confirmada_at) })
  b.push({ t: 'fila', izq: 'Atendió', der: d.cajero })
  for (const s of envolver(`Motivo: ${d.motivo}`, cols)) b.push({ t: 'texto', s })
  b.push({ t: 'sep' })
  for (const l of dev.lineas) {
    for (const s of envolver(d.descripciones[l.venta_item_id] ?? l.producto_id, cols)) b.push({ t: 'texto', s })
    b.push({ t: 'fila', izq: `  ${formatoCantidad(l.cantidad)} und${l.reintegra_stock ? '' : ' (averías)'}`, der: formatoCOP(l.total_linea) })
  }
  b.push({ t: 'sep' })
  b.push({ t: 'fila', izq: 'Subtotal', der: formatoCOP(dev.subtotal) })
  b.push({ t: 'fila', izq: 'IVA', der: formatoCOP(dev.impuesto_total) })
  b.push({ t: 'fila', izq: 'TOTAL DEVUELTO', der: formatoCOP(dev.total), negrita: true, grande: true })
  b.push({ t: 'sep' })
  for (const r of dev.reembolsos)
    b.push({ t: 'fila', izq: `Reembolso ${medio(r.medio_pago_codigo)}${r.referencia ? ' ' + r.referencia : ''}`, der: formatoCOP(r.valor) })
  b.push({ t: 'sep' })
  const nc = dev.documento_fiscal
  if (nc) {
    b.push(...lineasCentradas(LEYENDA_NC[nc.estado] ?? `Nota crédito: ${nc.estado}`, cols, true))
    if (nc.numero_completo) b.push(centro(`No. ${nc.numero_completo}`, true))
    if (nc.cufe_cude) {
      b.push({ t: 'texto', s: 'CUDE:', negrita: true })
      for (const s of envolver(nc.cufe_cude, cols)) b.push({ t: 'texto', s })
    }
    if (nc.qr_data && nc.estado === 'aceptado') b.push({ t: 'espacio' }, { t: 'qr', datos: nc.qr_data })
  }
  b.push(...pie(cols))
  return { columnas: cols, bloques: b }
}

// ------------------------------------------------------------------------------------------------ ingreso / retiro
export interface DatosMovimiento {
  movimiento: MovimientoCaja
  motivo: string
  empresa: string
  sede: string
  caja: string
  cajero: string
  autorizadoPor?: string | null
}

export function construirTirillaMovimiento(d: DatosMovimiento, op: OpcionesTirilla): Tirilla {
  const cols = columnasDe(op.ancho)
  const m = d.movimiento
  const retiro = m.tipo === 'retiro'
  const b: Bloque[] = []
  b.push(...lineasCentradas(d.empresa, cols, true), ...lineasCentradas(`Sede ${d.sede}`, cols))
  b.push({ t: 'sep' })
  b.push(centro(retiro ? 'RETIRO DE EFECTIVO' : 'INGRESO DE EFECTIVO', true))
  b.push(centro('Comprobante interno - sin valor fiscal'))
  b.push({ t: 'sep' })
  b.push({ t: 'fila', izq: 'Fecha', der: fecha(m.created_at) })
  b.push({ t: 'fila', izq: 'Caja', der: d.caja })
  b.push({ t: 'fila', izq: 'Cajero', der: d.cajero })
  b.push({ t: 'fila', izq: 'Motivo', der: d.motivo })
  if (m.descripcion) for (const s of envolver(`Detalle: ${m.descripcion}`, cols)) b.push({ t: 'texto', s })
  if (d.autorizadoPor) b.push({ t: 'fila', izq: 'Autorizó', der: d.autorizadoPor })
  b.push({ t: 'sep' })
  b.push({ t: 'fila', izq: retiro ? 'RETIRO' : 'INGRESO', der: formatoCOP(m.valor), negrita: true, grande: true })
  b.push({ t: 'fila', izq: 'Ref.', der: m.id.slice(-8).toUpperCase() })
  b.push(...pie(cols))
  return { columnas: cols, bloques: b }
}

// ------------------------------------------------------------------------------------------------ informe de cierre
export function construirTirillaCierre(inf: InformeCierre, op: OpcionesTirilla): Tirilla {
  const cols = columnasDe(op.ancho)
  const b: Bloque[] = []
  b.push(...lineasCentradas(inf.empresa.razon_social, cols, true), centro(`NIT ${inf.empresa.nit}`))
  b.push(...lineasCentradas(`Sede ${inf.sede.nombre}`, cols))
  b.push({ t: 'sep' })
  b.push(centro('INFORME DE CIERRE DE TURNO', true))
  b.push({ t: 'sep' })
  b.push({ t: 'fila', izq: 'Caja', der: inf.caja.nombre })
  b.push({ t: 'fila', izq: 'Abrió', der: inf.turno.cajero ?? '' })
  b.push({ t: 'fila', izq: 'Apertura', der: fecha(inf.turno.abierto_at) })
  b.push({ t: 'fila', izq: 'Cierre', der: fecha(inf.turno.cerrado_at) })
  if (inf.turno.cierre_forzado) b.push(centro('CIERRE FORZADO', true))
  b.push({ t: 'sep' })
  b.push({ t: 'fila', izq: `Ventas (${inf.resumen.num_ventas})`, der: formatoCOP(inf.resumen.total_ventas) })
  b.push({ t: 'fila', izq: `Devoluciones (${inf.resumen.num_devoluciones})`, der: formatoCOP(inf.resumen.total_devoluciones) })
  b.push({ t: 'sep' })
  b.push({ t: 'texto', s: 'EFECTIVO', negrita: true })
  b.push({ t: 'fila', izq: 'Base', der: formatoCOP(inf.efectivo.base_efectivo) })
  b.push({ t: 'fila', izq: '+ Ventas', der: formatoCOP(inf.efectivo.ventas_efectivo) })
  b.push({ t: 'fila', izq: '+ Ingresos', der: formatoCOP(inf.efectivo.ingresos) })
  b.push({ t: 'fila', izq: '- Retiros', der: formatoCOP(inf.efectivo.retiros) })
  b.push({ t: 'fila', izq: '- Reembolsos', der: formatoCOP(inf.efectivo.reembolsos_efectivo) })
  b.push({ t: 'sep' })
  b.push({ t: 'texto', s: 'ARQUEO POR MEDIO DE PAGO', negrita: true })
  for (const a of inf.arqueos) {
    b.push({ t: 'texto', s: medio(a.medio_pago_codigo, a.medio_pago), negrita: true })
    b.push({ t: 'fila', izq: '  Esperado', der: formatoCOP(a.esperado) })
    b.push({ t: 'fila', izq: '  Contado', der: formatoCOP(a.contado) })
    b.push({ t: 'fila', izq: '  Diferencia', der: formatoCOP(a.diferencia), negrita: aNumero(a.diferencia) !== 0 })
  }
  b.push({ t: 'sep' })
  b.push({ t: 'fila', izq: 'DIFERENCIA TOTAL', der: formatoCOP(inf.diferencia_total), negrita: true, grande: true })
  if (inf.revision_posterior) b.push(...lineasCentradas('La diferencia queda en REVISIÓN POSTERIOR.', cols, true))
  if (inf.movimientos.length) {
    b.push({ t: 'sep' }, { t: 'texto', s: 'MOVIMIENTOS DE EFECTIVO', negrita: true })
    for (const m of inf.movimientos)
      b.push({ t: 'fila', izq: `${m.tipo === 'retiro' ? '-' : '+'} ${m.motivo}`, der: formatoCOP(m.valor) })
  }
  b.push(...pie(cols))
  return { columnas: cols, bloques: b }
}
