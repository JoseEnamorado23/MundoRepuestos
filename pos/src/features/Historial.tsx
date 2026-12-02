// Historial del turno: ventas con estado fiscal, filtros, detalle (vista de la tirilla), reimpresión y la lista de
// «pendientes por reimprimir» (comprobante provisional cuya factura electrónica ya fue aceptada).
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Printer, Search } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { estadoFiscal, listarVentas, ticketDeVenta } from '@/api/pos'
import { diaISO, formatoFechaHora } from '@mundo/ui'
import { Aviso, Button, Cargando, Input, Modal, Select } from '@/components/ui'
import { VistaTirilla } from '@/components/VistaTirilla'
import { imprimirTicket, imprimirVenta } from '@/features/imprimir'
import { construirTirillaVenta } from '@/hardware/tirilla'
import { formatoCOP } from '@/lib/dinero'
import { mensajeHumano } from '@/lib/errores'
import { useConfig } from '@/stores/config'
import { usePendientesFE } from '@/stores/pendientesFE'

const hora = (iso: string | null) =>
  iso ? new Intl.DateTimeFormat('es-CO', { timeZone: 'America/Bogota', timeStyle: 'short', hour12: false }).format(new Date(iso)) : ''

const ETIQUETA_FISCAL: Record<string, string> = {
  aceptado: 'FE aceptada',
  pendiente_envio: 'FE pendiente',
  enviado: 'FE en validación',
  rechazado: 'FE rechazada',
  anulado: 'FE anulada',
}

export function Historial() {
  const [q, setQ] = useState('')
  const [buscado, setBuscado] = useState('')
  const [filtro, setFiltro] = useState('')
  const [detalle, setDetalle] = useState<string | null>(null)
  // «Este turno» (por defecto) o un rango de días (las ventas de esta caja en esas fechas, hora de Bogotá).
  const [alcance, setAlcance] = useState<'turno' | 'fechas'>('turno')
  const [desde, setDesde] = useState(() => diaISO())
  const [hasta, setHasta] = useState(() => diaISO())
  const rangoInvalido = alcance === 'fechas' && (!desde || !hasta || hasta < desde)

  const ventas = useQuery({
    queryKey: ['historial', buscado, alcance, alcance === 'fechas' ? desde : '', alcance === 'fechas' ? hasta : ''],
    queryFn: () =>
      alcance === 'turno'
        ? listarVentas({ turnoActual: true, q: buscado, limit: 200 })
        : listarVentas({ q: buscado, desde, hasta, limit: 200 }),
    enabled: !rangoInvalido,
  })
  const lista = (ventas.data?.items ?? []).filter((v) => (filtro ? (v.estado_fiscal ?? 'sin_fe') === filtro : true))

  function buscar(e: FormEvent) {
    e.preventDefault()
    setBuscado(q.trim())
  }

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-5 p-6" data-testid="pantalla-historial">
      <div>
        <h1 className="text-3xl font-bold">{alcance === 'turno' ? 'Historial del turno' : 'Historial por fechas'}</h1>
        <p className="text-suave">
          {alcance === 'turno' ? 'Ventas de este turno.' : 'Ventas de esta caja en el rango elegido.'} Toque una para ver el detalle o
          reimprimir.
        </p>
      </div>
      <PendientesPorReimprimir />
      <form onSubmit={buscar} className="flex flex-wrap gap-3">
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ticket, número o cliente" aria-label="Buscar en el historial" className="min-w-64 flex-1" data-testid="hist-buscar" />
        <Select value={alcance} onChange={(e) => setAlcance(e.target.value as 'turno' | 'fechas')} aria-label="Alcance del historial" data-testid="hist-alcance">
          <option value="turno">Este turno</option>
          <option value="fechas">Por fechas</option>
        </Select>
        {alcance === 'fechas' && (
          <>
            <Input type="date" value={desde} max={hasta || undefined} onChange={(e) => setDesde(e.target.value)} aria-label="Desde" data-testid="hist-desde" />
            <Input type="date" value={hasta} min={desde || undefined} onChange={(e) => setHasta(e.target.value)} aria-label="Hasta" data-testid="hist-hasta" />
          </>
        )}
        <Select value={filtro} onChange={(e) => setFiltro(e.target.value)} aria-label="Filtrar por estado fiscal" data-testid="hist-filtro">
          <option value="">Todos los estados</option>
          <option value="aceptado">FE aceptada</option>
          <option value="pendiente_envio">FE pendiente</option>
          <option value="enviado">FE en validación</option>
          <option value="rechazado">FE rechazada</option>
        </Select>
        <Button type="submit" variante="primario">
          <Search className="size-5" aria-hidden /> Buscar
        </Button>
      </form>

      {rangoInvalido && <Aviso tipo="aviso">Elija las dos fechas; «Hasta» no puede ser anterior a «Desde».</Aviso>}
      {ventas.isPending && !rangoInvalido && <Cargando />}
      {ventas.isError && <Aviso tipo="error">{mensajeHumano(ventas.error)}</Aviso>}
      {!ventas.isPending && !rangoInvalido && lista.length === 0 && <Aviso tipo="aviso">No hay ventas para mostrar.</Aviso>}
      <ul className="flex flex-col gap-2" data-testid="hist-lista">
        {lista.map((v) => (
          <li key={v.id}>
            <button
              type="button"
              onClick={() => setDetalle(v.id)}
              className="flex min-h-14 w-full items-center justify-between gap-3 rounded-lg border-2 border-borde bg-superficie px-4 py-2 text-left hover:border-marca"
              data-testid="hist-venta"
            >
              <span className="font-bold">
                {alcance === 'turno' ? hora(v.confirmada_at) : formatoFechaHora(v.confirmada_at)} · Ticket {v.numero_interno ?? '—'}
              </span>
              <span className="flex-1 truncate text-suave">{v.cliente ?? 'Consumidor final'}</span>
              <span className="rounded-full border-2 border-borde px-2 text-sm font-semibold">
                {v.estado_fiscal ? (ETIQUETA_FISCAL[v.estado_fiscal] ?? v.estado_fiscal) : 'Sin FE'}
                {v.numero_fiscal ? ` · ${v.numero_fiscal}` : ''}
              </span>
              <span className="font-bold num">{formatoCOP(v.total)}</span>
            </button>
          </li>
        ))}
      </ul>
      <DetalleVenta ventaId={detalle} onCerrar={() => setDetalle(null)} />
    </main>
  )
}

function DetalleVenta({ ventaId, onCerrar }: { ventaId: string | null; onCerrar: () => void }) {
  const ancho = useConfig((s) => s.impresora.ancho)
  const [error, setError] = useState<string | null>(null)
  const ticket = useQuery({ queryKey: ['ticket', ventaId], queryFn: () => ticketDeVenta(ventaId!), enabled: !!ventaId })
  return (
    <Modal abierto={!!ventaId} onCerrar={onCerrar} titulo="Detalle de la venta" ancho="md">
      {ticket.isPending && <Cargando />}
      {ticket.isError && <Aviso tipo="error">{mensajeHumano(ticket.error)}</Aviso>}
      {ticket.data && (
        <>
          <div className="max-h-[60vh] overflow-auto rounded-lg border-2 border-borde bg-neutral-200 p-3">
            <VistaTirilla tirilla={construirTirillaVenta(ticket.data, { ancho })} ancho={ancho} />
          </div>
          {error && <Aviso tipo="error">{error}</Aviso>}
          <div className="mt-4 flex justify-end gap-3">
            <Button onClick={onCerrar}>Cerrar</Button>
            <Button
              variante="primario"
              data-testid="hist-reimprimir"
              onClick={() => {
                setError(null)
                imprimirTicket(ticket.data!).catch((e) => setError(mensajeHumano(e)))
              }}
            >
              <Printer className="size-5" aria-hidden /> Reimprimir
            </Button>
          </div>
        </>
      )}
    </Modal>
  )
}

/** Ventas con comprobante provisional cuya FE ya fue aceptada: botón para imprimir la factura electrónica. */
function PendientesPorReimprimir() {
  const ids = usePendientesFE((s) => s.ids)
  const quitar = usePendientesFE((s) => s.quitar)
  const qc = useQueryClient()
  const [error, setError] = useState<string | null>(null)
  const { data } = useQuery({
    queryKey: ['fe-pendientes', ids],
    queryFn: async () => Promise.all(ids.map(async (id) => ({ id, e: await estadoFiscal(id).catch(() => null) }))),
    enabled: ids.length > 0,
    refetchInterval: 10_000,
  })
  if (!ids.length) return null
  return (
    <section className="rounded-xl border-2 border-aviso bg-superficie p-4" data-testid="hist-pendientes">
      <h2 className="mb-2 text-lg font-bold">Pendientes por reimprimir ({ids.length})</h2>
      {error && <Aviso tipo="error">{error}</Aviso>}
      <ul className="flex flex-col gap-2">
        {ids.map((id) => {
          const e = data?.find((x) => x.id === id)?.e
          const lista = !!e?.definitivo
          return (
            <li key={id} className="flex items-center justify-between gap-3">
              <span>
                Venta {id.slice(-6).toUpperCase()} · {lista ? `FE ${e?.numero_completo ?? ''} ${e?.estado ?? ''}` : (e?.leyenda ?? 'esperando a la DIAN…')}
              </span>
              <Button
                variante="primario"
                disabled={!lista}
                data-testid="hist-imprimir-fe"
                onClick={() => {
                  setError(null)
                  imprimirVenta(id)
                    .then(() => {
                      quitar(id)
                      void qc.invalidateQueries({ queryKey: ['fe-pendientes'] })
                    })
                    .catch((err) => setError(mensajeHumano(err)))
                }}
              >
                <Printer className="size-4" aria-hidden /> Imprimir FE
              </Button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
