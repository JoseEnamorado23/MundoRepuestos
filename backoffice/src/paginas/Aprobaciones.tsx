// Aprobaciones: solicitudes remotas de la caja (con aviso sonoro), entradas/ajustes de inventario por encima del umbral y
// revisión posterior (con el reporte del día). Mobile-first: tarjetas grandes con Aprobar / Rechazar a un toque.
import { Aviso, Button, Campo, formatoCOP, formatoFechaHora, hace, Input, Modal, Select, diaISO } from '@mundo/ui'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Bell, BellOff, Check, Volume2, VolumeX, X } from 'lucide-react'
import { useState } from 'react'
import { EstadoConsulta, Insignia, Pagina, Pestanas, Tarjeta, Vacio } from '@/componentes/comunes'
import { api, datos } from '@/lib/api'
import {
  fijarSonido,
  notificacionesSoportadas,
  pedirPermisoNotificaciones,
  permisoNotificaciones,
  pitido,
  sonidoActivo,
} from '@/lib/avisos'
import { useSedeActual, useSolicitudesPendientes } from '@/lib/consultas'
import { mensajeHumano } from '@/lib/errores'
import { useSesion } from '@/lib/sesion'

type Pest = 'remotas' | 'inventario' | 'revisiones'

const ETIQUETA_ACCION: Record<string, string> = {
  devolucion: 'Devolución',
  descuento_mayor: 'Descuento mayor al tope',
  cambiar_precio: 'Cambio de precio',
  retiro_caja: 'Retiro de caja',
  diferencia_arqueo: 'Diferencia de arqueo',
  ajuste_inventario: 'Ajuste de inventario',
  entrada_inventario: 'Entrada de inventario',
  'pos.devolver': 'Devolución',
  'pos.descuento_mayor': 'Descuento mayor al tope',
  'pos.cambiar_precio': 'Cambio de precio',
  'pos.retirar_efectivo': 'Retiro de caja',
  'inventario.ajustar': 'Ajuste de inventario',
}
const nombreAccion = (a: string) => ETIQUETA_ACCION[a] ?? a

// ------------------------------------------------------------------------------------------ aviso (sonido / notificación)
function PanelAvisos() {
  const [sonido, setSonido] = useState(sonidoActivo())
  const [permiso, setPermiso] = useState(permisoNotificaciones())
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        onClick={() => {
          fijarSonido(!sonido)
          setSonido(!sonido)
          if (!sonido) pitido()
        }}
        data-testid="alternar-sonido"
      >
        {sonido ? <Volume2 className="size-5" /> : <VolumeX className="size-5" />} Sonido {sonido ? 'activo' : 'apagado'}
      </Button>
      {notificacionesSoportadas() && permiso !== 'granted' && (
        <Button
          onClick={async () => setPermiso(await pedirPermisoNotificaciones())}
          disabled={permiso === 'denied'}
          data-testid="activar-notificaciones"
        >
          {permiso === 'denied' ? <BellOff className="size-5" /> : <Bell className="size-5" />}
          {permiso === 'denied' ? 'Notificaciones bloqueadas' : 'Activar notificaciones'}
        </Button>
      )}
    </div>
  )
}

// ------------------------------------------------------------------------------------------ resolver (aprobar / rechazar)
function DialogoRechazo({
  titulo,
  onCerrar,
  onConfirmar,
  cargando,
  error,
}: {
  titulo: string
  onCerrar: () => void
  onConfirmar: (motivo: string) => void
  cargando: boolean
  error: string | null
}) {
  const [motivo, setMotivo] = useState('')
  return (
    <Modal abierto onCerrar={onCerrar} titulo={titulo} ancho="sm">
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          onConfirmar(motivo.trim())
        }}
      >
        <Campo etiqueta="Motivo del rechazo">
          <Input autoFocus value={motivo} onChange={(e) => setMotivo(e.target.value)} data-testid="motivo-rechazo" />
        </Campo>
        {error && <Aviso tipo="error">{error}</Aviso>}
        <div className="flex justify-end gap-2">
          <Button onClick={onCerrar}>Cancelar</Button>
          <Button type="submit" variante="peligro" disabled={!motivo.trim() || cargando} data-testid="confirmar-rechazo">
            Rechazar
          </Button>
        </div>
      </form>
    </Modal>
  )
}

// ------------------------------------------------------------------------------------------ remotas
function Remotas() {
  const qc = useQueryClient()
  const q = useSolicitudesPendientes()
  const [rechazando, setRechazando] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const resolver = useMutation({
    mutationFn: async (a: { id: string; aprobar: boolean; motivo?: string }) => {
      const params = { path: { solicitud_id: a.id } }
      if (a.aprobar) return datos(api.POST('/api/v1/autorizaciones/solicitudes/{solicitud_id}/aprobar', { params, body: {} }))
      return datos(api.POST('/api/v1/autorizaciones/solicitudes/{solicitud_id}/rechazar', { params, body: { comentario: a.motivo } }))
    },
    onSuccess: () => {
      setRechazando(null)
      setError(null)
      void qc.invalidateQueries({ queryKey: ['solicitudes'] })
      void qc.invalidateQueries({ queryKey: ['hoy'] })
    },
    onError: (e) => setError(mensajeHumano(e)),
  })

  if (q.isPending || q.isError) return <EstadoConsulta q={q} />
  const items = q.data.items
  return (
    <div className="flex flex-col gap-3" data-testid="lista-remotas">
      {error && !rechazando && <Aviso tipo="error">{error}</Aviso>}
      {items.length === 0 && <Vacio texto="No hay solicitudes pendientes. Esta lista se actualiza sola." />}
      {items.map((s) => (
        <Tarjeta key={s.id} data-testid="solicitud-remota">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="text-lg font-bold">{nombreAccion(s.accion)}</p>
              <p className="text-suave">{s.motivo}</p>
            </div>
            {s.monto && <p className="num text-2xl font-extrabold">{formatoCOP(s.monto)}</p>}
          </div>
          <p className="mt-1 text-sm text-suave">Pedida {hace(s.created_at)} · vence {formatoFechaHora(s.expira_at)}</p>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <Button
              variante="ok"
              tamano="grande"
              disabled={resolver.isPending}
              onClick={() => resolver.mutate({ id: s.id, aprobar: true })}
              data-testid="aprobar-solicitud"
            >
              <Check className="size-6" /> Aprobar
            </Button>
            <Button
              variante="peligro"
              tamano="grande"
              disabled={resolver.isPending}
              onClick={() => {
                setError(null)
                setRechazando(s.id)
              }}
              data-testid="rechazar-solicitud"
            >
              <X className="size-6" /> Rechazar
            </Button>
          </div>
        </Tarjeta>
      ))}
      {rechazando && (
        <DialogoRechazo
          titulo="Rechazar solicitud"
          cargando={resolver.isPending}
          error={error}
          onCerrar={() => setRechazando(null)}
          onConfirmar={(motivo) => resolver.mutate({ id: rechazando, aprobar: false, motivo })}
        />
      )}
    </div>
  )
}

// ------------------------------------------------------------------------------------------ inventario
function Inventario() {
  const qc = useQueryClient()
  const { sedeId } = useSedeActual()
  const q = useQuery({
    queryKey: ['inv-solicitudes', sedeId],
    queryFn: () =>
      datos(api.GET('/api/v1/inventario/solicitudes', { params: { query: { estado: 'pendiente_aprobacion', sede_id: sedeId, limit: 100 } } })),
    refetchInterval: 15_000,
  })
  const [rechazando, setRechazando] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const resolver = useMutation({
    mutationFn: async (a: { id: string; aprobar: boolean; motivo?: string }) => {
      const params = { path: { solicitud_id: a.id } }
      if (a.aprobar) return datos(api.POST('/api/v1/inventario/solicitudes/{solicitud_id}/aprobar', { params, body: {} }))
      return datos(api.POST('/api/v1/inventario/solicitudes/{solicitud_id}/rechazar', { params, body: { motivo: a.motivo ?? '' } }))
    },
    onSuccess: () => {
      setRechazando(null)
      setError(null)
      void qc.invalidateQueries({ queryKey: ['inv-solicitudes'] })
      void qc.invalidateQueries({ queryKey: ['hoy'] })
    },
    onError: (e) => setError(mensajeHumano(e)),
  })
  if (q.isPending || q.isError) return <EstadoConsulta q={q} />
  return (
    <div className="flex flex-col gap-3" data-testid="lista-inventario">
      {error && !rechazando && <Aviso tipo="error">{error}</Aviso>}
      {q.data.items.length === 0 && <Vacio texto="No hay entradas ni ajustes pendientes." />}
      {q.data.items.map((s) => (
        <Tarjeta key={s.id} data-testid="solicitud-inventario">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="text-lg font-bold">
                {s.tipo === 'entrada' ? 'Entrada' : 'Ajuste'} de inventario <Insignia tono="aviso">Pendiente</Insignia>
              </p>
              <p className="text-suave">{s.motivo ?? 'Sin motivo'}</p>
            </div>
            <div className="text-right">
              <p className="num text-2xl font-extrabold">{formatoCOP(s.valor)}</p>
              <p className="text-xs text-suave">umbral {formatoCOP(s.umbral)}</p>
            </div>
          </div>
          <p className="mt-1 text-sm text-suave">Pedida {hace(s.created_at)}</p>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <Button variante="ok" tamano="grande" disabled={resolver.isPending} onClick={() => resolver.mutate({ id: s.id, aprobar: true })} data-testid="aprobar-inventario">
              <Check className="size-6" /> Aprobar
            </Button>
            <Button variante="peligro" tamano="grande" disabled={resolver.isPending} onClick={() => { setError(null); setRechazando(s.id) }} data-testid="rechazar-inventario">
              <X className="size-6" /> Rechazar
            </Button>
          </div>
        </Tarjeta>
      ))}
      {rechazando && (
        <DialogoRechazo
          titulo="Rechazar solicitud de inventario"
          cargando={resolver.isPending}
          error={error}
          onCerrar={() => setRechazando(null)}
          onConfirmar={(motivo) => resolver.mutate({ id: rechazando, aprobar: false, motivo })}
        />
      )}
    </div>
  )
}

// ------------------------------------------------------------------------------------------ revisión posterior
function Revisiones() {
  const qc = useQueryClient()
  const { sedeId } = useSedeActual()
  const [fecha, setFecha] = useState(diaISO(new Date()))
  const [estado, setEstado] = useState<'pendiente' | 'revisada'>('pendiente')
  const [revisando, setRevisando] = useState<string | null>(null)
  const [comentario, setComentario] = useState('')
  const [error, setError] = useState<string | null>(null)

  const lista = useQuery({
    queryKey: ['revisiones', sedeId, fecha, estado],
    queryFn: () => datos(api.GET('/api/v1/revisiones', { params: { query: { estado, fecha, sede_id: sedeId, limit: 100 } } })),
  })
  const reporte = useQuery({
    queryKey: ['revisiones-reporte', sedeId, fecha],
    queryFn: () => datos(api.GET('/api/v1/revisiones/reporte-diario', { params: { query: { fecha, sede_id: sedeId } } })),
  })
  const revisar = useMutation({
    mutationFn: (a: { id: string; comentario: string }) =>
      datos(api.POST('/api/v1/revisiones/{revision_id}/revisar', { params: { path: { revision_id: a.id } }, body: { comentario: a.comentario } })),
    onSuccess: () => {
      setRevisando(null)
      setComentario('')
      setError(null)
      void qc.invalidateQueries({ queryKey: ['revisiones'] })
      void qc.invalidateQueries({ queryKey: ['revisiones-reporte'] })
      void qc.invalidateQueries({ queryKey: ['hoy'] })
    },
    onError: (e) => setError(mensajeHumano(e)),
  })

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <Campo etiqueta="Día">
          <Input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
        </Campo>
        <Campo etiqueta="Estado">
          <Select value={estado} onChange={(e) => setEstado(e.target.value as 'pendiente' | 'revisada')}>
            <option value="pendiente">Pendientes</option>
            <option value="revisada">Revisadas</option>
          </Select>
        </Campo>
      </div>

      {reporte.data && (
        <Tarjeta titulo="Reporte del día" data-testid="reporte-revisiones">
          <p className="text-sm text-suave">
            {reporte.data.total} acciones con revisión posterior · {reporte.data.pendientes} pendientes · {reporte.data.revisadas} revisadas
          </p>
          {reporte.data.por_accion.length > 0 && (
            <ul className="mt-2 divide-y divide-borde">
              {reporte.data.por_accion.map((a) => (
                <li key={a.accion} className="flex flex-wrap justify-between gap-2 py-2">
                  <span>{nombreAccion(a.accion)} <span className="text-suave">({a.cantidad})</span></span>
                  <span className="num font-semibold">
                    {formatoCOP(a.monto_total)} <span className="text-xs text-suave">· {a.pendientes} pend.</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Tarjeta>
      )}

      {lista.isPending || lista.isError ? (
        <EstadoConsulta q={lista} />
      ) : (
        <div className="flex flex-col gap-3" data-testid="lista-revisiones">
          {lista.data.items.length === 0 && <Vacio texto="Nada para revisar en este día." />}
          {lista.data.items.map((r) => (
            <Tarjeta key={r.id} data-testid="revision">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-lg font-bold">{nombreAccion(r.accion)}</p>
                  <p className="text-sm text-suave">{formatoFechaHora(r.created_at)} · {r.entidad_tipo}</p>
                </div>
                {r.monto && <p className="num text-xl font-extrabold">{formatoCOP(r.monto)}</p>}
              </div>
              {r.estado === 'revisada' ? (
                <p className="mt-2 text-sm"><Insignia tono="ok">Revisada</Insignia> {r.comentario}</p>
              ) : (
                <Button className="mt-3" onClick={() => { setError(null); setRevisando(r.id) }} data-testid="revisar">
                  Marcar como revisada
                </Button>
              )}
            </Tarjeta>
          ))}
        </div>
      )}

      {revisando && (
        <Modal abierto onCerrar={() => setRevisando(null)} titulo="Marcar como revisada" ancho="sm">
          <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); revisar.mutate({ id: revisando, comentario: comentario.trim() }) }}>
            <Campo etiqueta="Comentario (obligatorio)">
              <Input autoFocus value={comentario} onChange={(e) => setComentario(e.target.value)} data-testid="comentario-revision" />
            </Campo>
            {error && <Aviso tipo="error">{error}</Aviso>}
            <div className="flex justify-end gap-2">
              <Button onClick={() => setRevisando(null)}>Cancelar</Button>
              <Button type="submit" variante="primario" disabled={!comentario.trim() || revisar.isPending} data-testid="confirmar-revision">Guardar</Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  )
}

// ------------------------------------------------------------------------------------------ página
export default function Aprobaciones() {
  const tiene = useSesion((s) => s.tiene)
  const remotas = useSolicitudesPendientes()
  const opciones: { valor: Pest; etiqueta: string; cuenta?: number }[] = []
  if (tiene('autorizaciones.aprobar')) opciones.push({ valor: 'remotas', etiqueta: 'Caja', cuenta: remotas.data?.total })
  if (tiene('inventario.aprobar')) opciones.push({ valor: 'inventario', etiqueta: 'Inventario' })
  if (tiene('revisiones.gestionar')) opciones.push({ valor: 'revisiones', etiqueta: 'Revisión posterior' })
  const [pest, setPest] = useState<Pest>(opciones[0]?.valor ?? 'remotas')
  const actual = opciones.some((o) => o.valor === pest) ? pest : opciones[0]?.valor

  return (
    <Pagina titulo="Aprobaciones" descripcion="Lo que la caja y el inventario están esperando de ti." acciones={<PanelAvisos />}>
      <Pestanas valor={actual ?? 'remotas'} onCambiar={setPest} opciones={opciones} />
      {actual === 'remotas' && <Remotas />}
      {actual === 'inventario' && <Inventario />}
      {actual === 'revisiones' && <Revisiones />}
    </Pagina>
  )
}
