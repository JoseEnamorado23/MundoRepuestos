// Estructura de la app: barra lateral en pantallas grandes; en el celular, barra superior + barra inferior con lo
// principal (Hoy, Aprobaciones, Ventas) y un menú «Más» con el resto.
import { Button, cn, Modal } from '@mundo/ui'
import { LogOut, Menu, Moon, Sun } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { notificar, pitido, sonidoActivo } from '@/lib/avisos'
import { useSolicitudesPendientes } from '@/lib/consultas'
import { menuPermitido, type ItemMenu } from '@/lib/menu'
import { useSesion } from '@/lib/sesion'
import { formatoCOP } from '@mundo/ui'

const TITULO = 'MundoRepuestos · Administración'

/** Vigilante global: avisa (sonido + notificación + título de la pestaña) cuando llega una solicitud nueva. */
function useVigilanteSolicitudes() {
  const { data } = useSolicitudesPendientes()
  const vistas = useRef<Set<string> | null>(null)
  const n = data?.total ?? 0

  useEffect(() => {
    if (!data) return
    const ids = data.items.map((s) => s.id)
    if (vistas.current === null) {
      vistas.current = new Set(ids) // lo que ya estaba al abrir no suena
      return
    }
    const nuevas = data.items.filter((s) => !vistas.current!.has(s.id))
    for (const id of ids) vistas.current.add(id)
    if (nuevas.length === 0) return
    if (sonidoActivo()) pitido()
    const s = nuevas[0]!
    notificar(
      nuevas.length > 1 ? `${nuevas.length} solicitudes nuevas` : 'Solicitud de aprobación',
      `${s.motivo}${s.monto ? ` · ${formatoCOP(s.monto)}` : ''}`,
      'solicitud-autorizacion',
    )
  }, [data])

  useEffect(() => {
    document.title = n > 0 ? `(${n}) ${TITULO}` : TITULO
    return () => {
      document.title = TITULO
    }
  }, [n])
  return n
}

function Enlace({ item, cuenta, compacto, onClick }: { item: ItemMenu; cuenta?: number; compacto?: boolean; onClick?: () => void }) {
  const Icono = item.icono
  return (
    <NavLink
      to={item.ruta}
      end={item.ruta === '/'}
      onClick={onClick}
      data-testid={`nav-${item.clave}`}
      className={({ isActive }) =>
        cn(
          'relative flex items-center gap-3 rounded-lg font-semibold',
          compacto ? 'min-h-14 flex-1 flex-col justify-center gap-0.5 px-1 text-xs' : 'min-h-11 px-3 text-base',
          isActive ? 'bg-marca text-marcatexto' : 'text-texto hover:bg-superficie2',
        )
      }
    >
      <Icono className={compacto ? 'size-6' : 'size-5'} aria-hidden />
      <span>{compacto && item.etiqueta === 'Aprobaciones' ? 'Aprobar' : item.etiqueta}</span>
      {!!cuenta && (
        <span
          className={cn(
            'rounded-full bg-error px-1.5 text-xs font-bold text-white',
            compacto ? 'absolute right-1 top-1' : 'ml-auto',
          )}
          data-testid="insignia-aprobaciones"
        >
          {cuenta}
        </span>
      )}
    </NavLink>
  )
}

function alternarTema() {
  const oscuro = document.documentElement.classList.toggle('dark')
  try {
    localStorage.setItem('mr.admin.tema', oscuro ? 'oscuro' : 'claro')
  } catch {
    /* sin almacenamiento */
  }
}

export function aplicarTemaGuardado() {
  let t: string | null = null
  try {
    t = localStorage.getItem('mr.admin.tema')
  } catch {
    /* sin almacenamiento */
  }
  const oscuro = t ? t === 'oscuro' : matchMedia('(prefers-color-scheme: dark)').matches
  document.documentElement.classList.toggle('dark', oscuro)
}

export function Layout() {
  const me = useSesion((s) => s.me)
  const salir = useSesion((s) => s.salir)
  const pendientes = useVigilanteSolicitudes()
  const [mas, setMas] = useState(false)
  const loc = useLocation()
  const menu = menuPermitido(me?.permisos)
  const principales = menu.filter((m) => m.principal)
  const cuentaDe = (m: ItemMenu) => (m.clave === 'aprobaciones' ? pendientes : undefined)
  const oscuro = document.documentElement.classList.contains('dark')

  useEffect(() => setMas(false), [loc.pathname])

  const usuario = me ? `${me.empleado.nombres} ${me.empleado.apellidos}` : ''

  return (
    <div className="flex min-h-full flex-col lg:flex-row">
      {/* barra lateral (escritorio) */}
      <aside className="hidden w-64 shrink-0 flex-col border-r-2 border-borde bg-superficie lg:flex" aria-label="Menú principal">
        <div className="px-4 py-4 text-xl font-extrabold tracking-tight">
          Mundo<span className="text-marca">Repuestos</span>
          <div className="text-xs font-semibold text-suave">Administración</div>
        </div>
        <nav className="flex flex-1 flex-col gap-1 px-2" aria-label="Secciones">
          {menu.map((m) => (
            <Enlace key={m.clave} item={m} cuenta={cuentaDe(m)} />
          ))}
        </nav>
        <div className="flex flex-col gap-2 border-t-2 border-borde p-3">
          <p className="truncate text-sm font-semibold" data-testid="usuario-actual">{usuario}</p>
          <div className="flex gap-2">
            <Button tamano="icono" aria-label={oscuro ? 'Tema claro' : 'Tema oscuro'} onClick={() => { alternarTema(); setMas((x) => x) }}>
              {oscuro ? <Sun className="size-5" /> : <Moon className="size-5" />}
            </Button>
            <Button className="flex-1" onClick={() => void salir()} data-testid="cerrar-sesion">
              <LogOut className="size-5" aria-hidden /> Salir
            </Button>
          </div>
        </div>
      </aside>

      {/* barra superior (celular) */}
      <header className="sticky top-0 z-30 flex items-center justify-between border-b-2 border-borde bg-superficie px-4 py-2 lg:hidden">
        <span className="text-lg font-extrabold tracking-tight">
          Mundo<span className="text-marca">Repuestos</span>
        </span>
        <Button tamano="icono" variante="fantasma" aria-label="Menú" onClick={() => setMas(true)} data-testid="abrir-menu">
          <Menu className="size-6" />
        </Button>
      </header>

      <main className="min-w-0 flex-1 pb-24 lg:pb-0">
        <Outlet />
      </main>

      {/* barra inferior (celular) */}
      <nav className="pie-seguro fixed inset-x-0 bottom-0 z-30 flex gap-1 border-t-2 border-borde bg-superficie px-2 pt-1 lg:hidden" aria-label="Accesos rápidos">
        {principales.map((m) => (
          <Enlace key={m.clave} item={m} cuenta={cuentaDe(m)} compacto />
        ))}
        <button
          type="button"
          onClick={() => setMas(true)}
          className="flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 rounded-lg px-1 text-xs font-semibold text-texto hover:bg-superficie2"
        >
          <Menu className="size-6" aria-hidden />
          Más
        </button>
      </nav>

      <Modal abierto={mas} onCerrar={() => setMas(false)} titulo="Menú" descripcion={usuario} ancho="sm">
        <nav className="flex flex-col gap-1" aria-label="Todas las secciones">
          {menu.map((m) => (
            <Enlace key={m.clave} item={m} cuenta={cuentaDe(m)} onClick={() => setMas(false)} />
          ))}
        </nav>
        <div className="mt-4 flex gap-2">
          <Button onClick={() => { alternarTema(); setMas(false) }}>{oscuro ? <Sun className="size-5" /> : <Moon className="size-5" />} Tema</Button>
          <Button className="flex-1" variante="peligro" onClick={() => void salir()} data-testid="cerrar-sesion-movil">
            <LogOut className="size-5" aria-hidden /> Cerrar sesión
          </Button>
        </div>
      </Modal>
    </div>
  )
}
