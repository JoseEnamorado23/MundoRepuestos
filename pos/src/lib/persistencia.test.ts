import { describe, expect, it } from 'vitest'
import type { VentaIn } from '@/api/pos'
import {
  CLAVE_CARRITO,
  CLAVE_INTENTO,
  guardarCarrito,
  guardarIntento,
  leerCarrito,
  leerIntento,
  type Almacen,
  type CarritoGuardado,
} from './persistencia'

function almacenEnMemoria(inicial: Record<string, string> = {}): Almacen & { datos: Record<string, string> } {
  const datos = { ...inicial }
  return {
    datos,
    getItem: (k) => datos[k] ?? null,
    setItem: (k, v) => void (datos[k] = v),
    removeItem: (k) => void delete datos[k],
  }
}

const linea = (id: string, cantidad = 1) => ({
  producto: { id, sku: 'SKU-' + id, nombre: 'Pastillas ' + id, marca: 'Bosch', precio: 50000, stock: 9, ubicacion: 'A-03' },
  cantidad,
  precio: 50000,
  descuentoPct: 5,
  precioManual: null,
})
const carrito = (extra: Partial<CarritoGuardado> = {}): Omit<CarritoGuardado, 'v'> => ({
  lineas: [linea('p1', 2), linea('p2')],
  descuentoGlobalPct: 3,
  cliente: { id: 'c1', nombre_completo: 'Taller El Pistón' },
  vehiculo: { versionId: 'v1', etiqueta: 'Chevrolet Spark 2018' },
  esperaId: null,
  ...extra,
})

describe('persistencia del carrito sin conexión', () => {
  it('guarda y recupera el carrito completo tal cual (líneas, descuento, cliente, vehículo)', () => {
    const a = almacenEnMemoria()
    guardarCarrito(carrito(), a)
    const leido = leerCarrito(a)
    expect(leido.lineas).toHaveLength(2)
    expect(leido.lineas[0]).toMatchObject({ cantidad: 2, descuentoPct: 5, producto: { id: 'p1', precio: 50000 } })
    expect(leido.descuentoGlobalPct).toBe(3)
    expect(leido.cliente).toMatchObject({ nombre_completo: 'Taller El Pistón' })
    expect(leido.vehiculo).toEqual({ versionId: 'v1', etiqueta: 'Chevrolet Spark 2018' })
  })

  it('conserva el id de la venta en espera retomada', () => {
    const a = almacenEnMemoria()
    guardarCarrito(carrito({ esperaId: '01932c3e-0000-7000-8000-000000000009' }), a)
    expect(leerCarrito(a).esperaId).toBe('01932c3e-0000-7000-8000-000000000009')
  })

  it('un carrito vacío borra lo guardado', () => {
    const a = almacenEnMemoria()
    guardarCarrito(carrito(), a)
    expect(a.datos[CLAVE_CARRITO]).toBeDefined()
    guardarCarrito({ lineas: [], descuentoGlobalPct: 0, cliente: null, vehiculo: null, esperaId: null }, a)
    expect(a.datos[CLAVE_CARRITO]).toBeUndefined()
    expect(leerCarrito(a).lineas).toEqual([])
  })

  it('sin nada guardado, o con datos corruptos o de otra versión, devuelve un carrito vacío sin lanzar', () => {
    expect(leerCarrito(almacenEnMemoria()).lineas).toEqual([])
    expect(leerCarrito(almacenEnMemoria({ [CLAVE_CARRITO]: '{no es json' })).lineas).toEqual([])
    expect(leerCarrito(almacenEnMemoria({ [CLAVE_CARRITO]: JSON.stringify({ v: 9, lineas: [linea('x')] }) })).lineas).toEqual([])
    expect(leerCarrito(almacenEnMemoria({ [CLAVE_CARRITO]: JSON.stringify({ v: 1, lineas: 'x' }) })).lineas).toEqual([])
  })

  it('descarta las líneas dañadas pero conserva las buenas', () => {
    const malas = [{ producto: { id: 'z' } }, { ...linea('q'), cantidad: -1 }, { ...linea('r'), precio: 'caro' }, null]
    const a = almacenEnMemoria({
      [CLAVE_CARRITO]: JSON.stringify({ v: 1, lineas: [linea('ok'), ...malas], descuentoGlobalPct: 0, cliente: null, vehiculo: null }),
    })
    expect(leerCarrito(a).lineas.map((l) => l.producto.id)).toEqual(['ok'])
  })

  it('si el almacenamiento falla (lleno, bloqueado) no rompe la app', () => {
    const roto: Almacen = {
      getItem: () => {
        throw new Error('bloqueado')
      },
      setItem: () => {
        throw new Error('lleno')
      },
      removeItem: () => {
        throw new Error('bloqueado')
      },
    }
    expect(() => guardarCarrito(carrito(), roto)).not.toThrow()
    expect(leerCarrito(roto).lineas).toEqual([])
    expect(() => guardarIntento({ id: 'x', huella: 'h', pendiente: null }, roto)).not.toThrow()
    expect(leerIntento(roto).id).toBeNull()
  })
})

describe('persistencia de la venta pendiente de confirmar (corte de conexión)', () => {
  const cuerpo = { id: '01932c3e-0000-7000-8000-0000000000aa', lineas: [], pagos: [] } as unknown as VentaIn

  it('guarda el id y el cuerpo EXACTO: tras reiniciar se reintenta con el mismo id', () => {
    const a = almacenEnMemoria()
    guardarIntento({ id: cuerpo.id, huella: 'h1', pendiente: cuerpo }, a)
    const leido = leerIntento(a)
    expect(leido.id).toBe(cuerpo.id)
    expect(leido.pendiente).toEqual(cuerpo)
    expect(leido.huella).toBe('h1')
  })

  it('sin id ni pendiente se borra la entrada', () => {
    const a = almacenEnMemoria()
    guardarIntento({ id: cuerpo.id, huella: 'h1', pendiente: null }, a)
    expect(a.datos[CLAVE_INTENTO]).toBeDefined()
    guardarIntento({ id: null, huella: null, pendiente: null }, a)
    expect(a.datos[CLAVE_INTENTO]).toBeUndefined()
  })

  it('datos corruptos devuelven un intento vacío', () => {
    expect(leerIntento(almacenEnMemoria({ [CLAVE_INTENTO]: '###' }))).toEqual({ id: null, huella: null, pendiente: null })
    expect(leerIntento(almacenEnMemoria({ [CLAVE_INTENTO]: JSON.stringify({ id: 5, pendiente: { sinId: true } }) }))).toEqual({
      id: null,
      huella: null,
      pendiente: null,
    })
  })
})
