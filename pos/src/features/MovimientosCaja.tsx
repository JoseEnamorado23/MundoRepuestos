// Ingresos y retiros de efectivo del turno actual, con motivo, política de autorización por monto y comprobante impreso.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Printer } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { listarMovimientos, motivosCaja, registrarMovimiento, type MovimientoCaja } from '@/api/pos'
import { Aviso, Button, Campo, Cargando, Input, Select } from '@/components/ui'
import { AutorizacionModal } from '@/features/AutorizacionModal'
import { imprimirTirilla } from '@/features/imprimir'
import { construirTirillaMovimiento } from '@/hardware/tirillasCaja'
import { formatoCOP } from '@/lib/dinero'
import { comoAutorizacionRequerida, mensajeHumano, type AutorizacionRequerida } from '@/lib/errores'
import { useConfig } from '@/stores/config'
import { useSesion } from '@/stores/sesion'

const hora = (iso: string) => new Intl.DateTimeFormat('es-CO', { timeZone: 'America/Bogota', timeStyle: 'short', hour12: false }).format(new Date(iso))

export function MovimientosCaja() {
  const qc = useQueryClient()
  const sesion = useSesion((s) => s.sesion)
  const turno = useSesion((s) => s.turno)
  const ancho = useConfig((s) => s.impresora.ancho)
  const [tipo, setTipo] = useState<'ingreso' | 'retiro'>('retiro')
  const [valorTxt, setValorTxt] = useState('')
  const [motivo, setMotivo] = useState('')
  const [descripcion, setDescripcion] = useState('')
  const [requerida, setRequerida] = useState<AutorizacionRequerida | null>(null)
  const [ultimo, setUltimo] = useState<MovimientoCaja | null>(null)
  const [msgImp, setMsgImp] = useState<string | null>(null)

  const motivos = useQuery({ queryKey: ['motivos-caja'], queryFn: motivosCaja })
  const movimientos = useQuery({ queryKey: ['movimientos'], queryFn: listarMovimientos })
  const valor = Number(valorTxt.replace(/\D/g, '')) || 0
  const nombreMotivo = (codigo: string) => motivos.data?.find((m) => m.codigo === codigo)?.nombre ?? codigo

  async function imprimir(m: MovimientoCaja, autorizadoPor?: string | null) {
    setMsgImp(null)
    try {
      await imprimirTirilla(
        construirTirillaMovimiento(
          {
            movimiento: m,
            motivo: nombreMotivo(m.motivo_codigo),
            empresa: turno?.empresa_nombre ?? '',
            sede: turno?.sede_nombre ?? '',
            caja: turno?.caja_nombre ?? '',
            cajero: sesion?.empleado_nombre ?? '',
            autorizadoPor,
          },
          { ancho },
        ),
      )
    } catch (e) {
      setMsgImp(mensajeHumano(e))
    }
  }

  const registrar = useMutation({
    mutationFn: (autorizacionId?: string) =>
      registrarMovimiento({ tipo, valor, motivo_codigo: motivo, descripcion: descripcion.trim() || null, autorizacion_id: autorizacionId ?? null }),
    onSuccess: (m, autId) => {
      setRequerida(null)
      setUltimo(m)
      setValorTxt('')
      setDescripcion('')
      void qc.invalidateQueries({ queryKey: ['movimientos'] })
      void imprimir(m, autId ? 'Autorizado' : null)
    },
    onError: (e) => {
      const r = comoAutorizacionRequerida(e)
      if (r) setRequerida(r)
    },
  })

  function enviar(e: FormEvent) {
    e.preventDefault()
    if (valor > 0 && motivo && !registrar.isPending) registrar.mutate(undefined)
  }

  return (
    <main className="mx-auto flex w-full max-w-4xl flex-col gap-5 p-6" data-testid="pantalla-caja">
      <div>
        <h1 className="text-3xl font-bold">Movimientos de caja</h1>
        <p className="text-suave">Ingresos y retiros de efectivo del turno actual.</p>
      </div>
      <form onSubmit={enviar} className="flex flex-col gap-4 rounded-xl border-2 border-borde bg-superficie p-5">
        <div className="grid grid-cols-2 gap-2" role="tablist">
          {(['retiro', 'ingreso'] as const).map((t) => (
            <Button key={t} role="tab" aria-selected={tipo === t} variante={tipo === t ? 'primario' : 'secundario'} onClick={() => setTipo(t)} data-testid={`mov-tipo-${t}`}>
              {t === 'retiro' ? 'Retiro de efectivo' : 'Ingreso de efectivo'}
            </Button>
          ))}
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <Campo etiqueta="Valor">
            <Input
              inputMode="numeric"
              value={valor ? valor.toLocaleString('es-CO') : ''}
              onChange={(e) => setValorTxt(e.target.value)}
              className="text-right text-2xl font-bold num"
              aria-label="Valor del movimiento"
              data-testid="mov-valor"
            />
          </Campo>
          <Campo etiqueta="Motivo">
            <Select value={motivo} onChange={(e) => setMotivo(e.target.value)} aria-label="Motivo del movimiento" data-testid="mov-motivo">
              <option value="">Seleccione…</option>
              {(motivos.data ?? [])
                .filter((m) => m.tipo == null || m.tipo === tipo)
                .map((m) => (
                  <option key={m.codigo} value={m.codigo}>
                    {m.nombre}
                  </option>
                ))}
            </Select>
          </Campo>
        </div>
        <Campo etiqueta="Detalle (opcional)">
          <Input value={descripcion} onChange={(e) => setDescripcion(e.target.value)} maxLength={300} aria-label="Detalle" />
        </Campo>
        {registrar.isError && !requerida && <Aviso tipo="error">{mensajeHumano(registrar.error)}</Aviso>}
        <Button type="submit" variante="primario" tamano="grande" disabled={valor <= 0 || !motivo || registrar.isPending} data-testid="mov-registrar">
          Registrar {tipo === 'retiro' ? 'retiro' : 'ingreso'}
        </Button>
      </form>

      {ultimo && (
        <Aviso tipo="ok">
          <span data-testid="mov-ok">
            {ultimo.tipo === 'retiro' ? 'Retiro' : 'Ingreso'} de {formatoCOP(ultimo.valor)} registrado.
          </span>{' '}
          <Button variante="fantasma" onClick={() => void imprimir(ultimo)}>
            <Printer className="size-4" aria-hidden /> Reimprimir comprobante
          </Button>
        </Aviso>
      )}
      {msgImp && <Aviso tipo="error">{msgImp}</Aviso>}

      <section className="rounded-xl border-2 border-borde bg-superficie p-5">
        <h2 className="mb-2 text-xl font-bold">Movimientos del turno</h2>
        {movimientos.isPending ? (
          <Cargando />
        ) : (movimientos.data ?? []).length === 0 ? (
          <p className="text-suave">Sin movimientos.</p>
        ) : (
          <ul className="divide-y divide-borde" data-testid="mov-lista">
            {movimientos.data!.map((m) => (
              <li key={m.id} className="flex items-center justify-between py-2">
                <span>
                  {hora(m.created_at)} · {m.tipo === 'retiro' ? 'Retiro' : 'Ingreso'} · {nombreMotivo(m.motivo_codigo)}
                </span>
                <span className="font-bold num">{formatoCOP(m.valor)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <AutorizacionModal requerida={requerida} detalle={{ tipo, motivo }} onAutorizada={(id) => registrar.mutate(id)} onCancelar={() => setRequerida(null)} />
    </main>
  )
}
