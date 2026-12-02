// Ventas y caja: ventas confirmadas (con detalle), devoluciones y turnos (informe de cierre, diferencias, cierre forzado).
import { Aviso, Button, Campo, formatoCOP, formatoCantidad, formatoFechaHora, Input, Modal, Select } from '@mundo/ui'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { ColumnDef } from '@tanstack/react-table'
import { useState } from 'react'
import { derecha, EstadoConsulta, Insignia, Pagina, Paginador, Pestanas, Tabla, Tarjeta, useDebounced, usePaginacion } from '@/componentes/comunes'
import { api, datos } from '@/lib/api'
import { useCajas, useEmpleados, useSedeActual } from '@/lib/consultas'
import { mensajeHumano } from '@/lib/errores'
import { useSesion } from '@/lib/sesion'
import type { S } from '@mundo/api-client'

type Pest = 'ventas' | 'devoluciones' | 'turnos'

const tonoFiscal = (e?: string | null) =>
  !e ? 'neutro' : /rechaz|error/i.test(e) ? 'error' : /pendiente|envi/i.test(e) ? 'aviso' : 'ok'

// ------------------------------------------------------------------------------------------ ventas
function DetalleVenta({ id, sedeId, onCerrar }: { id: string; sedeId?: string; onCerrar: () => void }) {
  const q = useQuery({
    queryKey: ['venta', id],
    queryFn: () => datos(api.GET('/api/v1/pos/ventas/{venta_id}', { params: { path: { venta_id: id }, query: { sede_id: sedeId } } })),
  })
  const v = q.data
  return (
    <Modal abierto onCerrar={onCerrar} titulo={v ? `Venta ${v.numero_interno ?? ''}` : 'Venta'} descripcion={v?.confirmada_at ? formatoFechaHora(v.confirmada_at) : undefined} ancho="lg">
      <EstadoConsulta q={q} />
      {v && (
        <div className="flex flex-col gap-4" data-testid="detalle-venta">
          <Tabla<S['LineaOut']>
            columnas={[
              { header: 'Producto', cell: (c) => <span>{c.row.original.descripcion}<span className="block text-xs text-suave">{c.row.original.sku}</span></span> },
              { header: 'Cant.', meta: derecha, cell: (c) => formatoCantidad(c.row.original.cantidad) },
              { header: 'Precio', meta: derecha, cell: (c) => formatoCOP(c.row.original.precio_unitario) },
              { header: 'Desc.', meta: derecha, cell: (c) => `${formatoCantidad(c.row.original.descuento_pct)}%` },
              { header: 'Total', meta: derecha, cell: (c) => <b className="num">{formatoCOP(c.row.original.total_linea)}</b> },
            ] as ColumnDef<S['LineaOut'], unknown>[]}
            datos={v.lineas}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <h3 className="font-bold">Pagos</h3>
              <ul className="divide-y divide-borde">
                {v.pagos.map((p, i) => (
                  <li key={i} className="flex justify-between py-1.5">
                    <span>{p.medio_pago_codigo}{p.referencia ? ` · ${p.referencia}` : ''}</span>
                    <b className="num">{formatoCOP(p.valor)}</b>
                  </li>
                ))}
              </ul>
            </div>
            <dl className="grid grid-cols-2 gap-x-3 gap-y-1">
              <dt className="text-suave">Subtotal</dt><dd className="num text-right">{formatoCOP(v.subtotal)}</dd>
              <dt className="text-suave">Descuento</dt><dd className="num text-right">{formatoCOP(v.descuento_total)}</dd>
              <dt className="text-suave">IVA</dt><dd className="num text-right">{formatoCOP(v.impuesto_total)}</dd>
              <dt className="font-bold">Total</dt><dd className="num text-right text-lg font-extrabold">{formatoCOP(v.total)}</dd>
            </dl>
          </div>
          {v.documento_fiscal && (
            <p className="text-sm">
              Documento fiscal: <Insignia tono={tonoFiscal(v.documento_fiscal.estado)}>{v.documento_fiscal.estado}</Insignia>{' '}
              {v.documento_fiscal.numero_completo}
            </p>
          )}
        </div>
      )}
    </Modal>
  )
}

function Ventas({ sedeId }: { sedeId?: string }) {
  const pag = usePaginacion()
  const [texto, setTexto] = useState('')
  const [cajero, setCajero] = useState('')
  const [vendedor, setVendedor] = useState('')
  const [desde, setDesde] = useState('')
  const [hasta, setHasta] = useState('')
  const [abierta, setAbierta] = useState<string | null>(null)
  const qd = useDebounced(texto)
  const rangoInvalido = !!desde && !!hasta && hasta < desde
  const empleados = useEmpleados()
  const q = useQuery({
    queryKey: ['ventas', sedeId, qd, cajero, vendedor, desde, hasta, pag.offset],
    queryFn: () =>
      datos(
        api.GET('/api/v1/pos/ventas', {
          params: { query: { sede_id: sedeId, q: qd || undefined, cajero_id: cajero || undefined, vendedor_id: vendedor || undefined, desde: desde || undefined, hasta: hasta || undefined, limit: pag.limit, offset: pag.offset } },
        }),
      ),
    enabled: !!sedeId && !rangoInvalido,
  })
  const cols: ColumnDef<S['VentaResumenOut'], unknown>[] = [
    { header: 'Nº', cell: (c) => <b>{c.row.original.numero_interno ?? '—'}</b> },
    { header: 'Fecha', cell: (c) => (c.row.original.confirmada_at ? formatoFechaHora(c.row.original.confirmada_at) : '—') },
    { header: 'Cliente', cell: (c) => c.row.original.cliente ?? '—' },
    { header: 'Fiscal', cell: (c) => <Insignia tono={tonoFiscal(c.row.original.estado_fiscal)}>{c.row.original.estado_fiscal ?? 'sin documento'}</Insignia> },
    { header: 'Total', meta: derecha, cell: (c) => <b className="num">{formatoCOP(c.row.original.total)}</b> },
  ]
  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <Campo etiqueta="Buscar (Nº o cliente)">
          <Input value={texto} onChange={(e) => { setTexto(e.target.value); pag.reiniciar() }} data-testid="buscar-venta" />
        </Campo>
        <Campo etiqueta="Cajero">
          <Select value={cajero} onChange={(e) => { setCajero(e.target.value); pag.reiniciar() }}>
            <option value="">Todos</option>
            {empleados.data?.map((e) => <option key={e.id} value={e.id}>{e.nombres} {e.apellidos}</option>)}
          </Select>
        </Campo>
        <Campo etiqueta="Vendedor">
          <Select value={vendedor} onChange={(e) => { setVendedor(e.target.value); pag.reiniciar() }}>
            <option value="">Todos</option>
            {empleados.data?.map((e) => <option key={e.id} value={e.id}>{e.nombres} {e.apellidos}</option>)}
          </Select>
        </Campo>
        <Campo etiqueta="Desde">
          <Input type="date" value={desde} max={hasta || undefined} onChange={(e) => { setDesde(e.target.value); pag.reiniciar() }} data-testid="ventas-desde" />
        </Campo>
        <Campo etiqueta="Hasta">
          <Input type="date" value={hasta} min={desde || undefined} onChange={(e) => { setHasta(e.target.value); pag.reiniciar() }} data-testid="ventas-hasta" />
        </Campo>
      </div>
      {rangoInvalido && <Aviso tipo="aviso">La fecha «Hasta» no puede ser anterior a «Desde».</Aviso>}
      {rangoInvalido ? null : q.isPending || q.isError ? <EstadoConsulta q={q} /> : (
        <>
          <Tabla columnas={cols} datos={q.data.items} onFila={(v) => setAbierta(v.id)} vacio="No hay ventas con esos filtros." testId="tabla-ventas" />
          <Paginador total={q.data.total} limit={pag.limit} offset={pag.offset} onCambiar={pag.setOffset} />
        </>
      )}
      {abierta && <DetalleVenta id={abierta} sedeId={sedeId} onCerrar={() => setAbierta(null)} />}
    </div>
  )
}

// ------------------------------------------------------------------------------------------ devoluciones
function Devoluciones({ sedeId }: { sedeId?: string }) {
  const pag = usePaginacion()
  const q = useQuery({
    queryKey: ['devoluciones', sedeId, pag.offset],
    queryFn: () => datos(api.GET('/api/v1/pos/devoluciones', { params: { query: { sede_id: sedeId, limit: pag.limit, offset: pag.offset } } })),
    enabled: !!sedeId,
  })
  const cols: ColumnDef<S['DevolucionResumenOut'], unknown>[] = [
    { header: 'Fecha', cell: (c) => (c.row.original.confirmada_at ? formatoFechaHora(c.row.original.confirmada_at) : '—') },
    { header: 'Venta', cell: (c) => c.row.original.numero_ticket ?? '—' },
    { header: 'Motivo', cell: (c) => c.row.original.motivo },
    { header: 'Registró', cell: (c) => c.row.original.registrada_por ?? '—' },
    { header: 'Total', meta: derecha, cell: (c) => <b className="num">{formatoCOP(c.row.original.total)}</b> },
  ]
  if (q.isPending || q.isError) return <EstadoConsulta q={q} />
  return (
    <div className="flex flex-col gap-3">
      <Tabla columnas={cols} datos={q.data.items} vacio="No hay devoluciones." testId="tabla-devoluciones" />
      <Paginador total={q.data.total} limit={pag.limit} offset={pag.offset} onCambiar={pag.setOffset} />
    </div>
  )
}

// ------------------------------------------------------------------------------------------ turnos
function InformeCierre({ id, onCerrar }: { id: string; onCerrar: () => void }) {
  const q = useQuery({
    queryKey: ['informe-cierre', id],
    queryFn: () => datos(api.GET('/api/v1/pos/turnos/{turno_id}/informe-cierre', { params: { path: { turno_id: id } } })),
  })
  const i = q.data
  return (
    <Modal abierto onCerrar={onCerrar} titulo="Informe de cierre" descripcion={i ? `${i.caja.nombre} · ${i.turno.cajero ?? ''}` : undefined} ancho="lg">
      <EstadoConsulta q={q} />
      {i && (
        <div className="flex flex-col gap-4" data-testid="informe-cierre">
          {i.turno.cierre_forzado && <Aviso tipo="aviso">Cierre forzado por {i.turno.supervisor ?? 'un supervisor'}: {i.turno.motivo_cierre_forzado}</Aviso>}
          <dl className="grid grid-cols-2 gap-x-3 gap-y-1 sm:grid-cols-4">
            <dt className="text-suave">Ventas</dt><dd className="num">{i.resumen.num_ventas} · {formatoCOP(i.resumen.total_ventas)}</dd>
            <dt className="text-suave">Devoluciones</dt><dd className="num">{i.resumen.num_devoluciones} · {formatoCOP(i.resumen.total_devoluciones)}</dd>
            <dt className="text-suave">Base</dt><dd className="num">{formatoCOP(i.efectivo.base_efectivo)}</dd>
            <dt className="text-suave">Ventas efectivo</dt><dd className="num">{formatoCOP(i.efectivo.ventas_efectivo)}</dd>
            <dt className="text-suave">Ingresos</dt><dd className="num">{formatoCOP(i.efectivo.ingresos)}</dd>
            <dt className="text-suave">Retiros</dt><dd className="num">{formatoCOP(i.efectivo.retiros)}</dd>
          </dl>
          <Tabla<S['InformeArqueo']>
            columnas={[
              { header: 'Medio', cell: (c) => c.row.original.medio_pago ?? c.row.original.medio_pago_codigo },
              { header: 'Esperado', meta: derecha, cell: (c) => formatoCOP(c.row.original.esperado) },
              { header: 'Contado', meta: derecha, cell: (c) => formatoCOP(c.row.original.contado) },
              { header: 'Diferencia', meta: derecha, cell: (c) => <b className={Number(c.row.original.diferencia) !== 0 ? 'num text-error' : 'num'}>{formatoCOP(c.row.original.diferencia)}</b> },
            ] as ColumnDef<S['InformeArqueo'], unknown>[]}
            datos={i.arqueos}
          />
          <p className="text-right text-lg">Diferencia total: <b className="num">{formatoCOP(i.diferencia_total)}</b></p>
        </div>
      )}
    </Modal>
  )
}

function CierreForzado({ id, onCerrar }: { id: string; onCerrar: () => void }) {
  const qc = useQueryClient()
  const [motivo, setMotivo] = useState('')
  const [error, setError] = useState<string | null>(null)
  const m = useMutation({
    mutationFn: () => datos(api.POST('/api/v1/cajas/turnos/{turno_id}/cierre-forzado', { params: { path: { turno_id: id } }, body: { motivo: motivo.trim() } })),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['turnos'] })
      void qc.invalidateQueries({ queryKey: ['hoy'] })
      onCerrar()
    },
    onError: (e) => setError(mensajeHumano(e)),
  })
  return (
    <Modal abierto onCerrar={onCerrar} titulo="Cierre forzado del turno" descripcion="Para turnos abandonados. Queda en auditoría y con revisión posterior." ancho="sm">
      <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); m.mutate() }}>
        <Campo etiqueta="Motivo">
          <Input autoFocus value={motivo} onChange={(e) => setMotivo(e.target.value)} data-testid="motivo-cierre-forzado" />
        </Campo>
        {error && <Aviso tipo="error">{error}</Aviso>}
        <div className="flex justify-end gap-2">
          <Button onClick={onCerrar}>Cancelar</Button>
          <Button type="submit" variante="peligro" disabled={!motivo.trim() || m.isPending} data-testid="confirmar-cierre-forzado">Cerrar turno</Button>
        </div>
      </form>
    </Modal>
  )
}

function Turnos({ sedeId }: { sedeId?: string }) {
  const pag = usePaginacion()
  const puedeForzar = useSesion((s) => s.tiene('cajas.cierre_forzado'))
  const cajas = useCajas()
  const [estado, setEstado] = useState('')
  const [caja, setCaja] = useState('')
  const [conDif, setConDif] = useState(false)
  const [informe, setInforme] = useState<string | null>(null)
  const [forzar, setForzar] = useState<string | null>(null)
  const q = useQuery({
    queryKey: ['turnos', sedeId, estado, caja, conDif, pag.offset],
    queryFn: () =>
      datos(
        api.GET('/api/v1/cajas/turnos', {
          params: { query: { sede_id: sedeId, estado: (estado || undefined) as 'abierto' | 'cerrado' | undefined, caja_id: caja || undefined, con_diferencia: conDif || undefined, limit: pag.limit, offset: pag.offset } },
        }),
      ),
    enabled: !!sedeId,
  })
  const cols: ColumnDef<S['TurnoResumenOut'], unknown>[] = [
    { header: 'Caja', cell: (c) => c.row.original.caja_nombre },
    { header: 'Cajero', cell: (c) => c.row.original.cajero },
    { header: 'Abierto', cell: (c) => formatoFechaHora(c.row.original.abierto_at) },
    { header: 'Estado', cell: (c) => <Insignia tono={c.row.original.estado === 'abierto' ? 'info' : 'neutro'}>{c.row.original.estado}{c.row.original.cierre_forzado ? ' (forzado)' : ''}</Insignia> },
    { header: 'Diferencia', meta: derecha, cell: (c) => (c.row.original.diferencia == null ? '—' : <b className={Number(c.row.original.diferencia) !== 0 ? 'num text-error' : 'num'}>{formatoCOP(c.row.original.diferencia)}</b>) },
    {
      id: 'acciones',
      header: '',
      cell: (c) =>
        c.row.original.estado === 'cerrado' ? (
          <Button onClick={() => setInforme(c.row.original.id)} data-testid="ver-informe">Informe</Button>
        ) : puedeForzar ? (
          <Button variante="peligro" onClick={() => setForzar(c.row.original.id)} data-testid="forzar-cierre">Forzar cierre</Button>
        ) : null,
    },
  ]
  return (
    <div className="flex flex-col gap-3">
      <div className="grid items-end gap-3 sm:grid-cols-4">
        <Campo etiqueta="Estado">
          <Select value={estado} onChange={(e) => { setEstado(e.target.value); pag.reiniciar() }}>
            <option value="">Todos</option><option value="abierto">Abiertos</option><option value="cerrado">Cerrados</option>
          </Select>
        </Campo>
        <Campo etiqueta="Caja">
          <Select value={caja} onChange={(e) => { setCaja(e.target.value); pag.reiniciar() }}>
            <option value="">Todas</option>
            {cajas.data?.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
          </Select>
        </Campo>
        <label className="flex min-h-11 items-center gap-2">
          <input type="checkbox" className="size-5" checked={conDif} onChange={(e) => { setConDif(e.target.checked); pag.reiniciar() }} /> Solo con diferencia
        </label>
      </div>
      {q.isPending || q.isError ? <EstadoConsulta q={q} /> : (
        <>
          <Tabla columnas={cols} datos={q.data.items} vacio="No hay turnos." testId="tabla-turnos" />
          <Paginador total={q.data.total} limit={pag.limit} offset={pag.offset} onCambiar={pag.setOffset} />
        </>
      )}
      {informe && <InformeCierre id={informe} onCerrar={() => setInforme(null)} />}
      {forzar && <CierreForzado id={forzar} onCerrar={() => setForzar(null)} />}
    </div>
  )
}

export default function VentasYCaja() {
  const { sedeId } = useSedeActual()
  const [pest, setPest] = useState<Pest>('ventas')
  return (
    <Pagina titulo="Ventas y caja">
      <Pestanas valor={pest} onCambiar={setPest} opciones={[{ valor: 'ventas', etiqueta: 'Ventas' }, { valor: 'devoluciones', etiqueta: 'Devoluciones' }, { valor: 'turnos', etiqueta: 'Turnos' }]} />
      <Tarjeta>
        {pest === 'ventas' && <Ventas sedeId={sedeId} />}
        {pest === 'devoluciones' && <Devoluciones sedeId={sedeId} />}
        {pest === 'turnos' && <Turnos sedeId={sedeId} />}
      </Tarjeta>
    </Pagina>
  )
}
