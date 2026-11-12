import { create } from 'zustand'
import type { Sesion, Turno } from '@/api/pos'

// La sesión POS (JWT) vive SOLO en memoria: cerrar la app, bloquear o expirar la descarta.
interface Estado {
  sesion: Sesion | null
  turno: Turno | null
  /** true entre el login y la respuesta de «turno actual» (evita mostrar «Abrir turno» por error). */
  turnoCargando: boolean
  /** Mensaje para mostrar en la pantalla de PIN (p. ej. «La sesión expiró»). */
  aviso: string | null
  iniciar: (s: Sesion) => void
  fijarTurno: (t: Turno | null) => void
  cerrar: (aviso?: string) => void
  tiene: (permiso: string) => boolean
}

export const useSesion = create<Estado>((set, get) => ({
  sesion: null,
  turno: null,
  turnoCargando: false,
  aviso: null,
  iniciar: (sesion) => set({ sesion, aviso: null, turnoCargando: !!sesion.permisos?.includes('cajas.turno.abrir') }),
  fijarTurno: (turno) => set({ turno, turnoCargando: false }),
  cerrar: (aviso) => set({ sesion: null, turno: null, turnoCargando: false, aviso: aviso ?? null }),
  tiene: (permiso) => !!get().sesion?.permisos?.includes(permiso),
}))
