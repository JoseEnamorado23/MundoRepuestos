import { aNumero, diaISO, formatoCOP, formatoFechaHora, formatoHora, sumarDias } from './formatos'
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

describe('hora y fecha-hora (America/Bogota, 12 horas)', () => {
  const t = (iso: string) => new Date(iso)
  it('la tarde sale «2:09 p. m.» con los puntos y sin cero a la izquierda', () => {
    expect(formatoHora(t('2026-11-12T19:09:00Z'))).toBe('2:09 p. m.')
    expect(formatoFechaHora(t('2026-11-12T19:09:00Z'))).toBe('12 nov, 2:09 p. m.')
  })
  it('mañana, mediodía y medianoche', () => {
    expect(formatoHora(t('2026-11-12T14:05:00Z'))).toBe('9:05 a. m.')
    expect(formatoHora(t('2026-11-12T17:00:00Z'))).toBe('12:00 p. m.')
    expect(formatoHora(t('2026-11-12T05:30:00Z'))).toBe('12:30 a. m.')
  })
  it('usa la hora de Bogotá aunque el navegador esté en otra zona (UTC-5, sin horario de verano)', () => {
    // 02:30 UTC del 13 es todavía el 12 a las 9:30 p. m. en Bogotá
    expect(formatoFechaHora(t('2026-11-13T02:30:00Z'))).toBe('12 nov, 9:30 p. m.')
    expect(formatoFechaHora('2026-01-01T04:59:00Z')).toBe('31 dic, 11:59 p. m.')
  })
  it('sin «de», sin espacios duros y sin la jornada pegada', () => {
    const s = formatoFechaHora(t('2026-03-05T20:15:00Z'))
    expect(s).toBe('5 mar, 3:15 p. m.')
    expect(s).not.toMatch(/ | |\bde\b|pm|p m/)
  })
  it('valores vacíos o inválidos', () => {
    for (const v of [null, undefined, '', 'no es fecha']) {
      expect(formatoHora(v)).toBe('—')
      expect(formatoFechaHora(v)).toBe('—')
    }
  })
})
