import { create } from 'zustand'
import type { VentaIn } from '@/api/pos'
import { nuevoId } from '@/lib/id'
import { guardarIntento, leerIntento } from '@/lib/persistencia'

/**
 * Identidad de la venta en curso. El `id` (UUIDv7) se genera UNA vez por contenido de venta y se conserva en todos los
 * reintentos: así un error de red nunca produce una segunda venta. `pendiente` guarda el cuerpo exacto de un envío
 * cuyo resultado se desconoce (red caída); mientras exista, el carrito no se puede alterar sin resolverlo.
 */
interface Estado {
  id: string | null
  huella: string | null
  pendiente: VentaIn | null
  /** Devuelve el id vigente para esta huella; si el contenido cambió, uno nuevo. */
  idPara: (huella: string) => string
  /** Fija el id (venta en espera retomada: el id es el de la espera). */
  fijarId: (id: string, huella: string) => void
  marcarPendiente: (cuerpo: VentaIn | null) => void
  reiniciar: () => void
}

// Una venta de resultado desconocido (red caída) sobrevive a un cierre de la app: se reintenta con el MISMO id.
const inicial = leerIntento()

export const useIntentoVenta = create<Estado>((set, get) => ({
  id: inicial.id,
  huella: inicial.huella,
  pendiente: inicial.pendiente,
  idPara(huella) {
    const s = get()
    // con un envío de resultado desconocido, el id NO cambia aunque se haya tocado el carrito
    if (s.id && (s.pendiente || s.huella === huella)) return s.id
    const id = nuevoId()
    set({ id, huella, pendiente: null })
    return id
  },
  fijarId: (id, huella) => set({ id, huella }),
  marcarPendiente: (pendiente) => set({ pendiente }),
  reiniciar: () => set({ id: null, huella: null, pendiente: null }),
}))

useIntentoVenta.subscribe((s) => guardarIntento({ id: s.id, huella: s.huella, pendiente: s.pendiente }))
