import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Banknote, CircleAlert, DoorClosed, History, Moon, Power, Printer, Receipt, Settings, Sun, Undo2, UserRoundCog, Wifi, WifiOff } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { estadoFiscal } from '@/api/pos'
import { Button, Modal } from '@/components/ui'
import { ModalAdmin } from '@/features/AccesoAdmin'
import { SuspenderDialog } from '@/features/Espera'
import { salirDeLaApp } from '@/kiosko'
import { useCarrito } from '@/stores/carrito'
import { imprimirVenta } from '@/features/imprimir'
import { useSalud } from '@/hooks'
import { mensajeHumano } from '@/lib/errores'
import { cn } from '@/lib/utils'
import { useConfig } from '@/stores/config'
import { usePendientesFE } from '@/stores/pendientesFE'
import { useSesion } from '@/stores/sesion'
import { enTauri } from '@/storage/almacenamiento'

function Pastilla({ ok, aviso, icono, children, ...p }: { ok?: boolean; aviso?: boolean; icono: React.ReactNode; children: React.ReactNode } & React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      {...p}
      className={cn(
        'flex min-h-9 items-center gap-1.5 rounded-full border-2 px-3 text-sm font-semibold',
        ok ? 'border-ok text-ok' : aviso ? 'border-aviso text-aviso' : 'border-error text-error',
      )}
    >
      {icono}
      {children}
    </div>
  )
}

/** Facturas que salieron como comprobante provisional: cuando la DIAN las acepta, se avisa y se imprime la FE. */
function FePorReimprimir() {
  const ids = usePendientesFE((s) => s.ids)
  const quitar = usePendientesFE((s) => s.quitar)
  const activo = useSesion((s) => !!s.sesion)
  const [imprimiendo, setImprimiendo] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const qc = useQueryClient()
  const { data } = useQuery({
    queryKey: ['fe-pendientes', ids],
    queryFn: async () => Promise.all(ids.map(async (id) => ({ id, e: await estadoFiscal(id).catch(() => null) }))),
    enabled: ids.length > 0 && activo,
    refetchInterval: 10_000,
  })
  if (!ids.length) return null
  const listas = (data ?? []).filter((x) => x.e?.definitivo).map((x) => x.id)
  async function imprimirListas() {
    setImprimiendo(true)
    setError(null)
    try {
      for (const id of listas) {
        await imprimirVenta(id)
        quitar(id)
      }
      void qc.invalidateQueries({ queryKey: ['fe-pendientes'] })
    } catch (e) {
      setError(mensajeHumano(e))
    } finally {
      setImprimiendo(false)
    }
  }
  return (
    <div className="flex items-center gap-2" data-testid="fe-pendientes">
      <Pastilla aviso icono={<Receipt className="size-4" aria-hidden />}>
        {ids.length} FE por reimprimir{listas.length ? ` · ${listas.length} lista(s)` : ''}
      </Pastilla>
      {listas.length > 0 && (
        <Button variante="primario" onClick={imprimirListas} disabled={imprimiendo}>
          <Printer className="size-4" aria-hidden /> Imprimir FE
        </Button>
      )}
      {error && <span className="text-sm text-error">{error}</span>}
    </div>
  )
}

export function BarraEstado() {
  const { data: salud, isError, isPending } = useSalud()
  const sesion = useSesion((s) => s.sesion)
  const cerrar = useSesion((s) => s.cerrar)
  const tema = useConfig((s) => s.tema)
  const actualizar = useConfig((s) => s.actualizar)
  const puedeAjustar = useSesion((s) => s.tiene('admin.configuracion'))
  const conectado = !!salud && !isError
  const f = salud?.fiscal
  const fiscalOk = !!f && f.worker_activo && !(f.rechazados ?? 0)
  const oscuro = document.documentElement.classList.contains('dark')
  const kiosko = useConfig((c) => c.kiosko)
  const puedeCobrar = useSesion((st) => st.tiene('cajas.turno.abrir'))
  const hayCarrito = useCarrito((c) => c.lineas.length > 0)
  const navegar = useNavigate()
  const [confirmarSalida, setConfirmarSalida] = useState(false)
  const [suspender, setSuspender] = useState(false)
  const [saliendo, setSaliendo] = useState(false)

  /** Cambio rápido de usuario: vuelve al PIN SIN cerrar el turno (sigue abierto en el servidor). */
  function cambiarUsuario() {
    if (hayCarrito) setConfirmarSalida(true)
    else {
      cerrar()
      navegar('/pin')
    }
  }

  return (
    <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b-2 border-borde bg-superficie px-4 py-2">
      <Link to="/" className="text-xl font-extrabold tracking-tight">
        Mundo<span className="text-marca">Repuestos</span>
        <span className="ml-2 text-sm font-semibold text-suave">POS</span>
      </Link>
      <div className="flex flex-1 flex-wrap items-center gap-2">
        <Pastilla
          data-testid="estado-conexion"
          ok={conectado}
          aviso={isPending}
          icono={conectado ? <Wifi className="size-4" aria-hidden /> : <WifiOff className="size-4" aria-hidden />}
        >
          {isPending ? 'Conectando…' : conectado ? 'Servidor conectado' : 'Sin conexión con el servidor'}
        </Pastilla>
        {conectado && (
          <Pastilla
            data-testid="estado-fiscal"
            ok={fiscalOk}
            aviso={!!f && (!f.worker_activo || (f.pendientes ?? 0) > 0) && !(f.rechazados ?? 0)}
            icono={<CircleAlert className="size-4" aria-hidden />}
          >
            {f
              ? `Fiscal: ${f.worker_activo ? 'activo' : 'detenido'} · ${f.pendientes ?? 0} pendientes · ${f.rechazados ?? 0} rechazados`
              : 'Fiscal: sin datos'}
          </Pastilla>
        )}
        <FePorReimprimir />
        {sesion && (
          <nav className="flex flex-wrap items-center gap-1" aria-label="Secciones">
            <Button variante="fantasma" asChild>
              <Link to="/venta" data-testid="nav-venta">Venta</Link>
            </Button>
            {puedeCobrar && (
              <>
                <Button variante="fantasma" asChild>
                  <Link to="/devoluciones" data-testid="nav-devoluciones"><Undo2 className="size-4" aria-hidden /> Devoluciones</Link>
                </Button>
                <Button variante="fantasma" asChild>
                  <Link to="/historial" data-testid="nav-historial"><History className="size-4" aria-hidden /> Historial</Link>
                </Button>
                <Button variante="fantasma" asChild>
                  <Link to="/caja" data-testid="nav-caja"><Banknote className="size-4" aria-hidden /> Caja</Link>
                </Button>
                <Button variante="fantasma" asChild>
                  <Link to="/cierre" data-testid="nav-cierre"><DoorClosed className="size-4" aria-hidden /> Cerrar turno</Link>
                </Button>
              </>
            )}
          </nav>
        )}
      </div>
      <div className="flex items-center gap-2">
        {sesion && <span className="hidden text-sm text-suave sm:inline">{sesion.empleado_nombre}</span>}
        {sesion && puedeAjustar && (
          <Button variante="fantasma" tamano="icono" asChild aria-label="Ajustes">
            <Link to="/ajustes">
              <Settings className="size-5" />
            </Link>
          </Button>
        )}
        <Button
          variante="fantasma"
          tamano="icono"
          aria-label={oscuro ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro'}
          onClick={() => actualizar({ tema: oscuro ? 'claro' : 'oscuro' })}
          data-tema={tema}
        >
          {oscuro ? <Sun className="size-5" /> : <Moon className="size-5" />}
        </Button>
        {sesion && (
          <Button variante="secundario" onClick={cambiarUsuario} data-testid="cambiar-usuario">
            <UserRoundCog className="size-4" aria-hidden /> Cambiar usuario
          </Button>
        )}
        {sesion && (
          <Button variante="secundario" onClick={cambiarUsuario} data-testid="cerrar-sesion">
            <Power className="size-4" aria-hidden /> Cerrar sesión
          </Button>
        )}
        {kiosko && enTauri() && (
          <Button variante="fantasma" onClick={() => setSaliendo(true)} aria-label="Salir de la aplicación" data-testid="salir-app">
            <Power className="size-4" aria-hidden /> Salir
          </Button>
        )}
      </div>
      {!enTauri() && (
        <p className="basis-full text-xs font-semibold text-aviso" data-testid="aviso-navegador">
          Modo navegador — solo desarrollo y demostración: el token del dispositivo se guarda en localStorage y la impresora es una vista previa.
        </p>
      )}
      <Modal abierto={confirmarSalida} onCerrar={() => setConfirmarSalida(false)} titulo="Hay una venta en curso" descripcion="Antes de salir, suspenda el carrito para no perderlo o descártelo." ancho="sm">
        <div className="flex flex-col gap-3">
          <Button
            variante="primario"
            onClick={() => {
              setConfirmarSalida(false)
              setSuspender(true)
            }}
            data-testid="salida-suspender"
          >
            Suspender la venta
          </Button>
          <Button
            onClick={() => {
              useCarrito.getState().vaciar()
              setConfirmarSalida(false)
              cerrar()
              navegar('/pin')
            }}
            data-testid="salida-descartar"
          >
            Descartar el carrito
          </Button>
          <Button variante="fantasma" onClick={() => setConfirmarSalida(false)}>
            Cancelar
          </Button>
        </div>
      </Modal>
      <SuspenderDialog
        abierto={suspender}
        onCerrar={() => {
          setSuspender(false)
          if (!useCarrito.getState().lineas.length) {
            cerrar()
            navegar('/pin')
          }
        }}
        enviarACaja={!puedeCobrar}
      />
      <ModalAdmin abierto={saliendo} titulo="Salir de la aplicación" onCancelar={() => setSaliendo(false)} onConcedido={() => void salirDeLaApp()} />
    </header>
  )
}
