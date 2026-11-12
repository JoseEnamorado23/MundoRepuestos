import { describe, expect, it } from 'vitest'
import { adminVigente, VENTANA_ADMIN_MS } from './accesoAdmin'
import { estaConfigurado, PREFERENCIAS_POR_DEFECTO } from './config'

describe('preferencias por defecto', () => {
  it('el umbral del escáner es de 30 ms en producción (el E2E lo sube solo por configuración)', () => {
    expect(PREFERENCIAS_POR_DEFECTO.umbralEscanerMs).toBe(30)
  })
  it('kiosko y autoinicio vienen apagados', () => {
    expect(PREFERENCIAS_POR_DEFECTO.kiosko).toBe(false)
    expect(PREFERENCIAS_POR_DEFECTO.autoinicio).toBe(false)
  })
})

describe('equipo configurado', () => {
  it('necesita URL y token del dispositivo', () => {
    expect(estaConfigurado({ servidorUrl: '', tokenDispositivo: null })).toBe(false)
    expect(estaConfigurado({ servidorUrl: 'http://x', tokenDispositivo: null })).toBe(false)
    expect(estaConfigurado({ servidorUrl: 'http://x', tokenDispositivo: 't' })).toBe(true)
  })
})

describe('autorización de administrador', () => {
  it('vale solo dentro de su ventana', () => {
    const t0 = 1_000_000
    const hasta = t0 + VENTANA_ADMIN_MS
    expect(adminVigente(0, t0)).toBe(false)
    expect(adminVigente(hasta, t0 + 1000)).toBe(true)
    expect(adminVigente(hasta, hasta)).toBe(false)
  })
})
