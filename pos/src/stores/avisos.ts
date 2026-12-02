import { MAX_AVISOS, type AvisoPila } from '@mundo/ui'
import { create } from 'zustand'

/**
 * Avisos breves (nueva venta en espera, venta retomada, errores de captura...). La pila (`PilaAvisos`, en packages/ui)
 * los cierra sola según su tipo; aquí solo se guardan, sin duplicados y como máximo `MAX_AVISOS`.
 */
export type AvisoToast = AvisoPila

interface Estado {
  items: AvisoToast[]
  avisar: (texto: string, tipo?: AvisoToast['tipo']) => void
  quitar: (id: number) => void
}

let contador = 0

export const useAvisos = create<Estado>((set, get) => ({
  items: [],
  avisar(texto, tipo = 'info') {
    // El mismo aviso repetido (p. ej. «Código no encontrado» al escanear varias veces) reemplaza al anterior.
    const resto = get().items.filter((a) => !(a.texto === texto && a.tipo === tipo))
    set({ items: [...resto, { id: ++contador, texto, tipo }].slice(-MAX_AVISOS) })
  },
  quitar: (id) => set({ items: get().items.filter((a) => a.id !== id) }),
}))
