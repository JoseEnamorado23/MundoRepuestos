import { aNumero, diaISO, formatoCOP, sumarDias } from './formatos'
import { describe, expect, it } from 'vitest'

describe('formatos compartidos', () => {
  it('formatoCOP redondea a pesos y usa separador de miles', () => {
    expect(formatoCOP('12500')).toMatch(/12\.500/)
    expect(formatoCOP('1234567.89')).toMatch(/1\.234\.568/)
    expect(formatoCOP(null)).toMatch(/0/)
  })
  it('aNumero tolera vacíos y basura', () => {
    expect(aNumero('')).toBe(0)
    expect(aNumero('abc')).toBe(0)
    expect(aNumero('12.5')).toBe(12.5)
  })
  it('sumarDias cruza meses y años sin depender de la zona', () => {
    expect(sumarDias('2026-01-31', 1)).toBe('2026-02-01')
    expect(sumarDias('2026-01-01', -1)).toBe('2025-12-31')
    expect(sumarDias('2028-02-28', 1)).toBe('2028-02-29')
  })
  it('diaISO da el día calendario de Bogotá (no el UTC)', () => {
    // 2026-03-10 02:00 UTC = 2026-03-09 21:00 en Bogotá
    expect(diaISO(new Date('2026-03-10T02:00:00Z'))).toBe('2026-03-09')
  })
})
