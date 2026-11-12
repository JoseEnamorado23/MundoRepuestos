import { describe, expect, it } from 'vitest'
import { menuPermitido, puede, rutaInicial } from './menu'

describe('menú por permisos', () => {
  it('sin permisos no muestra nada y manda a /sin-acceso', () => {
    expect(menuPermitido([])).toEqual([])
    expect(menuPermitido(undefined)).toEqual([])
    expect(rutaInicial([])).toBe('/sin-acceso')
  })

  it('basta uno de los permisos de la sección', () => {
    expect(puede(['inventario.aprobar'], ['autorizaciones.aprobar', 'inventario.aprobar'])).toBe(true)
    expect(puede(['catalogo.ver'], ['autorizaciones.aprobar'])).toBe(false)
  })

  it('un aprobador sin ventas.ver solo ve Aprobaciones', () => {
    const claves = menuPermitido(['autorizaciones.aprobar']).map((m) => m.clave)
    expect(claves).toEqual(['aprobaciones'])
    expect(rutaInicial(['autorizaciones.aprobar'])).toBe('/aprobaciones')
  })

  it('el propietario con todo ve las 8 secciones y arranca en Hoy', () => {
    const todos = ['ventas.ver', 'autorizaciones.aprobar', 'catalogo.ver', 'inventario.ver', 'fiscal.ver', 'reportes.ver', 'admin.usuarios']
    expect(menuPermitido(todos)).toHaveLength(8)
    expect(rutaInicial(todos)).toBe('/')
  })

  it('Administración se muestra con cualquiera de sus tres permisos', () => {
    for (const p of ['admin.usuarios', 'admin.configuracion', 'cajas.dispositivos.gestionar'])
      expect(menuPermitido([p]).map((m) => m.clave)).toContain('admin')
  })
})
