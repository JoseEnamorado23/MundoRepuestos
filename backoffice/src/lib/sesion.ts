// Sesión del backoffice: login con usuario y contraseña, renovación automática con el refresh token (el servidor lo
// ROTA en cada uso: el anterior deja de servir) y cierre de sesión. El access token vive solo en memoria; el refresh
// token en localStorage para sobrevivir a recargas (si el almacenamiento falla, la sesión dura mientras la pestaña).
import { ApiError, crearCliente, datos, type S } from '@mundo/api-client'
import { create } from 'zustand'

const CLAVE = 'mr.admin.refresh'

const leer = (): string | null => {
  try {
    return localStorage.getItem(CLAVE)
  } catch {
    return null
  }
}
const guardar = (t: string | null) => {
  try {
    if (t) localStorage.setItem(CLAVE, t)
    else localStorage.removeItem(CLAVE)
  } catch {
    /* sin almacenamiento: la sesión no sobrevive a la recarga */
  }
}

/** Cliente SIN autenticación, solo para login/refresh/logout (evita el ciclo con el cliente normal). */
const anon = crearCliente({ baseUrl: () => location.origin, token: () => null })

export type Me = S['MeOut']

interface Estado {
  estado: 'iniciando' | 'anonimo' | 'autenticado'
  access: string | null
  refresh: string | null
  me: Me | null
  iniciar: () => Promise<void>
  entrar: (usuario: string, password: string) => Promise<void>
  salir: () => Promise<void>
  /** Renueva el access token (rotando el refresh). Varias llamadas simultáneas comparten UNA petición. */
  refrescar: () => Promise<boolean>
  tiene: (permiso: string) => boolean
  tieneAlguno: (...permisos: string[]) => boolean
}

let enCurso: Promise<boolean> | null = null
let temporizador: ReturnType<typeof setTimeout> | undefined

export const useSesion = create<Estado>((set, get) => {
  function programar(expiraEn: number) {
    clearTimeout(temporizador)
    // se renueva al 80 % de la vida del token (mínimo 30 s)
    temporizador = setTimeout(() => void get().refrescar().catch(() => undefined), Math.max(30, expiraEn * 0.8) * 1000)
  }

  function aplicar(t: S['TokenOut']) {
    guardar(t.refresh_token)
    set({ access: t.access_token, refresh: t.refresh_token })
    programar(t.expira_en)
  }

  async function cargarMe() {
    const me = await datos(crearCliente({ baseUrl: () => location.origin, token: () => get().access }).GET('/api/v1/auth/me'))
    set({ me, estado: 'autenticado' })
  }

  function cerrarLocal() {
    clearTimeout(temporizador)
    guardar(null)
    set({ estado: 'anonimo', access: null, refresh: null, me: null })
  }

  return {
    estado: 'iniciando',
    access: null,
    refresh: leer(),
    me: null,

    async iniciar() {
      if (!get().refresh) return set({ estado: 'anonimo' })
      try {
        if (await get().refrescar()) await cargarMe()
        else cerrarLocal()
      } catch {
        // sin red al abrir: no se destruye el refresh token (puede servir cuando vuelva la conexión)
        set({ estado: 'anonimo' })
      }
    },

    async entrar(usuario, password) {
      const t = await datos(anon.POST('/api/v1/auth/login', { body: { usuario, password } }))
      aplicar(t)
      await cargarMe()
    },

    async salir() {
      const r = get().refresh
      if (r) {
        try {
          await anon.POST('/api/v1/auth/logout', { body: { refresh_token: r } })
        } catch {
          /* aunque falle la red, la sesión local se cierra */
        }
      }
      cerrarLocal()
    },

    refrescar() {
      if (enCurso) return enCurso
      const r = get().refresh
      if (!r) return Promise.resolve(false)
      enCurso = (async () => {
        try {
          aplicar(await datos(anon.POST('/api/v1/auth/refresh', { body: { refresh_token: r } })))
          return true
        } catch (e) {
          if (e instanceof ApiError && (e.status === 401 || e.status === 403)) {
            cerrarLocal() // refresh vencido, revocado o reutilizado: hay que entrar de nuevo
            return false
          }
          throw e // fallo de red: se conserva la sesión
        } finally {
          enCurso = null
        }
      })()
      return enCurso
    },

    tiene: (p) => !!get().me?.permisos.includes(p),
    tieneAlguno: (...ps) => ps.some((p) => !!get().me?.permisos.includes(p)),
  }
})

/** Hook de conveniencia: `const puede = usePermiso('catalogo.editar')`. */
export const usePermiso = (p: string) => useSesion((s) => !!s.me?.permisos.includes(p))
