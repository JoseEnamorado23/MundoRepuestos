import { describe, expect, it } from 'vitest'
import {
  acotarCantidad,
  cantidadDevolvible,
  estimarReembolso,
  itemsDeDevolucion,
  parsearCantidad,
  validarSeleccion,
  type LineaDevolvible,
} from './devolucion'

const lineas: (LineaDevolvible & { total_linea: string })[] = [
  { id: 'a', cantidad: '3.000', cantidad_devuelta: '1.000', total_linea: '30000.00' },
  { id: 'b', cantidad: '2.500', cantidad_devuelta: null, total_linea: '25000.00' },
  { id: 'c', cantidad: '1.000', cantidad_devuelta: '1.000', total_linea: '9000.00' },
]

describe('cantidad devolvible', () => {
  it('es lo vendido menos lo ya devuelto', () => {
    expect(cantidadDevolvible('3.000', '1.000')).toBe(2)
    expect(cantidadDevolvible('2.500', null)).toBe(2.5)
    expect(cantidadDevolvible(2, undefined)).toBe(2)
  })
  it('una línea ya devuelta por completo no tiene nada devolvible, y nunca es negativa', () => {
    expect(cantidadDevolvible('1.000', '1.000')).toBe(0)
    expect(cantidadDevolvible('1.000', '1.500')).toBe(0)
  })
  it('no arrastra errores de coma flotante con 3 decimales', () => {
    expect(cantidadDevolvible('0.3', '0.1')).toBe(0.2)
    expect(cantidadDevolvible('1.1', '0.7')).toBe(0.4)
  })
})

describe('parsear y acotar la cantidad que escribe el cajero', () => {
  it('acepta coma o punto decimal y descarta lo que no sea número', () => {
    expect(parsearCantidad('1,5')).toBe(1.5)
    expect(parsearCantidad('2.25')).toBe(2.25)
    expect(parsearCantidad('abc')).toBe(0)
    expect(parsearCantidad('-3')).toBe(3) // el signo se descarta: nunca negativa
    expect(parsearCantidad('1,23456')).toBe(1.235) // máximo 3 decimales
  })
  it('se acota a [0, devolvible]', () => {
    expect(acotarCantidad(5, 2)).toBe(2)
    expect(acotarCantidad(-1, 2)).toBe(0)
    expect(acotarCantidad(1.5, 2)).toBe(1.5)
  })
})

describe('validar la selección', () => {
  it('exige al menos un ítem con cantidad', () => {
    expect(validarSeleccion(lineas, {})).toHaveLength(1)
    expect(validarSeleccion(lineas, { a: { cantidad: 0, destino: 'vendible' } })[0]).toMatch(/al menos un ítem/)
  })
  it('rechaza lo que supera lo devolvible', () => {
    const e = validarSeleccion(lineas, { a: { cantidad: 2.5, destino: 'vendible' } })
    expect(e).toHaveLength(1)
    expect(e[0]).toMatch(/supera lo devolvible \(2\)/)
  })
  it('rechaza devolver una línea que ya se devolvió completa', () => {
    expect(validarSeleccion(lineas, { c: { cantidad: 1, destino: 'vendible' } })).toHaveLength(1)
  })
  it('acepta una selección válida', () => {
    expect(
      validarSeleccion(lineas, { a: { cantidad: 2, destino: 'averias' }, b: { cantidad: 0.5, destino: 'vendible' } }),
    ).toEqual([])
  })
})

describe('cuerpo de la devolución y reembolso estimado', () => {
  const sel = { a: { cantidad: 2, destino: 'averias' as const }, b: { cantidad: 0.5, destino: 'vendible' as const } }
  it('arma solo los ítems con cantidad, con cantidades como texto y su destino', () => {
    expect(itemsDeDevolucion(lineas, sel)).toEqual([
      { venta_item_id: 'a', cantidad: '2', destino: 'averias' },
      { venta_item_id: 'b', cantidad: '0.5', destino: 'vendible' },
    ])
  })
  it('estima el reembolso proporcional al total de cada línea', () => {
    // a: 30000 × 2/3 = 20000 ; b: 25000 × 0.5/2.5 = 5000
    expect(estimarReembolso(lineas, sel)).toBe(25000)
    expect(estimarReembolso(lineas, {})).toBe(0)
  })
})
