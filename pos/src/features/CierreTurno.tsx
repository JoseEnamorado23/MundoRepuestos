// Cierre de turno con conteo ciego: primero se declara lo contado (efectivo con contador de billetes y monedas
// opcional; otros medios como total declarado) y SOLO después se muestra esperado vs contado y la diferencia.
import { useMutation, useQuery } from '@tanstack/react-query'
import { Printer } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { cerrarTurno, mediosUsados, type InformeCierre } from '@/api/pos'
import { Aviso, Button, Campo, Input, Modal } from '@/components/ui'
import { imprimirTirilla } from '@/features/imprimir'
import { construirTirillaCierre } from '@/hardware/tirillasCaja'
import { DENOMINACIONES, fijarPiezas, subtotalDenominacion, totalConteo, totalPiezas, type Conteo } from '@/lib/denominaciones'
import { aNumero, formatoCOP } from '@/lib/dinero'
import { mensajeHumano } from '@/lib/errores'
import { useConfig } from '@/stores/config'
import { useSesion } from '@/stores/sesion'

const OTROS_MEDIOS = [
  { codigo: '48', nombre: 'Tarjeta crédito' },
  { codigo: '49', nombre: 'Tarjeta débito' },
  { codigo: '47', nombre: 'Transferencia / QR' },
]
const soloNumero = (t: string) => Number(t.replace(/\D/g, '')) || 0

export function CierreTurno() {
  const navegar = useNavigate()
  const fijarTurno = useSesion((s) => s.fijarTurno)
  const ancho = useConfig((s) => s.impresora.ancho)
  const [usarContador, setUsarContador] = useState(false)
  const [conteo, setConteo] = useState<Conteo>({})
  const [efectivoTxt, setEfectivoTxt] = useState('')
  const [otros, setOtros] = useState<Record<string, string>>({})
  const [observaciones, setObservaciones] = useState('')
  const [confirmando, setConfirmando] = useState(false)
  const [informe, setInforme] = useState<InformeCierre | null>(null)
  const [msgImp, setMsgImp] = useState<string | null>(null)

  // Los medios con movimientos en el turno son OBLIGATORIOS (se sabe que hubo, no cuánto); el resto es opcional.
  const usados = useQuery({ queryKey: ['medios-usados'], queryFn: mediosUsados, gcTime: 0, retry: false })
  const requeridos = (usados.data ?? []).filter((m) => m.codigo !== '10').map((m) => ({ codigo: m.codigo, nombre: m.nombre ?? m.codigo }))
  const opcionales = OTROS_MEDIOS.filter((m) => !requeridos.some((r) => r.codigo === m.codigo))
  const todos = [...requeridos, ...opcionales]
  const faltan = requeridos.filter((m) => !otros[m.codigo])

  const efectivo = usarContador ? totalConteo(conteo) : soloNumero(efectivoTxt)
  const otrosDeclarados = todos.filter((m) => otros[m.codigo]).map((m) => ({ medio_pago_codigo: m.codigo, valor_contado: soloNumero(otros[m.codigo]!) }))

  const cerrar = useMutation({
    mutationFn: () => cerrarTurno([{ medio_pago_codigo: '10', valor_contado: efectivo }, ...otrosDeclarados], observaciones.trim() || undefined),
    onSuccess: (inf) => {
      setConfirmando(false)
      setInforme(inf)
      void imprimir(inf)
    },
    onError: () => setConfirmando(false),
  })

  async function imprimir(inf: InformeCierre) {
    setMsgImp(null)
    try {
      await imprimirTirilla(construirTirillaCierre(inf, { ancho }))
    } catch (e) {
      setMsgImp(mensajeHumano(e))
    }
  }

  if (informe) {
    const dif = aNumero(informe.diferencia_total)
    return (
      <main className="mx-auto flex w-full max-w-3xl flex-col gap-4 p-6" data-testid="cierre-resultado">
        <h1 className="text-3xl font-bold">Turno cerrado</h1>
        <p className="text-suave">
          {informe.caja.nombre} · {informe.resumen.num_ventas} ventas por {formatoCOP(informe.resumen.total_ventas)} · {informe.resumen.num_devoluciones} devoluciones por{' '}
          {formatoCOP(informe.resumen.total_devoluciones)}
        </p>
        <table className="w-full text-left">
          <thead className="text-sm text-suave">
            <tr>
              <th>Medio</th>
              <th className="text-right">Esperado</th>
              <th className="text-right">Contado</th>
              <th className="text-right">Diferencia</th>
            </tr>
          </thead>
          <tbody>
            {informe.arqueos.map((a) => (
              <tr key={a.medio_pago_codigo} className="border-t border-borde" data-testid="cierre-arqueo">
                <td className="py-2">{a.medio_pago ?? a.medio_pago_codigo}</td>
                <td className="text-right num">{formatoCOP(a.esperado)}</td>
                <td className="text-right num">{formatoCOP(a.contado)}</td>
                <td className={`text-right font-bold num ${aNumero(a.diferencia) !== 0 ? 'text-error' : 'text-ok'}`}>{formatoCOP(a.diferencia)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className={`text-2xl font-extrabold num ${dif !== 0 ? 'text-error' : 'text-ok'}`} data-testid="cierre-diferencia">
          Diferencia total: {formatoCOP(informe.diferencia_total)}
        </p>
        {informe.revision_posterior && (
          <Aviso tipo="aviso">
            <span data-testid="cierre-revision">La diferencia quedó en revisión posterior: un supervisor la revisará. No se bloquea el cierre.</span>
          </Aviso>
        )}
        {msgImp && <Aviso tipo="error">{msgImp}</Aviso>}
        <div className="flex gap-3">
          <Button onClick={() => void imprimir(informe)} data-testid="cierre-imprimir">
            <Printer className="size-5" aria-hidden /> Reimprimir informe
          </Button>
          <Button
            variante="primario"
            onClick={() => {
              fijarTurno(null)
              navegar('/turno')
            }}
            data-testid="cierre-terminar"
          >
            Terminar
          </Button>
        </div>
      </main>
    )
  }

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-5 p-6" data-testid="pantalla-cierre">
      <div>
        <h1 className="text-3xl font-bold">Cerrar turno</h1>
        <p className="text-suave">Cuente lo que hay en caja y decláralo. El sistema no muestra lo esperado hasta que usted declare.</p>
      </div>

      <section className="flex flex-col gap-3 rounded-xl border-2 border-borde bg-superficie p-5">
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-bold">Efectivo</h2>
          <label className="flex items-center gap-2 text-base">
            <input type="checkbox" checked={usarContador} onChange={(e) => setUsarContador(e.target.checked)} className="size-5" data-testid="cierre-usar-contador" />
            Contar billetes y monedas
          </label>
        </div>
        {usarContador ? (
          <div className="grid gap-2 sm:grid-cols-2" data-testid="cierre-contador">
            {DENOMINACIONES.map((d) => (
              <div key={d.valor} className="flex items-center gap-2">
                <span className="w-28 font-semibold num">{formatoCOP(d.valor)}</span>
                <Input
                  inputMode="numeric"
                  className="w-24 text-right num"
                  value={conteo[d.valor] ? String(conteo[d.valor]) : ''}
                  onChange={(e) => setConteo(fijarPiezas(conteo, d.valor, soloNumero(e.target.value)))}
                  aria-label={`Piezas de ${d.valor}`}
                  data-testid={`den-${d.valor}`}
                />
                <span className="flex-1 text-right text-suave num">{formatoCOP(subtotalDenominacion(conteo, d.valor))}</span>
              </div>
            ))}
            <p className="col-span-full text-right text-suave">{totalPiezas(conteo)} piezas</p>
          </div>
        ) : (
          <Input
            inputMode="numeric"
            value={efectivoTxt ? soloNumero(efectivoTxt).toLocaleString('es-CO') : ''}
            onChange={(e) => setEfectivoTxt(e.target.value)}
            className="h-14 text-right text-3xl font-bold num"
            aria-label="Efectivo contado"
            data-testid="cierre-efectivo"
          />
        )}
        <p className="text-right text-2xl font-bold num" data-testid="cierre-total-efectivo">
          Total efectivo: {formatoCOP(efectivo)}
        </p>
      </section>

      <section className="grid gap-4 rounded-xl border-2 border-borde bg-superficie p-5 md:grid-cols-3">
        <h2 className="col-span-full text-xl font-bold">Otros medios (total declarado según sus voucher/reportes)</h2>
        {requeridos.length > 0 && (
          <p className="col-span-full text-suave" data-testid="cierre-medios-obligatorios">
            En este turno hubo pagos con {requeridos.map((m) => m.nombre).join(', ')}: declare el total de cada uno (si no hay nada, escriba 0).
          </p>
        )}
        {usados.isError && <Aviso tipo="aviso">No se pudo consultar los medios usados en el turno; declare todos los que correspondan.</Aviso>}
        {todos.map((m) => (
          <Campo key={m.codigo} etiqueta={requeridos.some((r) => r.codigo === m.codigo) ? `${m.nombre} (obligatorio)` : m.nombre}>
            <Input
              inputMode="numeric"
              className="text-right num"
              value={otros[m.codigo] ? soloNumero(otros[m.codigo]!).toLocaleString('es-CO') : ''}
              onChange={(e) => setOtros({ ...otros, [m.codigo]: e.target.value })}
              aria-label={`Total ${m.nombre}`}
              data-testid={`cierre-medio-${m.codigo}`}
            />
          </Campo>
        ))}
      </section>

      <Campo etiqueta="Observaciones (opcional)">
        <Input value={observaciones} onChange={(e) => setObservaciones(e.target.value)} maxLength={300} />
      </Campo>
      {cerrar.isError && <Aviso tipo="error">{mensajeHumano(cerrar.error)}</Aviso>}
      {faltan.length > 0 && (
        <Aviso tipo="aviso">
          <span data-testid="cierre-faltan">Falta declarar: {faltan.map((m) => m.nombre).join(', ')}.</span>
        </Aviso>
      )}
      <Button variante="primario" tamano="grande" disabled={usados.isPending || faltan.length > 0} onClick={() => setConfirmando(true)} data-testid="cierre-declarar">
        Declarar y cerrar turno
      </Button>

      <Modal abierto={confirmando} onCerrar={() => setConfirmando(false)} titulo="¿Cerrar el turno?" descripcion="Después de cerrar no podrá vender en este turno." ancho="sm">
        <div className="flex flex-col gap-3">
          <p>
            Efectivo declarado: <b className="num">{formatoCOP(efectivo)}</b>
          </p>
          {otrosDeclarados.map((o) => (
            <p key={o.medio_pago_codigo}>
              {todos.find((m) => m.codigo === o.medio_pago_codigo)?.nombre}: <b className="num">{formatoCOP(o.valor_contado)}</b>
            </p>
          ))}
          <div className="flex justify-end gap-3">
            <Button onClick={() => setConfirmando(false)}>Volver</Button>
            <Button variante="primario" disabled={cerrar.isPending} onClick={() => cerrar.mutate()} data-testid="cierre-confirmar">
              Confirmar cierre
            </Button>
          </div>
        </div>
      </Modal>
    </main>
  )
}
