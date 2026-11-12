import { create } from 'zustand'

/**
 * Autorización de administrador para entrar a la configuración del equipo (URL, impresora, re-registro del
 * dispositivo, kiosko, salir de la app). Solo vive en memoria y caduca: cerrar la app o esperar la ventana la revoca.
 */
export const VENTANA_ADMIN_MS = 5 * 60_000

interface Estado {
  /** Instante (ms) hasta el que vale la autorización; 0 = sin autorización. */
  hasta: number
  conceder: (ahora?: number) => void
  revocar: () => void
}

export const useAccesoAdmin = create<Estado>((set) => ({
  hasta: 0,
  conceder: (ahora = Date.now()) => set({ hasta: ahora + VENTANA_ADMIN_MS }),
  revocar: () => set({ hasta: 0 }),
}))

export const adminVigente = (hasta: number, ahora = Date.now()): boolean => hasta > ahora
