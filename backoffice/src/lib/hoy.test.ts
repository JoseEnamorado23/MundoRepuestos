import { describe, expect, it } from 'vitest'
import { etiquetaComparacion, textoAlerta } from './hoy'

describe('Hoy: etiqueta de la comparación', () => {
  it('día en curso: mismo día de la semana pasada a esta hora', () => {
    expect(etiquetaComparacion('2026-11-12', true)).toBe('vs. jueves pasado a esta hora')
    expect(etiquetaComparacion('2026-11-10', true)).toBe('vs. martes pasado a esta hora')
  })
  it('día cerrado: completo contra completo', () => {
    expect(etiquetaComparacion('2026-11-10', false)).toBe('vs. martes pasado (día completo)')
  })
})

describe('Hoy: plural de las alertas', () => {
  const t = { uno: 'solicitud de autorización por aprobar', texto: 'solicitudes de autorización por aprobar' }
  it('1 va en singular y 2 o más en plural', () => {
    expect(textoAlerta(1, t)).toBe('solicitud de autorización por aprobar')
    expect(textoAlerta(2, t)).toBe('solicitudes de autorización por aprobar')
    expect(textoAlerta(133, t)).toBe('solicitudes de autorización por aprobar')
  })
})
