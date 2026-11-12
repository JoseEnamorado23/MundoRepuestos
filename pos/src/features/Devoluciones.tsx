// Devoluciones: buscar la venta (código del ticket, número o cliente), elegir ítems y cantidades devolvibles, motivo,
// destino y forma de reembolso. La política de autorización la decide el servidor (403 → PIN o aprobación remota).
import { useMutation, useQuery } from '@tanstack/react-query'
import { Printer, Search } from 'lucide-react'
import { useMemo, useRef, useState, type FormEvent } from 'react'
import { crearDevolucion, detalleVenta, listarVentas, motivosDevolucion, ticketDeVenta, type Devolucion, type Venta } from '@/api/pos'
import { Aviso, Button, Campo, Cargando, Input, Select } from '@/components/ui'
import { AutorizacionModal } from '@/features/AutorizacionModal'
import { imprimirTirilla } from '@/features/imprimir'
import { construirTirillaDevolucion } from '@/hardware/tirillasCaja'
import { aNumero, formatoCantidad, formatoCOP } from '@/lib/dinero'
import { acotarCantidad, cantidadDevolvible, estimarReembolso, itemsDeDevolucion, parsearCantidad, validarSeleccion, type SeleccionDevolucion } from '@/lib/devolucion'
import { comoAutorizacionRequerida, mensajeHumano, type AutorizacionRequerida } from '@/lib/errores'
import { nuevoId } from '@/lib/id'
import { useConfig } from '@/stores/config'
import { useSesion } from '@/stores/sesion'

const LEYENDA_NC: Record<string, string> = {
  pendiente_envio: 'Nota crédito pendiente de envío a la DIAN',
  enviado: 'Nota crédito en validación ante la DIAN',
  aceptado: 'Nota crédito electrónica aceptada',
  rechazado: 'Nota crédito rechazada por la DIAN (en revisión)',
}

const fechaHora = (iso: string | null) =>
  iso ? new Intl.DateTimeFormat('es-CO', { timeZone: 'America/Bogota', dateStyle: 'short', timeStyle: 'short' }).format(new Date(iso)) : ''

export function Devoluciones() {
  const [q, setQ] = useState('')
  const [buscado, setBuscado] = useState('')
  const [elegida, setElegida] = useState<string | null>(null)

  const resultados = useQuery({
    queryKey: ['devol-buscar', buscado],
    queryFn: () => listarVentas({ q: buscado, limit: 30 }),
    enabled: buscado.length > 0,
  })
  const ventas = resultados.data?.items ?? []

  function buscar(e: FormEvent) {
    e.preventDefault()
    setBuscado(q.trim())
    setElegida(null)
  }

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-5 p-6" data-testid="pantalla-devoluciones">
      <div>
        <h1 className="text-3xl font-bold">Devoluciones</h1>
        <p className="text-suave">Escanee el código del ticket (p. ej. C1-000001) o busque por número o por cliente.</p>
      </div>
      <form onSubmit={buscar} className="flex gap-3">
        <Input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Código del ticket, número o cliente"
          aria-label="Buscar venta"
          data-testid="devol-buscar"
          className="flex-1"
        />
        <Button type="submit" variante="primario" data-testid="devol-buscar-btn">
          <Search className="size-5" aria-hidden /> Buscar
        </Button>
      </form>

      {resultados.isFetching && <Cargando />}
      {resultados.isError && <Aviso tipo="error">{mensajeHumano(resultados.error)}</Aviso>}
      {buscado && !resultados.isFetching && ventas.length === 0 && !resultados.isError && <Aviso tipo="aviso">No se encontró ninguna venta.</Aviso>}

      {!elegida && ventas.length > 0 && (
        <ul className="flex flex-col gap-2" data-testid="devol-resultados">
          {ventas.map((v) => (
            <li key={v.id}>
              <button
                type="button"
                onClick={() => setElegida(v.id)}
                className="flex min-h-14 w-full items-center justify-between gap-3 rounded-lg border-2 border-borde bg-superficie px-4 py-2 text-left hover:border-marca"
                data-testid="devol-resultado"
              >
                <span className="font-bold">
                  Ticket {v.numero_interno ?? '—'} · {v.cliente ?? 'Consumidor final'}
                </span>
                <span className="text-suave">{fechaHora(v.confirmada_at)}</span>
                <span className="font-bold num">{formatoCOP(v.total)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {elegida && <FormularioDevolucion ventaId={elegida} onOtra={() => setElegida(null)} />}
    </main>
  )
}

function FormularioDevolucion({ ventaId, onOtra }: { ventaId: string; onOtra: () => void }) {
  const venta = useQuery({ queryKey: ['venta', ventaId], queryFn: () => detalleVenta(ventaId) })
  const motivos = useQuery({ queryKey: ['motivos-devolucion'], queryFn: motivosDevolucion })
  if (venta.isPending) return <Cargando />
  if (venta.isError) return <Aviso tipo="error">{mensajeHumano(venta.error)}</Aviso>
  return <Formulario venta={venta.data} motivos={motivos.data ?? []} onOtra={onOtra} />
}

function Formulario({ venta, motivos, onOtra }: { venta: Venta; motivos: { codigo: string; nombre: string }[]; onOtra: () => void }) {
  const ancho = useConfig((s) => s.impresora.ancho)
  const sesion = useSesion((s) => s.sesion)
  const lineas = venta.lineas
  const [sel, setSel] = useState<SeleccionDevolucion>({})
  const [motivo, setMotivo] = useState('')
  const [obs, setObs] = useState('')
  const [reembolso, setReembolso] = useState<'efectivo' | 'medio_original'>('efectivo')
  const [referencia, setReferencia] = useState('')
  const [requerida, setRequerida] = useState<AutorizacionRequerida | null>(null)
  const [resultado, setResultado] = useState<Devolucion | null>(null)
  const [msgImp, setMsgImp] = useState<string | null>(null)
  const idDevolucion = useRef(nuevoId())

  const devolvibles = useMemo(
    () => lineas.map((l) => ({ ...l, cantidad_devuelta: l.cantidad_devuelta, devolvible: cantidadDevolvible(l.cantidad, l.cantidad_devuelta) })),
    [lineas],
  )
  const errores = validarSeleccion(lineas, sel)
  const estimado = estimarReembolso(lineas, sel)

  const enviar = useMutation({
    mutationFn: (autorizacionId?: string) =>
      crearDevolucion({
        id: idDevolucion.current,
        venta_id: venta.id,
        motivo_codigo: motivo,
        observaciones: obs.trim() || null,
        items: itemsDeDevolucion(lineas, sel),
        reembolso,
        referencia_reembolso: referencia.trim() || null,
        autorizacion_id: autorizacionId ?? null,
      }),
    onSuccess: (d) => {
      setRequerida(null)
      setResultado(d)
    },
    onError: (e) => {
      const r = comoAutorizacionRequerida(e)
      if (r) setRequerida(r)
    },
  })

  async function imprimir(d: Devolucion) {
    setMsgImp(null)
    try {
      const ticket = await ticketDeVenta(venta.id)
      const descripciones = Object.fromEntries(lineas.map((l) => [l.id, l.descripcion]))
      const nombreMotivo = motivos.find((m) => m.codigo === motivo)?.nombre ?? motivo
      await imprimirTirilla(construirTirillaDevolucion({ devolucion: d, ticket, descripciones, motivo: nombreMotivo, cajero: sesion?.empleado_nombre ?? '' }, { ancho }))
    } catch (e) {
      setMsgImp(mensajeHumano(e))
    }
  }

  if (resultado) {
    const nc = resultado.documento_fiscal
    return (
      <section className="flex flex-col gap-4 rounded-xl border-2 border-ok bg-superficie p-5" data-testid="devol-resultado-ok">
        <h2 className="text-2xl font-bold text-ok">Devolución registrada</h2>
        <p className="text-xl font-bold num">Total devuelto: {formatoCOP(resultado.total)}</p>
        {resultado.reembolsos.map((r, i) => (
          <p key={i}>
            Reembolso ({r.medio_pago_codigo === '10' ? 'efectivo' : `medio ${r.medio_pago_codigo}`}): <b className="num">{formatoCOP(r.valor)}</b>
          </p>
        ))}
        <p data-testid="devol-estado-nc">{nc ? (LEYENDA_NC[nc.estado] ?? `Nota crédito: ${nc.estado}`) : 'Sin nota crédito (la venta no tenía factura electrónica).'}</p>
        {msgImp && <Aviso tipo="error">{msgImp}</Aviso>}
        <div className="flex gap-3">
          <Button variante="primario" onClick={() => void imprimir(resultado)} data-testid="devol-imprimir">
            <Printer className="size-5" aria-hidden /> Imprimir comprobante
          </Button>
          <Button onClick={onOtra}>Otra devolución</Button>
        </div>
      </section>
    )
  }

  return (
    <section className="flex flex-col gap-4 rounded-xl border-2 border-borde bg-superficie p-5" data-testid="devol-formulario">
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-bold">
          Venta {venta.numero_interno ?? ''} · {formatoCOP(venta.total)}
        </h2>
        <Button variante="fantasma" onClick={onOtra}>
          Cambiar venta
        </Button>
      </div>
      <table className="w-full text-left">
        <thead className="text-sm text-suave">
          <tr>
            <th className="py-1">Producto</th>
            <th>Vendido</th>
            <th>Devolvible</th>
            <th>Devolver</th>
            <th>Destino</th>
          </tr>
        </thead>
        <tbody>
          {devolvibles.map((l) => (
            <tr key={l.id} className="border-t border-borde" data-testid="devol-linea">
              <td className="py-2 pr-2">{l.descripcion}</td>
              <td className="num">{formatoCantidad(l.cantidad)}</td>
              <td className="num" data-testid="devol-devolvible">
                {formatoCantidad(l.devolvible)}
              </td>
              <td>
                <Input
                  inputMode="decimal"
                  className="w-24 text-right num"
                  disabled={l.devolvible <= 0}
                  value={sel[l.id] ? String(sel[l.id]!.cantidad || '') : ''}
                  onChange={(e) => {
                    const c = acotarCantidad(parsearCantidad(e.target.value), l.devolvible)
                    setSel({ ...sel, [l.id]: { cantidad: c, destino: sel[l.id]?.destino ?? 'vendible' } })
                  }}
                  aria-label={`Cantidad a devolver de ${l.descripcion}`}
                  data-testid="devol-cantidad"
                />
              </td>
              <td>
                <Select
                  value={sel[l.id]?.destino ?? 'vendible'}
                  onChange={(e) => setSel({ ...sel, [l.id]: { cantidad: sel[l.id]?.cantidad ?? 0, destino: e.target.value as 'vendible' | 'averias' } })}
                  aria-label={`Destino de ${l.descripcion}`}
                >
                  <option value="vendible">Bodega vendible</option>
                  <option value="averias">Averías</option>
                </Select>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="grid gap-4 md:grid-cols-2">
        <Campo etiqueta="Motivo">
          <Select value={motivo} onChange={(e) => setMotivo(e.target.value)} aria-label="Motivo de la devolución" data-testid="devol-motivo">
            <option value="">Seleccione…</option>
            {motivos.map((m) => (
              <option key={m.codigo} value={m.codigo}>
                {m.nombre}
              </option>
            ))}
          </Select>
        </Campo>
        <Campo etiqueta="Reembolso">
          <Select value={reembolso} onChange={(e) => setReembolso(e.target.value as 'efectivo' | 'medio_original')} aria-label="Forma de reembolso" data-testid="devol-reembolso">
            <option value="efectivo">Efectivo (sale de la caja del turno)</option>
            <option value="medio_original">Por el medio de pago original</option>
          </Select>
        </Campo>
        {reembolso === 'medio_original' && (
          <Campo etiqueta="Referencia del reembolso (opcional)">
            <Input value={referencia} onChange={(e) => setReferencia(e.target.value)} />
          </Campo>
        )}
        <Campo etiqueta="Observaciones (opcional)">
          <Input value={obs} onChange={(e) => setObs(e.target.value)} maxLength={300} />
        </Campo>
      </div>

      <p className="text-lg">
        Reembolso estimado: <b className="num">{formatoCOP(estimado)}</b>
        <span className="ml-2 text-sm text-suave">(el servidor calcula el valor definitivo)</span>
      </p>
      {errores.length > 0 && Object.keys(sel).length > 0 && <Aviso tipo="aviso">{errores[0]}</Aviso>}
      {enviar.isError && !requerida && <Aviso tipo="error">{mensajeHumano(enviar.error)}</Aviso>}
      <div className="flex justify-end">
        <Button
          variante="primario"
          tamano="grande"
          disabled={errores.length > 0 || !motivo || enviar.isPending || aNumero(estimado) <= 0}
          onClick={() => enviar.mutate(undefined)}
          data-testid="devol-confirmar"
        >
          Registrar devolución
        </Button>
      </div>

      <AutorizacionModal
        requerida={requerida}
        entidadTipo="devolucion"
        entidadId={idDevolucion.current}
        detalle={{ venta_id: venta.id }}
        onAutorizada={(autId) => enviar.mutate(autId)}
        onCancelar={() => setRequerida(null)}
      />
    </section>
  )
}
