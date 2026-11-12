import { describe, expect, it } from 'vitest'
import type { Tercero, Venta } from '@/api/pos'
import type { LineaCarrito } from '@/stores/carrito'
import { CONSUMIDOR_FINAL_ID, carritoDeEspera, cuerpoEspera, esperasNuevas, textoVencimiento } from './espera'

const linea = (id: string, extra: Partial<LineaCarrito> = {}): LineaCarrito => ({
  producto: { id, sku: 'S-' + id, nombre: 'Prod ' + id, marca: null, precio: 10000, stock: 5 },
  cantidad: 2,
  precio: 10000,
  descuentoPct: 0,
  precioManual: null,
  ...extra,
})
const cliente: Tercero = {
  id: 'c1',
  tipo_documento_codigo: '31',
  numero_documento: '901234567',
  dv: 1,
  nombre_completo: 'Taller El Pistón',
  email_facturacion: null,
  telefono: null,
  es_consumidor_final: false,
}

describe('cuerpoEspera', () => {
  it('arma las líneas con cantidades y descuentos como texto, y el precio manual solo si lo hay', () => {
    const c = cuerpoEspera(
      { lineas: [linea('a', { descuentoPct: 5 }), linea('b', { precioManual: 9000, precio: 9000 })], descuentoGlobalPct: 3, cliente },
      { notas: '  Don Pedro  ' },
    )
    expect(c.notas).toBe('Don Pedro')
    expect(c.tercero_id).toBe('c1')
    expect(c.descuento_global_pct).toBe('3')
    expect(c.lineas[0]).toEqual({ producto_id: 'a', cantidad: '2', descuento_pct: '5' })
    expect(c.lineas[1]).toMatchObject({ producto_id: 'b', precio_manual: '9000' })
  })
  it('consumidor final = sin tercero; una espera retomada conserva su id', () => {
    const c = cuerpoEspera({ lineas: [linea('a')], descuentoGlobalPct: 0, cliente: null }, { id: 'e1' })
    expect(c.tercero_id).toBeNull()
    expect(c.id).toBe('e1')
    expect(c.notas).toBeNull()
  })
})

describe('carritoDeEspera', () => {
  const venta = {
    id: 'e1',
    tercero_id: 'c1',
    lineas: [
      { producto_id: 'a', sku: 'S-a', descripcion: 'Pastillas', cantidad: '2.000', precio_lista: '10000.0000', precio_unitario: '10000.0000', descuento_pct: '7.5000' },
      { producto_id: 'b', sku: 'S-b', descripcion: 'Filtro', cantidad: '1.000', precio_lista: '8000.0000', precio_unitario: '7000.0000', descuento_pct: '0.0000' },
    ],
  } as unknown as Venta

  it('recupera líneas, descuento efectivo (el global ya está incluido) y el id de la espera', () => {
    const c = carritoDeEspera(venta, { cliente: 'Taller El Pistón' })
    expect(c.esperaId).toBe('e1')
    expect(c.descuentoGlobalPct).toBe(0)
    expect(c.lineas[0]).toMatchObject({ cantidad: 2, precio: 10000, descuentoPct: 7.5, precioManual: null })
    expect(c.lineas[0].producto).toMatchObject({ id: 'a', nombre: 'Pastillas', precio: 10000 })
    expect(c.cliente).toMatchObject({ id: 'c1', nombre_completo: 'Taller El Pistón', es_consumidor_final: false })
  })
  it('un precio distinto del de lista queda como precio manual', () => {
    const c = carritoDeEspera(venta)
    expect(c.lineas[1]).toMatchObject({ precio: 7000, precioManual: 7000 })
    expect(c.lineas[1].producto.precio).toBe(8000)
  })
  it('el consumidor final no es un cliente del carrito', () => {
    expect(carritoDeEspera({ ...venta, tercero_id: CONSUMIDOR_FINAL_ID } as Venta).cliente).toBeNull()
  })
})

describe('avisos de la caja', () => {
  it('detecta las esperas nuevas que armó OTRO vendedor', () => {
    const lista = [
      { id: 'e1', vendedor_id: 'v1' },
      { id: 'e2', vendedor_id: 'yo' },
      { id: 'e3', vendedor_id: 'v2' },
    ]
    expect(esperasNuevas(lista, new Set(['e1']), 'yo')).toEqual(['e3'])
    expect(esperasNuevas(lista, new Set(), 'yo')).toEqual(['e1', 'e3'])
    expect(esperasNuevas([], new Set(), 'yo')).toEqual([])
  })
})

describe('textoVencimiento', () => {
  const t0 = new Date('2026-11-08T10:00:00Z').getTime()
  it('minutos, horas y vencida', () => {
    expect(textoVencimiento('2026-11-08T10:25:00Z', t0)).toBe('25 min')
    expect(textoVencimiento('2026-11-08T13:20:00Z', t0)).toBe('3 h 20 min')
    expect(textoVencimiento('2026-11-08T09:59:00Z', t0)).toBe('Vencida')
  })
})
