// Errores de la API (application/problem+json) -> mensajes humanos. Nunca se muestra JSON crudo.
import { ApiError, ErrorRed } from '@mundo/api-client'

const POR_ESTADO: Record<number, string> = {
  400: 'La solicitud no es válida.',
  401: 'La sesión expiró. Ingrese de nuevo.',
  403: 'No tiene permiso para esta acción.',
  404: 'No se encontró lo que busca.',
  409: 'La operación entra en conflicto con otra. Actualice e intente de nuevo.',
  422: 'Hay datos que no son válidos. Revíselos e intente de nuevo.',
  429: 'Demasiadas solicitudes. Espere un momento.',
  500: 'Error interno del servidor. Intente de nuevo o avise a soporte.',
  502: 'El servidor no está disponible.',
  503: 'El servidor no está disponible.',
}

/** Mensaje para el usuario. Prefiere el `detail` del servidor (ya viene en español). */
export function mensajeHumano(e: unknown): string {
  if (e instanceof ErrorRed) return 'No hay conexión con el servidor. Verifique la red e intente de nuevo.'
  if (e instanceof ApiError) {
    const { detail } = e.problema
    if (typeof detail === 'string' && detail && !detail.startsWith('{') && !detail.startsWith('[')) return detail
    if (Array.isArray(detail) && detail.length) {
      const d = detail[0] as { msg?: string; loc?: unknown[] }
      if (d?.msg) return `${d.msg}${d.loc?.length ? ` (${d.loc.slice(1).join('.')})` : ''}`
    }
    return POR_ESTADO[e.status] ?? `El servidor respondió con un error (${e.status}).`
  }
  if (e instanceof Error && e.message && !e.message.startsWith('{')) return e.message
  return 'Ocurrió un error inesperado.'
}

export const codigoError = (e: unknown): string | undefined => (e instanceof ApiError ? e.code : undefined)
