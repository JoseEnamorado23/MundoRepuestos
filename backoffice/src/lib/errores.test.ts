import { ApiError, ErrorRed } from '@mundo/api-client'
import { describe, expect, it } from 'vitest'
import { codigoError, mensajeHumano } from './errores'

describe('mensajeHumano', () => {
  it('usa el detail del servidor cuando es texto', () => {
    expect(mensajeHumano(new ApiError(409, { detail: 'La venta ya fue devuelta.', code: 'conflicto' }))).toBe('La venta ya fue devuelta.')
  })
  it('un 422 de validación muestra el primer mensaje con su campo', () => {
    const e = new ApiError(422, { detail: [{ msg: 'Field required', loc: ['body', 'motivo'] }] as never })
    expect(mensajeHumano(e)).toBe('Field required (motivo)')
  })
  it('sin detail cae al texto por estado, nunca JSON crudo', () => {
    expect(mensajeHumano(new ApiError(403, {}))).toBe('No tiene permiso para esta acción.')
    expect(mensajeHumano(new ApiError(500, { detail: '{"x":1}' }))).not.toContain('{')
  })
  it('falla de red', () => {
    expect(mensajeHumano(new ErrorRed(new Error('x')))).toMatch(/conexión/)
  })
  it('error desconocido', () => {
    expect(mensajeHumano('boom')).toBe('Ocurrió un error inesperado.')
  })
  it('codigoError devuelve el code del problema', () => {
    expect(codigoError(new ApiError(403, { code: 'permiso_denegado' }))).toBe('permiso_denegado')
    expect(codigoError(new Error('x'))).toBeUndefined()
  })
})
