// Consultas compartidas entre pantallas (solicitudes pendientes, sedes, cajas, categorías, marcas…).
import { useQuery } from '@tanstack/react-query'
import { api, datos } from './api'
import { useSesion } from './sesion'

export const POLL_SOLICITUDES_MS = 4000

/** Solicitudes de autorización remota pendientes (polling). Solo se consulta si el usuario puede aprobarlas. */
export function useSolicitudesPendientes() {
  const puede = useSesion((s) => s.tiene('autorizaciones.aprobar'))
  return useQuery({
    queryKey: ['solicitudes', 'pendiente'],
    queryFn: () => datos(api.GET('/api/v1/autorizaciones/solicitudes', { params: { query: { limit: 100 } } })),
    enabled: puede,
    refetchInterval: POLL_SOLICITUDES_MS,
    refetchIntervalInBackground: true, // seguir avisando con la pestaña oculta
    retry: false,
  })
}

/** Sede con la que se trabaja: la principal del empleado (o la primera que ve). */
export function useSedes() {
  return useQuery({
    queryKey: ['sedes'],
    queryFn: () => datos(api.GET('/api/v1/organizacion/sedes')),
    staleTime: 5 * 60_000,
  })
}

export function useSedeActual(): { sedeId: string | undefined; nombre: string | undefined } {
  const me = useSesion((s) => s.me)
  const { data } = useSedes()
  const principal = me?.empleado.sedes?.find((s) => s.es_sede_principal)?.sede_id ?? me?.empleado.sedes?.[0]?.sede_id
  const sedeId = principal ?? data?.[0]?.id
  return { sedeId, nombre: data?.find((s) => s.id === sedeId)?.nombre }
}

export function useCajas() {
  const puede = useSesion((s) => s.tiene('ventas.ver'))
  return useQuery({
    queryKey: ['cajas'],
    queryFn: () => datos(api.GET('/api/v1/cajas')),
    enabled: puede,
    staleTime: 60_000,
  })
}

export function useCategorias() {
  return useQuery({
    queryKey: ['categorias'],
    queryFn: () => datos(api.GET('/api/v1/catalogo/categorias', { params: { query: { limit: 200 } } })),
    staleTime: 60_000,
  })
}

export function useMarcas() {
  return useQuery({
    queryKey: ['marcas'],
    queryFn: () => datos(api.GET('/api/v1/catalogo/marcas', { params: { query: { limit: 200 } } })),
    staleTime: 60_000,
  })
}

export function useBodegas() {
  return useQuery({
    queryKey: ['bodegas'],
    queryFn: () => datos(api.GET('/api/v1/inventario/bodegas', { params: { query: { limit: 200 } } })),
    staleTime: 60_000,
  })
}

export function useEmpleados() {
  const puede = useSesion((s) => s.tiene('admin.usuarios') || s.tiene('ventas.ver'))
  return useQuery({
    queryKey: ['empleados-lista'],
    queryFn: () => datos(api.GET('/api/v1/empleados', { params: { query: { limite: 200 } } })),
    enabled: puede,
    staleTime: 60_000,
  })
}
