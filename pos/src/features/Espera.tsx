// Ventas en espera: suspender el carrito con una nota, retomarlo desde la lista de la sede, "Enviar a caja" del modo
// vendedor y el aviso casi en tiempo real (polling) que ve la caja cuando llega una venta nueva.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Bell, ClipboardList, Send, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { descartarEspera, listarEspera, obtenerEspera, suspenderVenta, type EsperaResumen } from '@/api/pos'
import { Aviso, Button, Campo, Cargando, Input, Modal } from '@/components/ui'
import { carritoDeEspera, cuerpoEspera, esperasNuevas, textoVencimiento } from '@/lib/espera'
import { mensajeHumano } from '@/lib/errores'
import { nuevoId } from '@/lib/id'
import { formatoCOP } from '@/lib/dinero'
import { sonidoOk } from '@/lib/sonido'
import { useAvisos } from '@/stores/avisos'
import { useCarrito } from '@/stores/carrito'
import { useConfig } from '@/stores/config'
import { useIntentoVenta } from '@/stores/intentoVenta'
import { useSesion } from '@/stores/sesion'

export const POLL_ESPERA_MS = 3000

const hora = (iso: string) =>
  new Intl.DateTimeFormat('es-CO', { timeZone: 'America/Bogota', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso))

/** Lista de ventas en espera de la sede, refrescada cada pocos segundos mientras haya sesión. */
export function useEsperas(activo = true) {
  return useQuery({
    queryKey: ['espera'],
    queryFn: () => listarEspera(false),
    enabled: activo,
    refetchInterval: POLL_ESPERA_MS,
    retry: false,
  })
}

/**
 * Vigilante de la caja: cada vez que aparece una venta en espera armada por otro empleado, avisa (toast + sonido).
 * Lo ya existente al abrir la sesión no genera aviso. Se monta una sola vez en la app.
 */
export function VigilanteEspera() {
  const sesion = useSesion((s) => s.sesion)
  const cobra = useSesion((s) => s.tiene('pos.cobrar'))
  const sonido = useConfig((s) => s.sonido)
  const avisar = useAvisos((s) => s.avisar)
  const { data } = useEsperas(!!sesion)
  const vistas = useRef<Set<string> | null>(null)

  useEffect(() => {
    if (!sesion) vistas.current = null
  }, [sesion])

  useEffect(() => {
    if (!data || !sesion) return
    if (vistas.current === null) {
      vistas.current = new Set(data.map((e) => e.id)) // la primera lectura no avisa
      return
    }
    const nuevas = esperasNuevas(data, vistas.current, sesion.empleado_id)
    for (const e of data) vistas.current.add(e.id)
    if (!cobra) return
    for (const id of nuevas) {
      const e = data.find((x) => x.id === id)!
      avisar(`Nueva venta para cobrar de ${e.vendedor ?? 'un vendedor'} · ${formatoCOP(e.total)}${e.notas ? ` · ${e.notas}` : ''}`, 'info')
      if (sonido) sonidoOk()
    }
  }, [data, sesion, cobra, sonido, avisar])
  return null
}

/** Avisos flotantes (esquina superior derecha). */
export function Avisos() {
  const items = useAvisos((s) => s.items)
  const quitar = useAvisos((s) => s.quitar)
  if (!items.length) return null
  return (
    <div className="pointer-events-none fixed right-4 top-20 z-[60] flex w-96 max-w-[calc(100vw-2rem)] flex-col gap-2" data-testid="avisos">
      {items.map((a) => (
        <div
          key={a.id}
          role="status"
          data-testid="aviso-espera"
          className="pointer-events-auto flex items-start gap-2 rounded-xl border-2 border-acento bg-superficie p-3 shadow-xl"
        >
          <Bell className="mt-0.5 size-5 shrink-0 text-acento" aria-hidden />
          <p className="flex-1 text-base font-semibold">{a.texto}</p>
          <Button variante="fantasma" tamano="icono" className="min-h-8 min-w-8" aria-label="Cerrar aviso" onClick={() => quitar(a.id)}>
            ×
          </Button>
        </div>
      ))}
    </div>
  )
}

// ------------------------------------------------------------------------------------------------ suspender
/**
 * Suspende el carrito actual con una nota. En modo vendedor es «Enviar a caja»: la misma venta en espera, que la caja
 * ve de inmediato. Si el carrito viene de una espera retomada, se REEMPLAZA esa espera (mismo id).
 */
export function SuspenderDialog({ abierto, onCerrar, enviarACaja }: { abierto: boolean; onCerrar: () => void; enviarACaja: boolean }) {
  const carrito = useCarrito()
  const intento = useIntentoVenta()
  const avisar = useAvisos((s) => s.avisar)
  const qc = useQueryClient()
  const [nota, setNota] = useState('')
  const id = useRef<string>(nuevoId())

  useEffect(() => {
    if (abierto) {
      setNota('')
      id.current = carrito.esperaId ?? nuevoId()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abierto])

  const m = useMutation({
    mutationFn: () =>
      suspenderVenta(
        cuerpoEspera(
          { lineas: carrito.lineas, descuentoGlobalPct: carrito.descuentoGlobalPct, cliente: carrito.cliente },
          { id: id.current, notas: nota },
        ),
      ),
    onSuccess: () => {
      carrito.vaciar()
      intento.reiniciar()
      void qc.invalidateQueries({ queryKey: ['espera'] })
      avisar(enviarACaja ? 'Venta enviada a caja.' : 'Venta suspendida. Puede retomarla desde «En espera».', 'ok')
      onCerrar()
    },
  })

  function enviar(e: FormEvent) {
    e.preventDefault()
    if (!m.isPending) m.mutate()
  }
  return (
    <Modal
      abierto={abierto}
      onCerrar={onCerrar}
      titulo={enviarACaja ? 'Enviar a caja' : 'Suspender venta'}
      descripcion={enviarACaja ? 'La caja la verá de inmediato para cobrarla.' : 'Queda en espera y se puede retomar en cualquier caja de la sede.'}
      ancho="sm"
    >
      <form onSubmit={enviar} className="flex flex-col gap-4" data-testid="dialogo-suspender">
        <Campo etiqueta={enviarACaja ? 'Nombre o nota para la caja (opcional)' : 'Nombre o nota (opcional)'} ayuda="Ejemplo: «Don Pedro — Spark 2018».">
          <Input autoFocus value={nota} onChange={(e) => setNota(e.target.value)} maxLength={120} aria-label="Nombre o nota" data-testid="espera-nota" />
        </Campo>
        {m.isError && <Aviso tipo="error">{mensajeHumano(m.error)}</Aviso>}
        <div className="flex justify-end gap-3">
          <Button onClick={onCerrar}>Cancelar</Button>
          <Button type="submit" variante="primario" disabled={m.isPending || carrito.lineas.length === 0} data-testid="espera-guardar">
            {m.isPending ? <Cargando texto="Guardando…" /> : enviarACaja ? (<><Send className="size-5" aria-hidden /> Enviar a caja</>) : 'Suspender'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

// ------------------------------------------------------------------------------------------------ lista y retomar
export function EsperaDialog({ abierto, onCerrar }: { abierto: boolean; onCerrar: () => void }) {
  const carrito = useCarrito()
  const intento = useIntentoVenta()
  const avisar = useAvisos((s) => s.avisar)
  const qc = useQueryClient()
  const { data, isPending, isError, error } = useEsperas(abierto)
  const [aRetomar, setARetomar] = useState<EsperaResumen | null>(null)
  const [aDescartar, setADescartar] = useState<string | null>(null)
  const [fallo, setFallo] = useState<string | null>(null)

  useEffect(() => {
    if (!abierto) {
      setARetomar(null)
      setADescartar(null)
      setFallo(null)
    }
  }, [abierto])

  const retomar = useMutation({
    mutationFn: async (e: EsperaResumen) => ({ venta: await obtenerEspera(e.id), e }),
    onSuccess: ({ venta, e }) => {
      carrito.cargar({ ...carritoDeEspera(venta, e), vehiculo: null })
      intento.reiniciar()
      setARetomar(null)
      avisar(`Venta retomada${e.notas ? `: ${e.notas}` : ''}.`, 'ok')
      if (Number(venta.descuento_global_pct ?? 0) > 0) avisar('El descuento global se aplicó a cada línea.', 'info')
      onCerrar()
    },
    onError: (e) => setFallo(mensajeHumano(e)),
  })
  const descartar = useMutation({
    mutationFn: (id: string) => descartarEspera(id),
    onSuccess: () => {
      setADescartar(null)
      void qc.invalidateQueries({ queryKey: ['espera'] })
    },
    onError: (e) => setFallo(mensajeHumano(e)),
  })

  function pedirRetomar(e: EsperaResumen) {
    setFallo(null)
    if (carrito.lineas.length > 0 && carrito.esperaId !== e.id) setARetomar(e)
    else retomar.mutate(e)
  }

  return (
    <>
      <Modal abierto={abierto} onCerrar={onCerrar} titulo="Ventas en espera" descripcion="De toda la sede: se retoman en cualquier caja." ancho="xl">
        <div className="flex flex-col gap-3" data-testid="dialogo-espera">
          {isPending && <Cargando />}
          {isError && <Aviso tipo="error">{mensajeHumano(error)}</Aviso>}
          {fallo && <Aviso tipo="error">{fallo}</Aviso>}
          {data && data.length === 0 && (
            <p className="flex items-center gap-2 p-6 text-lg text-suave" data-testid="espera-vacia">
              <ClipboardList className="size-6" aria-hidden /> No hay ventas en espera.
            </p>
          )}
          {data && data.length > 0 && (
            <div className="overflow-auto rounded-xl border-2 border-borde">
              <table className="w-full text-left text-base" aria-label="Ventas en espera">
                <thead className="bg-superficie2 text-sm text-suave">
                  <tr>
                    <th className="p-2">Nota / cliente</th>
                    <th className="p-2">Vendedor</th>
                    <th className="p-2">Hora</th>
                    <th className="p-2 text-right">Ítems</th>
                    <th className="p-2 text-right">Total</th>
                    <th className="p-2">Vence en</th>
                    <th className="p-2" />
                  </tr>
                </thead>
                <tbody>
                  {data.map((e) => (
                    <tr key={e.id} className="border-t border-borde" data-testid="espera-fila">
                      <td className="p-2">
                        <p className="font-semibold">{e.notas || 'Sin nota'}</p>
                        <p className="text-sm text-suave">{e.cliente ?? 'Consumidor final'}</p>
                      </td>
                      <td className="p-2">{e.vendedor ?? '—'}</td>
                      <td className="p-2 num">{hora(e.creada_at)}</td>
                      <td className="p-2 text-right num">{e.num_lineas}</td>
                      <td className="p-2 text-right font-bold num">{formatoCOP(e.total)}</td>
                      <td className="p-2 num">{textoVencimiento(e.expira_at)}</td>
                      <td className="p-2">
                        <div className="flex justify-end gap-2">
                          <Button variante="primario" onClick={() => pedirRetomar(e)} disabled={retomar.isPending} data-testid="espera-retomar">
                            Retomar
                          </Button>
                          {aDescartar === e.id ? (
                            <Button variante="peligro" onClick={() => descartar.mutate(e.id)} disabled={descartar.isPending} data-testid="espera-descartar-confirmar">
                              ¿Descartar?
                            </Button>
                          ) : (
                            <Button tamano="icono" aria-label="Descartar" onClick={() => setADescartar(e.id)} data-testid="espera-descartar">
                              <Trash2 className="size-5" />
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Modal>

      <Modal abierto={!!aRetomar} onCerrar={() => setARetomar(null)} titulo="¿Reemplazar el carrito actual?" descripcion="El carrito de ahora se perderá. Si no quiere perderlo, suspéndalo primero." ancho="sm">
        <div className="flex justify-end gap-3">
          <Button onClick={() => setARetomar(null)}>Cancelar</Button>
          <Button variante="peligro" onClick={() => aRetomar && retomar.mutate(aRetomar)} data-testid="espera-reemplazar">
            Reemplazar y retomar
          </Button>
        </div>
      </Modal>
    </>
  )
}
