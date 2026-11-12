import { create } from 'zustand'

/** Avisos breves en una esquina (nueva venta en espera, venta retomada...). Se descartan solos. */
export interface AvisoToast {
  id: number
  texto: string
  tipo: 'info' | 'ok' | 'aviso'
}

interface Estado {
  items: AvisoToast[]
  avisar: (texto: string, tipo?: AvisoToast['tipo'], duracionMs?: number) => void
  quitar: (id: number) => void
}

let contador = 0

export const useAvisos = create<Estado>((set, get) => ({
  items: [],
  avisar(texto, tipo = 'info', duracionMs = 8000) {
    const id = ++contador
    set({ items: [...get().items, { id, texto, tipo }].slice(-4) })
    window.setTimeout(() => get().quitar(id), duracionMs)
  },
  quitar: (id) => set({ items: get().items.filter((a) => a.id !== id) }),
}))
