// Menú y rutas del backoffice según los permisos del usuario. La interfaz SOLO oculta lo que no se puede usar: el backend
// sigue siendo quien decide (cada endpoint exige su permiso).
import {
  BadgeCheck,
  Banknote,
  Boxes,
  FileText,
  Home,
  LineChart,
  Package,
  ReceiptText,
  Settings,
  ShieldCheck,
  type LucideIcon,
} from 'lucide-react'

export interface ItemMenu {
  clave: string
  etiqueta: string
  ruta: string
  icono: LucideIcon
  /** Basta con tener UNO de estos permisos. */
  permisos: string[]
  /** Se muestra en la barra inferior del celular. */
  principal?: boolean
}

export const MENU: ItemMenu[] = [
  { clave: 'hoy', etiqueta: 'Hoy', ruta: '/', icono: Home, permisos: ['ventas.ver'], principal: true },
  {
    clave: 'aprobaciones',
    etiqueta: 'Aprobaciones',
    ruta: '/aprobaciones',
    icono: BadgeCheck,
    permisos: ['autorizaciones.aprobar', 'inventario.aprobar', 'revisiones.gestionar'],
    principal: true,
  },
  { clave: 'ventas', etiqueta: 'Ventas y caja', ruta: '/ventas', icono: ReceiptText, permisos: ['ventas.ver'], principal: true },
  { clave: 'catalogo', etiqueta: 'Catálogo', ruta: '/catalogo', icono: Package, permisos: ['catalogo.ver'] },
  { clave: 'inventario', etiqueta: 'Inventario', ruta: '/inventario', icono: Boxes, permisos: ['inventario.ver'] },
  { clave: 'facturacion', etiqueta: 'Facturación', ruta: '/facturacion', icono: FileText, permisos: ['fiscal.ver'] },
  { clave: 'reportes', etiqueta: 'Reportes', ruta: '/reportes', icono: LineChart, permisos: ['reportes.ver'] },
  {
    clave: 'admin',
    etiqueta: 'Administración',
    ruta: '/admin',
    icono: Settings,
    permisos: ['admin.usuarios', 'admin.configuracion', 'cajas.dispositivos.gestionar'],
  },
]

export const puede = (permisosUsuario: string[] | undefined, requeridos: string[]) =>
  !!permisosUsuario && requeridos.some((p) => permisosUsuario.includes(p))

export const menuPermitido = (permisosUsuario: string[] | undefined) =>
  MENU.filter((m) => puede(permisosUsuario, m.permisos))

/** Primera ruta a la que el usuario puede entrar (para redirigir tras el login o ante una ruta prohibida). */
export function rutaInicial(permisosUsuario: string[] | undefined): string {
  return menuPermitido(permisosUsuario)[0]?.ruta ?? '/sin-acceso'
}

export { Banknote, ShieldCheck }
