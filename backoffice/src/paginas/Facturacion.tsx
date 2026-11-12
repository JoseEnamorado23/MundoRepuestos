// Facturación electrónica: documentos con filtros, detalle y bitácora de envíos, PDF, reintento, corrección del
// adquirente (FE rechazada → se anula y se emite una nueva) y alertas fiscales.
import { Aviso, Button, Campo, formatoCOP, formatoFechaHora, Input, Modal, Select } from '@mundo/ui'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { ColumnDef } from '@tanstack/react-table'
import { useState } from 'react'
import { derecha, EstadoConsulta, Insignia, Pagina, Paginador, Pestanas, Rejilla, Tabla, Tarjeta, useDebounced, usePaginacion } from '@/componentes/comunes'
import { abrirBlob, api, datos, descargar } from '@/lib/api'
import { useSedeActual } from '@/lib/consultas'
import { mensajeHumano } from '@/lib/errores'
import { useSesion } from '@/lib/sesion'
import type { S } from '@mundo/api-client'

type Pest = 'documentos' | 'alertas'
type Doc = S['DocumentoListaOut']

const TONO: Record<string, 'ok' | 'error' | 'aviso' | 'info' | 'neutro'> = {
  aceptado: 'ok',
  rechazado: 'error',
  pendiente_envio: 'aviso',
  enviado: 'info',
  contingencia: 'aviso',
  anulado: 'neutro',
  borrador: 'neutro',
}
const TIPO: Record<string, string> = { FE: 'Factura electrónica', NC: 'Nota crédito', ND: 'Nota débito', POS_E: 'Doc. equivalente POS', NA: 'Nota de ajuste', DS: 'Doc. soporte' }

function Corregir({ doc, onCerrar }: { doc: S['DocumentoDetalleOut']; onCerrar: () => void }) {
  const qc = useQueryClient()
  const snap = doc.adquirente_snapshot as Record<string, string | undefined>
  const [f, setF] = useState({
    numero_documento: snap.numero_documento ?? doc.adquirente_numero_documento,
    nombre: snap.nombre_completo ?? snap.razon_social ?? doc.adquirente_nombre,
    email: snap.email ?? '',
    direccion: snap.direccion ?? '',
    motivo: '',
    actualizar_tercero: false,
  })
  const m = useMutation({
    mutationFn: () =>
      datos(
        api.POST('/api/v1/fiscal/documentos/{doc_id}/corregir', {
          params: { path: { doc_id: doc.id } },
          body: {
            motivo: f.motivo.trim(),
            numero_documento: f.numero_documento.trim(),
            nombre_completo: f.nombre.trim(),
            email: f.email.trim() || null,
            direccion: f.direccion.trim() || null,
            actualizar_tercero: f.actualizar_tercero,
          },
        }),
      ),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['fiscal'] }); onCerrar() },
  })
  return (
    <Modal abierto onCerrar={onCerrar} titulo="Corregir y reemitir" descripcion="La factura rechazada queda anulada y se emite una nueva para la misma venta." ancho="md">
      <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); m.mutate() }}>
        <Rejilla>
          <Campo etiqueta="Documento del adquirente"><Input value={f.numero_documento} onChange={(e) => setF({ ...f, numero_documento: e.target.value })} data-testid="corr-documento" /></Campo>
          <Campo etiqueta="Nombre o razón social"><Input value={f.nombre} onChange={(e) => setF({ ...f, nombre: e.target.value })} /></Campo>
          <Campo etiqueta="Correo"><Input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Campo>
          <Campo etiqueta="Dirección"><Input value={f.direccion} onChange={(e) => setF({ ...f, direccion: e.target.value })} /></Campo>
        </Rejilla>
        <Campo etiqueta="Motivo de la corrección"><Input value={f.motivo} onChange={(e) => setF({ ...f, motivo: e.target.value })} data-testid="corr-motivo" /></Campo>
        <label className="flex items-center gap-2"><input type="checkbox" className="size-5" checked={f.actualizar_tercero} onChange={(e) => setF({ ...f, actualizar_tercero: e.target.checked })} /> Actualizar también la ficha del cliente</label>
        {m.error && <Aviso tipo="error">{mensajeHumano(m.error)}</Aviso>}
        <div className="flex justify-end gap-2">
          <Button onClick={onCerrar}>Cancelar</Button>
          <Button type="submit" variante="primario" disabled={f.motivo.trim().length < 3 || !f.numero_documento.trim() || m.isPending} data-testid="confirmar-correccion">Anular y reemitir</Button>
        </div>
      </form>
    </Modal>
  )
}

function Detalle({ id, onCerrar }: { id: string; onCerrar: () => void }) {
  const gestiona = useSesion((s) => s.tiene('fiscal.gestionar'))
  const qc = useQueryClient()
  const [corrigiendo, setCorrigiendo] = useState(false)
  const q = useQuery({
    queryKey: ['fiscal', 'doc', id],
    queryFn: () => datos(api.GET('/api/v1/fiscal/documentos/{doc_id}', { params: { path: { doc_id: id } } })),
  })
  const reintentar = useMutation({
    mutationFn: () => datos(api.POST('/api/v1/fiscal/documentos/{doc_id}/reintentar', { params: { path: { doc_id: id } }, body: {} })),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['fiscal'] }),
  })
  const pdf = useMutation({
    mutationFn: async () => abrirBlob((await descargar(`/api/v1/fiscal/documentos/${id}/pdf`)).blob),
  })
  const d = q.data
  return (
    <Modal abierto onCerrar={onCerrar} titulo={d ? `${TIPO[d.tipo_documento_codigo] ?? d.tipo_documento_codigo} ${d.numero_completo ?? '(sin número)'}` : 'Documento'} ancho="xl">
      <EstadoConsulta q={q} />
      {d && (
        <div className="flex flex-col gap-4" data-testid="detalle-documento">
          <div className="flex flex-wrap items-center gap-2">
            <Insignia tono={TONO[d.estado] ?? 'neutro'}>{d.estado}</Insignia>
            <span className="text-suave">{formatoFechaHora(d.fecha_emision)} · {d.adquirente_nombre} ({d.adquirente_numero_documento})</span>
            <b className="num ml-auto text-xl">{formatoCOP(d.total)}</b>
          </div>
          {d.ultimo_error && <Aviso tipo="error">{d.ultimo_error}</Aviso>}
          {d.cufe_cude && <p className="break-all text-xs text-suave">CUFE/CUDE: {d.cufe_cude}</p>}
          <div className="flex flex-wrap gap-2">
            {d.tiene_pdf && <Button onClick={() => pdf.mutate()} disabled={pdf.isPending} data-testid="ver-pdf">Ver PDF</Button>}
            {gestiona && ['rechazado', 'pendiente_envio', 'contingencia'].includes(d.estado) && (
              <Button onClick={() => reintentar.mutate()} disabled={reintentar.isPending} data-testid="reintentar">Reintentar envío</Button>
            )}
            {gestiona && d.estado === 'rechazado' && d.tipo_documento_codigo === 'FE' && (
              <Button variante="primario" onClick={() => setCorrigiendo(true)} data-testid="abrir-correccion">Corregir y reemitir</Button>
            )}
          </div>
          {(reintentar.error || pdf.error) && <Aviso tipo="error">{mensajeHumano(reintentar.error ?? pdf.error)}</Aviso>}
          <div>
            <h3 className="mb-1 font-bold">Bitácora de envíos</h3>
            <Tabla<S['EventoOut']>
              columnas={[
                { header: 'Cuándo', cell: (c) => formatoFechaHora(c.row.original.ocurrido_at) },
                { header: 'Evento', cell: (c) => c.row.original.tipo },
                { header: 'Resultado', cell: (c) => c.row.original.estado_resultante ?? '—' },
                { header: 'HTTP', cell: (c) => c.row.original.http_status ?? '—' },
                { header: 'Mensaje', cell: (c) => c.row.original.mensaje ?? '—' },
              ] as ColumnDef<S['EventoOut'], unknown>[]}
              datos={d.eventos}
              vacio="Sin envíos todavía."
            />
          </div>
          {corrigiendo && <Corregir doc={d} onCerrar={() => setCorrigiendo(false)} />}
        </div>
      )}
    </Modal>
  )
}

function Documentos({ sedeId }: { sedeId?: string }) {
  const pag = usePaginacion()
  const [estado, setEstado] = useState('')
  const [tipo, setTipo] = useState('')
  const [desde, setDesde] = useState('')
  const [hasta, setHasta] = useState('')
  const [cliente, setCliente] = useState('')
  const [abierto, setAbierto] = useState<string | null>(null)
  const cd = useDebounced(cliente)
  const q = useQuery({
    queryKey: ['fiscal', 'docs', sedeId, estado, tipo, desde, hasta, cd, pag.offset],
    queryFn: () =>
      datos(
        api.GET('/api/v1/fiscal/documentos', {
          params: { query: { sede_id: sedeId, estado: (estado || undefined) as never, tipo: (tipo || undefined) as never, desde: desde || undefined, hasta: hasta || undefined, cliente: cd.length >= 2 ? cd : undefined, limit: pag.limit, offset: pag.offset } },
        }),
      ),
    enabled: !!sedeId,
  })
  const cols: ColumnDef<Doc, unknown>[] = [
    { header: 'Número', cell: (c) => <b>{c.row.original.numero_completo ?? '—'}</b> },
    { header: 'Tipo', cell: (c) => TIPO[c.row.original.tipo_documento_codigo] ?? c.row.original.tipo_documento_codigo },
    { header: 'Fecha', cell: (c) => formatoFechaHora(c.row.original.fecha_emision) },
    { header: 'Cliente', cell: (c) => c.row.original.adquirente_nombre },
    { header: 'Estado', cell: (c) => <Insignia tono={TONO[c.row.original.estado] ?? 'neutro'}>{c.row.original.estado}</Insignia> },
    { header: 'Total', meta: derecha, cell: (c) => <b className="num">{formatoCOP(c.row.original.total)}</b> },
  ]
  const reset = <T,>(set: (v: T) => void) => (v: T) => { set(v); pag.reiniciar() }
  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Campo etiqueta="Estado">
          <Select value={estado} onChange={(e) => reset(setEstado)(e.target.value)} data-testid="filtro-estado">
            <option value="">Todos</option>
            {['pendiente_envio', 'enviado', 'aceptado', 'rechazado', 'contingencia', 'anulado'].map((e) => <option key={e} value={e}>{e}</option>)}
          </Select>
        </Campo>
        <Campo etiqueta="Tipo">
          <Select value={tipo} onChange={(e) => reset(setTipo)(e.target.value)}>
            <option value="">Todos</option>
            {Object.entries(TIPO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
        </Campo>
        <Campo etiqueta="Desde"><Input type="date" value={desde} onChange={(e) => reset(setDesde)(e.target.value)} /></Campo>
        <Campo etiqueta="Hasta"><Input type="date" value={hasta} onChange={(e) => reset(setHasta)(e.target.value)} /></Campo>
        <Campo etiqueta="Cliente (nombre o documento)"><Input value={cliente} onChange={(e) => reset(setCliente)(e.target.value)} /></Campo>
      </div>
      {q.isPending || q.isError ? <EstadoConsulta q={q} /> : (
        <>
          <Tabla columnas={cols} datos={q.data.items} onFila={(d) => setAbierto(d.id)} vacio="No hay documentos con esos filtros." testId="tabla-documentos" />
          <Paginador total={q.data.total} limit={pag.limit} offset={pag.offset} onCambiar={pag.setOffset} />
        </>
      )}
      {abierto && <Detalle id={abierto} onCerrar={() => setAbierto(null)} />}
    </div>
  )
}

function Alertas({ sedeId }: { sedeId?: string }) {
  const gestiona = useSesion((s) => s.tiene('fiscal.gestionar'))
  const qc = useQueryClient()
  const [estado, setEstado] = useState<'abierta' | 'resuelta'>('abierta')
  const [resolviendo, setResolviendo] = useState<string | null>(null)
  const [comentario, setComentario] = useState('')
  const q = useQuery({
    queryKey: ['fiscal', 'alertas', sedeId, estado],
    queryFn: () => datos(api.GET('/api/v1/fiscal/alertas', { params: { query: { sede_id: sedeId, estado, limit: 100 } } })),
    enabled: !!sedeId,
  })
  const resolver = useMutation({
    mutationFn: () => datos(api.POST('/api/v1/fiscal/alertas/{alerta_id}/resolver', { params: { path: { alerta_id: resolviendo! } }, body: { comentario: comentario.trim() } })),
    onSuccess: () => { setResolviendo(null); setComentario(''); void qc.invalidateQueries({ queryKey: ['fiscal'] }); void qc.invalidateQueries({ queryKey: ['hoy'] }) },
  })
  return (
    <div className="flex flex-col gap-3">
      <Campo etiqueta="Estado">
        <Select value={estado} onChange={(e) => setEstado(e.target.value as 'abierta' | 'resuelta')}>
          <option value="abierta">Abiertas</option><option value="resuelta">Resueltas</option>
        </Select>
      </Campo>
      {q.isPending || q.isError ? <EstadoConsulta q={q} /> : (
        <ul className="flex flex-col gap-2" data-testid="lista-alertas-fiscales">
          {q.data.items.length === 0 && <p className="py-6 text-center text-suave">Sin alertas.</p>}
          {q.data.items.map((a) => (
            <li key={a.id} className="rounded-xl border-2 border-borde p-3">
              <p className="font-semibold">{a.tipo}</p>
              <p>{a.mensaje}</p>
              <p className="text-sm text-suave">{formatoFechaHora(a.created_at)}{a.comentario ? ` · ${a.comentario}` : ''}</p>
              {gestiona && a.estado === 'abierta' && <Button className="mt-2" onClick={() => setResolviendo(a.id)}>Marcar resuelta</Button>}
            </li>
          ))}
        </ul>
      )}
      {resolviendo && (
        <Modal abierto onCerrar={() => setResolviendo(null)} titulo="Resolver alerta" ancho="sm">
          <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); resolver.mutate() }}>
            <Campo etiqueta="Comentario (mínimo 3 caracteres)"><Input autoFocus value={comentario} onChange={(e) => setComentario(e.target.value)} /></Campo>
            {resolver.error && <Aviso tipo="error">{mensajeHumano(resolver.error)}</Aviso>}
            <div className="flex justify-end gap-2">
              <Button onClick={() => setResolviendo(null)}>Cancelar</Button>
              <Button type="submit" variante="primario" disabled={comentario.trim().length < 3 || resolver.isPending}>Resolver</Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  )
}

export default function Facturacion() {
  const { sedeId } = useSedeActual()
  const [pest, setPest] = useState<Pest>('documentos')
  return (
    <Pagina titulo="Facturación electrónica">
      <Pestanas valor={pest} onCambiar={setPest} opciones={[{ valor: 'documentos', etiqueta: 'Documentos' }, { valor: 'alertas', etiqueta: 'Alertas' }]} />
      <Tarjeta>{pest === 'documentos' ? <Documentos sedeId={sedeId} /> : <Alertas sedeId={sedeId} />}</Tarjeta>
    </Pagina>
  )
}
