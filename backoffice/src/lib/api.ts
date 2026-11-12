// Cliente de la API del backoffice: el de `@mundo/api-client`, con el token de la sesión y renovación ante un 401.
import { ApiError, crearCliente, datos } from '@mundo/api-client'
import { useSesion } from './sesion'

export const api = crearCliente({
  baseUrl: () => location.origin,
  token: () => useSesion.getState().access,
  alNoAutenticado: async () => {
    try {
      return await useSesion.getState().refrescar()
    } catch {
      return false
    }
  },
})

export { datos }

/** Descarga un archivo binario con la sesión (PDF, Excel…) y lo entrega como Blob. */
export async function descargar(ruta: string, init?: RequestInit): Promise<{ blob: Blob; nombre: string | null }> {
  const pedir = () =>
    fetch(ruta, {
      ...init,
      headers: { ...(init?.headers ?? {}), Authorization: `Bearer ${useSesion.getState().access ?? ''}` },
    })
  let r = await pedir()
  if (r.status === 401 && (await useSesion.getState().refrescar().catch(() => false))) r = await pedir()
  if (!r.ok) {
    let problema = {}
    try {
      problema = await r.json()
    } catch {
      /* cuerpo no JSON */
    }
    throw new ApiError(r.status, problema)
  }
  const cd = r.headers.get('content-disposition') ?? ''
  const nombre = /filename="?([^";]+)"?/.exec(cd)?.[1] ?? null
  return { blob: await r.blob(), nombre }
}

/** Guarda un Blob como archivo del navegador. */
export function guardarArchivo(blob: Blob, nombre: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = nombre
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/** Abre un Blob (PDF) en una pestaña nueva. */
export function abrirBlob(blob: Blob) {
  const url = URL.createObjectURL(blob)
  window.open(url, '_blank', 'noopener')
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
