import type { ReactElement } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { WifiOff } from 'lucide-react'
import { BarraEstado } from '@/components/BarraEstado'
import { CajonSimulado, VistaPreviaModal } from '@/components/VistaTirilla'
import { Cargando } from '@/components/ui'
import { RequiereAdmin } from '@/features/AccesoAdmin'
import { Ajustes } from '@/features/Ajustes'
import { AperturaTurno } from '@/features/AperturaTurno'
import { CierreTurno } from '@/features/CierreTurno'
import { Configuracion } from '@/features/Configuracion'
import { Devoluciones } from '@/features/Devoluciones'
import { Avisos, VigilanteEspera } from '@/features/Espera'
import { Historial } from '@/features/Historial'
import { MovimientosCaja } from '@/features/MovimientosCaja'
import { Pin } from '@/features/Pin'
import { Venta } from '@/features/Venta'
import { useInactividad, useSalud } from '@/hooks'
import { estaConfigurado, useConfig } from '@/stores/config'
import { useSesion } from '@/stores/sesion'

type Ruta = 'config' | 'pin' | 'turno' | 'venta' | 'ajustes' | 'caja'

export function App() {
  const configurado = useConfig(estaConfigurado)
  const inactividadMin = useConfig((s) => s.inactividadMin)
  const sesion = useSesion((s) => s.sesion)
  const turno = useSesion((s) => s.turno)
  const turnoCargando = useSesion((s) => s.turnoCargando)
  const puedeCobrar = useSesion((s) => s.tiene('pos.cobrar'))
  const { data: salud, isError, isPending } = useSalud()
  const sinConexion = configurado && !isPending && (isError || !salud)

  useInactividad(inactividadMin, !!sesion)

  /**
   * Reglas de acceso: sin configurar → /config (libre); ya configurado → /config y /ajustes piden administrador
   * (RequiereAdmin); sin sesión → /pin; sin turno → /turno; las pantallas de caja exigen poder cobrar (turno propio).
   */
  const guardia = (ruta: Ruta, el: ReactElement): ReactElement => {
    if (ruta === 'config') return <RequiereAdmin>{el}</RequiereAdmin>
    if (!configurado) return <Navigate to="/config" replace />
    if (ruta === 'ajustes') return <RequiereAdmin>{el}</RequiereAdmin>
    if (ruta === 'pin') return sesion ? <Navigate to="/" replace /> : el
    if (!sesion) return <Navigate to="/pin" replace />
    if (turnoCargando) return <Cargando texto="Consultando el turno…" />
    if (ruta === 'turno') return !puedeCobrar || turno ? <Navigate to="/venta" replace /> : el
    if (ruta === 'venta') return puedeCobrar && !turno ? <Navigate to="/turno" replace /> : el
    if (ruta === 'caja') return !puedeCobrar ? <Navigate to="/venta" replace /> : !turno ? <Navigate to="/turno" replace /> : el
    return el
  }
  const inicio = !configurado ? '/config' : !sesion ? '/pin' : puedeCobrar && !turno ? '/turno' : '/venta'

  return (
    <div className="flex h-full flex-col">
      {configurado && <BarraEstado />}
      {sinConexion && (
        <div role="alert" data-testid="banner-sin-conexion" className="flex items-center gap-2 bg-error px-4 py-2 text-lg font-bold text-white">
          <WifiOff className="size-5" aria-hidden />
          Sin conexión con el servidor. El carrito se conserva en este equipo; no se confirma ninguna venta hasta que vuelva la conexión.
        </div>
      )}
      <div className="flex min-h-0 flex-1 flex-col overflow-auto">
        <Routes>
          {/* Mientras se consulta el turno la URL se queda en «/»: pasar un instante por /turno aunque haya turno abierto
              hacía parpadear «Abrir turno» y confundía a quien (o lo que) mirara la ruta. */}
          <Route
            path="/"
            element={sesion && turnoCargando ? <Cargando texto="Consultando el turno…" /> : <Navigate to={inicio} replace />}
          />
          <Route path="/config" element={guardia('config', <Configuracion />)} />
          <Route path="/pin" element={guardia('pin', <Pin />)} />
          <Route path="/turno" element={guardia('turno', <AperturaTurno />)} />
          <Route path="/venta" element={guardia('venta', <Venta />)} />
          <Route path="/devoluciones" element={guardia('caja', <Devoluciones />)} />
          <Route path="/historial" element={guardia('caja', <Historial />)} />
          <Route path="/caja" element={guardia('caja', <MovimientosCaja />)} />
          <Route path="/cierre" element={guardia('caja', <CierreTurno />)} />
          <Route path="/ajustes" element={guardia('ajustes', <Ajustes />)} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </div>
      <VigilanteEspera />
      <Avisos />
      <VistaPreviaModal />
      <CajonSimulado />
    </div>
  )
}
