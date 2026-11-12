import { Cargando } from '@mundo/ui'
import { lazy, Suspense, type ReactNode } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { Layout } from '@/componentes/Layout'
import { MENU, puede, rutaInicial } from '@/lib/menu'
import { useSesion } from '@/lib/sesion'
import { Login } from '@/paginas/Login'

const Hoy = lazy(() => import('@/paginas/Hoy'))
const Aprobaciones = lazy(() => import('@/paginas/Aprobaciones'))
const Ventas = lazy(() => import('@/paginas/Ventas'))
const Catalogo = lazy(() => import('@/paginas/Catalogo'))
const Inventario = lazy(() => import('@/paginas/Inventario'))
const Facturacion = lazy(() => import('@/paginas/Facturacion'))
const Reportes = lazy(() => import('@/paginas/Reportes'))
const Administracion = lazy(() => import('@/paginas/Administracion'))

const PAGINAS: Record<string, ReactNode> = {
  hoy: <Hoy />,
  aprobaciones: <Aprobaciones />,
  ventas: <Ventas />,
  catalogo: <Catalogo />,
  inventario: <Inventario />,
  facturacion: <Facturacion />,
  reportes: <Reportes />,
  admin: <Administracion />,
}

function SinAcceso() {
  const salir = useSesion((s) => s.salir)
  return (
    <div className="mx-auto max-w-md p-8 text-center" data-testid="sin-acceso">
      <h1 className="text-2xl font-bold">Sin acceso</h1>
      <p className="mt-2 text-suave">Tu usuario no tiene permisos para ninguna sección de la administración.</p>
      <button className="mt-4 underline" onClick={() => void salir()}>
        Cerrar sesión
      </button>
    </div>
  )
}

function Rutas() {
  const permisos = useSesion((s) => s.me?.permisos)
  return (
    <Routes>
      <Route element={<Layout />}>
        {MENU.filter((m) => puede(permisos, m.permisos)).map((m) => (
          <Route
            key={m.clave}
            path={m.ruta === '/' ? '/' : `${m.ruta}/*`}
            element={<Suspense fallback={<div className="p-8 text-center"><Cargando /></div>}>{PAGINAS[m.clave]}</Suspense>}
          />
        ))}
        <Route path="/sin-acceso" element={<SinAcceso />} />
        <Route path="*" element={<Navigate to={rutaInicial(permisos)} replace />} />
      </Route>
    </Routes>
  )
}

export default function App() {
  const estado = useSesion((s) => s.estado)
  if (estado === 'iniciando') return <div className="p-10 text-center"><Cargando texto="Cargando…" /></div>
  if (estado === 'anonimo') return <Login />
  return (
    <BrowserRouter basename="/admin">
      <Rutas />
    </BrowserRouter>
  )
}
