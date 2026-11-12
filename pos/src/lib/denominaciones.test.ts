import { describe, expect, it } from 'vitest'
import { DENOMINACIONES, fijarPiezas, subtotalDenominacion, totalConteo, totalPiezas } from './denominaciones'

describe('contador de denominaciones', () => {
  it('las denominaciones son las colombianas, de mayor a menor', () => {
    expect(DENOMINACIONES.map((d) => d.valor)).toEqual([100000, 50000, 20000, 10000, 5000, 2000, 1000, 500, 200, 100, 50])
    expect(DENOMINACIONES.filter((d) => d.tipo === 'billete').map((d) => d.valor)).toEqual([
      100000, 50000, 20000, 10000, 5000, 2000,
    ])
  })

  it('suma valor × piezas de cada denominación', () => {
    const c = { 100000: 2, 50000: 1, 20000: 3, 1000: 7, 500: 4, 50: 10 }
    // 200 000 + 50 000 + 60 000 + 7 000 + 2 000 + 500
    expect(totalConteo(c)).toBe(319500)
    expect(totalPiezas(c)).toBe(27)
  })

  it('un conteo vacío vale 0', () => {
    expect(totalConteo({})).toBe(0)
    expect(totalPiezas({})).toBe(0)
  })

  it('ignora cantidades inválidas (negativas, decimales, texto, NaN) y denominaciones desconocidas', () => {
    expect(totalConteo({ 10000: -3, 5000: 2.9, 2000: Number.NaN, 777: 5 } as Record<number, number>)).toBe(10000)
    expect(totalConteo({ 20000: '3' as unknown as number })).toBe(60000)
  })

  it('el subtotal de una denominación', () => {
    expect(subtotalDenominacion({ 50000: 4 }, 50000)).toBe(200000)
    expect(subtotalDenominacion({}, 50000)).toBe(0)
  })

  it('fijarPiezas devuelve un conteo nuevo y nunca deja negativos', () => {
    const base = { 1000: 2 }
    const c = fijarPiezas(base, 1000, 5)
    expect(c).toEqual({ 1000: 5 })
    expect(base).toEqual({ 1000: 2 }) // no muta
    expect(fijarPiezas(c, 1000, -4)[1000]).toBe(0)
  })
})
