// Regresión del e2e intermitente «sin-conexion»: tras el PIN, la pantalla final (Abrir turno / Venta) se montaba, se
// DESMONTABA un instante (el `navegar('/')` de Pin pasaba por «/» → Navigate) y se volvía a montar. Un E2E que miraba
// justo en ese hueco veía «sin contenido». La prueba es determinista: controla cuándo responde cada petición y exige
// que, una vez montada la pantalla final, no se vuelva a desmontar.
import { act, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const registro = vi.hoisted(() => ({
  montajes: 0,
  desmontajes: 0,
  resolverTurno: null as null | ((t: unknown) => void),
  rutas: [] as string[],
}))

vi.mock('@/api/pos', () => ({
  loginPin: vi.fn(async () => ({ token: 't', empleado_nombre: 'Cajera', permisos: ['pos.cobrar', 'pos.vender'] })),
  turnoActual: vi.fn(() => new Promise((res) => (registro.resolverTurno = res))),
  abrirTurno: vi.fn(),
}))
vi.mock('@/components/BarraEstado', () => ({ BarraEstado: () => null }))
vi.mock('@/components/VistaTirilla', () => ({ CajonSimulado: () => null, VistaPreviaModal: () => null }))
vi.mock('@/features/Espera', () => ({ Avisos: () => null, VigilanteEspera: () => null }))
vi.mock('@/features/AccesoAdmin', () => ({ RequiereAdmin: ({ children }: { children: unknown }) => children }))
vi.mock('@/hooks', async (orig) => ({
  ...(await orig<typeof import('@/hooks')>()),
  useSalud: () => ({ data: { status: 'ok' }, isError: false, isPending: false }),
  useInactividad: () => {},
}))
vi.mock('@/features/AperturaTurno', () => ({
  AperturaTurno: () => {
    useEffect(() => {
      registro.montajes++
      return () => void registro.desmontajes++
    }, [])
    return <div data-testid="turno-base">Abrir turno</div>
  },
}))
vi.mock('@/features/Ajustes', () => ({ Ajustes: () => <div>Ajustes</div> }))
vi.mock('@/features/CierreTurno', () => ({ CierreTurno: () => <div>Cierre</div> }))
vi.mock('@/features/Configuracion', () => ({ Configuracion: () => <div>Config</div> }))
vi.mock('@/features/Devoluciones', () => ({ Devoluciones: () => <div>Devoluciones</div> }))
vi.mock('@/features/Historial', () => ({ Historial: () => <div>Historial</div> }))
vi.mock('@/features/MovimientosCaja', () => ({ MovimientosCaja: () => <div>Caja</div> }))
vi.mock('@/features/Venta', () => ({ Venta: () => <div data-testid="buscador">Venta</div> }))

import { App } from '@/App'
import { useConfig } from '@/stores/config'
import { useSesion } from '@/stores/sesion'

let raiz: Root
let contenedor: HTMLElement

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  registro.montajes = registro.desmontajes = 0
  registro.rutas = []
  registro.resolverTurno = null
  useSesion.setState({ sesion: null, turno: null, turnoCargando: false, aviso: null })
  useConfig.setState({ servidorUrl: 'http://x', tokenDispositivo: 't' })
  contenedor = document.createElement('div')
  document.body.appendChild(contenedor)
  raiz = createRoot(contenedor)
})
afterEach(() => {
  act(() => raiz.unmount())
  contenedor.remove()
})

function Sonda() {
  const { pathname } = useLocation()
  registro.rutas.push(pathname)
  return null
}

async function entrarConPin() {
  const queryClient = new QueryClient()
  act(() =>
    raiz.render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/pin']}>
          <Sonda />
          <App />
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  )
  for (const tecla of '123456') act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: tecla })))
  act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })))
  await esperarPendiente()
}

async function esperarPendiente() {
  for (let i = 0; i < 20 && !registro.resolverTurno; i++) await act(async () => void (await Promise.resolve()))
}

describe('entrada por PIN', () => {
  it('sin turno abierto: «Abrir turno» se monta UNA vez y no parpadea al terminar el login', async () => {
    await entrarConPin()
    expect(registro.resolverTurno, 'el login debe pedir el turno actual').toBeTruthy()
    expect(contenedor.textContent).toContain('Consultando el turno')

    await act(async () => registro.resolverTurno!(null))
    await act(async () => void (await new Promise((r) => setTimeout(r, 20))))

    expect(useSesion.getState().sesion).toBeTruthy()
    expect(contenedor.querySelector('[data-testid="turno-base"]')).toBeTruthy()
    expect(registro.montajes).toBe(1)
    expect(registro.desmontajes, 'la pantalla final no debe desmontarse tras mostrarse').toBe(0)
  })

  it('con turno abierto: la URL nunca pasa por /turno mientras se consulta (iría directo a /venta)', async () => {
    await entrarConPin()
    expect(contenedor.textContent).toContain('Consultando el turno')
    expect(registro.rutas, 'esperando el turno la ruta no debe ser /turno').not.toContain('/turno')

    await act(async () => registro.resolverTurno!({ id: 't1', estado: 'abierto' }))
    await act(async () => void (await new Promise((r) => setTimeout(r, 20))))

    expect(contenedor.querySelector('[data-testid="buscador"]')).toBeTruthy()
    expect(registro.rutas).not.toContain('/turno')
    expect(registro.rutas.at(-1)).toBe('/venta')
    expect(registro.montajes).toBe(0) // AperturaTurno no se montó nunca
  })
})

