// Cliente tipado de la API, compartido por el POS y el backoffice. Los tipos salen de `schema.d.ts`, que se genera del
// OpenAPI del backend con `npm run api:gen` (desde la raíz del repositorio).
import createClient, { type Middleware } from 'openapi-fetch'
import type { components, paths } from './schema'

export type { components, paths }
/** Atajo a los esquemas: `S['EmpleadoOut']`. */
export type S = components['schemas']

// ------------------------------------------------------------------------------------------------ errores
export interface Problema {
  type?: string
  title?: string
  status?: number
  detail?: string
  code?: string
  request_id?: string
  [extra: string]: unknown
}

/** Respuesta de error de la API (application/problem+json). */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly problema: Problema,
  ) {
    super(problema.detail || problema.title || `Error ${status}`)
  }
  get code(): string | undefined {
    return this.problema.code
  }
}

/** No hubo respuesta del servidor (sin red, caída, timeout). */
export class ErrorRed extends Error {
  constructor(public readonly causa?: unknown) {
    super('Sin conexión con el servidor.')
  }
}

// ------------------------------------------------------------------------------------------------ cliente
export interface OpcionesCliente {
  /** Origen del servidor ('' = el mismo origen; en desarrollo, el proxy de Vite). Las rutas ya incluyen `/api/v1`. */
  baseUrl: () => string
  /** Token de acceso actual (o null). */
  token: () => string | null
  /** Se llama ante un 401 de una petición con token (distinto de los logins). Devuelve `true` si se renovó la sesión
   *  y la petición debe repetirse una vez. */
  alNoAutenticado?: () => Promise<boolean> | boolean
  timeoutMs?: number
}

/** La URL guardada puede venir con `/api/v1` o con `/` al final; las rutas del cliente ya incluyen `/api/v1`. */
export function normalizarUrl(url: string): string {
  return url.trim().replace(/\/+$/, '').replace(/\/api\/v1$/, '')
}

const RUTAS_SIN_RENOVAR = ['/auth/login', '/auth/refresh', '/pos/auth/pin']

export function crearCliente(op: OpcionesCliente) {
  const timeoutMs = op.timeoutMs ?? 20_000

  async function miFetch(entrada: Request): Promise<Response> {
    try {
      return await fetch(new Request(entrada, { signal: AbortSignal.timeout(timeoutMs) }))
    } catch (e) {
      throw new ErrorRed(e)
    }
  }

  const auth: Middleware = {
    onRequest({ request }) {
      const t = op.token()
      if (t && !request.headers.has('Authorization')) request.headers.set('Authorization', `Bearer ${t}`)
      return request
    },
    async onResponse({ request, response }) {
      if (response.status !== 401 || !op.token() || RUTAS_SIN_RENOVAR.some((r) => request.url.endsWith(r))) return response
      if (!op.alNoAutenticado) return response
      const renovado = await op.alNoAutenticado()
      if (!renovado) return response
      // se repite la petición UNA vez con el token nuevo
      const reintento = request.clone()
      reintento.headers.set('Authorization', `Bearer ${op.token()}`)
      return miFetch(reintento)
    },
  }

  const c = createClient<paths>({ baseUrl: normalizarUrl(op.baseUrl()), fetch: miFetch })
  c.use(auth)
  return c
}

export type Cliente = ReturnType<typeof crearCliente>

type Resultado<T> = { data?: T; error?: unknown; response: Response }

/** Desenvuelve la respuesta: devuelve `data` o lanza `ApiError` con el problem+json. */
export async function datos<T>(p: Promise<Resultado<T>>): Promise<T> {
  const r = await p
  if (r.response.ok) return r.data as T
  const problema = r.error && typeof r.error === 'object' ? (r.error as Problema) : ({ detail: undefined } as Problema)
  throw new ApiError(r.response.status, problema)
}
