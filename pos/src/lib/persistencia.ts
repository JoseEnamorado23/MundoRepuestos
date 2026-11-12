// Persistencia local del trabajo en curso: el carrito y la venta pendiente de confirmar sobreviven a un cierre de la
// app o a un corte de conexión. Todo el acceso al almacenamiento es inyectable para poder probarlo.
import type { VentaIn } from '@/api/pos'

export const CLAVE_CARRITO = 'mr.carrito'
export const CLAVE_INTENTO = 'mr.intento_venta'

export interface Almacen {
  getItem(k: string): string | null
  setItem(k: string, v: string): void
  removeItem(k: string): void
}

/** Almacén por defecto: localStorage, o uno inerte si no está disponible (modo privado, bloqueado). */
export function almacenLocal(): Almacen {
  try {
    return localStorage
  } catch {
    return { getItem: () => null, setItem: () => {}, removeItem: () => {} }
  }
}

export interface LineaGuardada {
  producto: {
    id: string
    sku: string
    nombre: string
    marca: string | null
    precio: number
    stock: number
    ubicacion?: string | null
  }
  cantidad: number
  precio: number
  descuentoPct: number
  precioManual: number | null
}

export interface CarritoGuardado {
  v: 1
  lineas: LineaGuardada[]
  descuentoGlobalPct: number
  cliente: unknown | null
  vehiculo: { versionId: string; etiqueta: string } | null
  /** Id de la venta en espera que se retomó (al cobrar o suspender de nuevo se conserva ese id). */
  esperaId: string | null
}

export const carritoVacio = (): CarritoGuardado => ({
  v: 1,
  lineas: [],
  descuentoGlobalPct: 0,
  cliente: null,
  vehiculo: null,
  esperaId: null,
})

const esNumero = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x)

function lineaValida(l: unknown): l is LineaGuardada {
  if (!l || typeof l !== 'object') return false
  const x = l as Partial<LineaGuardada>
  const p = x.producto
  return (
    !!p &&
    typeof p.id === 'string' &&
    typeof p.nombre === 'string' &&
    esNumero(p.precio) &&
    esNumero(x.cantidad) &&
    x.cantidad > 0 &&
    esNumero(x.precio) &&
    esNumero(x.descuentoPct)
  )
}

/** Lee el carrito guardado; ante datos ausentes o corruptos devuelve un carrito vacío (nunca lanza). */
export function leerCarrito(almacen: Almacen = almacenLocal()): CarritoGuardado {
  try {
    const crudo = almacen.getItem(CLAVE_CARRITO)
    if (!crudo) return carritoVacio()
    const d = JSON.parse(crudo) as Partial<CarritoGuardado>
    if (d.v !== 1 || !Array.isArray(d.lineas)) return carritoVacio()
    return {
      v: 1,
      lineas: d.lineas.filter(lineaValida),
      descuentoGlobalPct: esNumero(d.descuentoGlobalPct) ? d.descuentoGlobalPct : 0,
      cliente: d.cliente ?? null,
      vehiculo: d.vehiculo && typeof d.vehiculo.versionId === 'string' ? d.vehiculo : null,
      esperaId: typeof d.esperaId === 'string' ? d.esperaId : null,
    }
  } catch {
    return carritoVacio()
  }
}

/** Guarda el carrito; un carrito vacío borra la entrada. */
export function guardarCarrito(c: Omit<CarritoGuardado, 'v'>, almacen: Almacen = almacenLocal()): void {
  try {
    if (c.lineas.length === 0 && !c.cliente && !c.vehiculo && !c.esperaId) almacen.removeItem(CLAVE_CARRITO)
    else almacen.setItem(CLAVE_CARRITO, JSON.stringify({ v: 1, ...c }))
  } catch {
    /* almacenamiento lleno: la app sigue con lo que tiene en memoria */
  }
}

export interface IntentoGuardado {
  id: string | null
  huella: string | null
  pendiente: VentaIn | null
}

export const intentoVacio = (): IntentoGuardado => ({ id: null, huella: null, pendiente: null })

export function leerIntento(almacen: Almacen = almacenLocal()): IntentoGuardado {
  try {
    const crudo = almacen.getItem(CLAVE_INTENTO)
    if (!crudo) return intentoVacio()
    const d = JSON.parse(crudo) as Partial<IntentoGuardado>
    return {
      id: typeof d.id === 'string' ? d.id : null,
      huella: typeof d.huella === 'string' ? d.huella : null,
      pendiente: d.pendiente && typeof d.pendiente.id === 'string' ? d.pendiente : null,
    }
  } catch {
    return intentoVacio()
  }
}

export function guardarIntento(i: IntentoGuardado, almacen: Almacen = almacenLocal()): void {
  try {
    if (!i.id && !i.pendiente) almacen.removeItem(CLAVE_INTENTO)
    else almacen.setItem(CLAVE_INTENTO, JSON.stringify(i))
  } catch {
    /* ver guardarCarrito */
  }
}
