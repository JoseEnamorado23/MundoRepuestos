import { expect, type Page } from '@playwright/test'
import { mkdirSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const aqui = dirname(fileURLToPath(import.meta.url))
export const estado = () =>
  JSON.parse(readFileSync(resolve(aqui, '.estado.json'), 'utf8')) as {
    apiUrl: string
    cajaId: string
    fixtures: string
    admin: { usuario: string; clave: string }
  }

const CAPTURAS = resolve(aqui, 'capturas')
mkdirSync(CAPTURAS, { recursive: true })
export const foto = (page: Page, nombre: string) => page.screenshot({ path: resolve(CAPTURAS, `${nombre}.png`) })

export const PIN_CAJERO = '123456'

/** Enlace del menú en la barra lateral (escritorio) o en la barra inferior (celular): ambos existen en el DOM. */
export const navLateral = (page: Page, clave: string) => page.getByRole('complementary', { name: 'Menú principal' }).getByTestId(`nav-${clave}`)
export const navInferior = (page: Page, clave: string) => page.getByRole('navigation', { name: 'Accesos rápidos' }).getByTestId(`nav-${clave}`)

export async function entrar(page: Page, usuario = estado().admin.usuario, clave = estado().admin.clave) {
  await page.goto('/admin/')
  await page.getByTestId('login-usuario').fill(usuario)
  await page.getByTestId('login-password').fill(clave)
  await page.getByTestId('login-entrar').click()
  await expect(page.getByTestId('cifra-ventas')).toBeVisible()
}

async function json<T>(r: Response): Promise<T> {
  if (!r.ok) throw new Error(`${r.url} -> ${r.status} ${await r.text()}`)
  return (await r.json()) as T
}

/** Token de acceso del admin por API (para preparar datos sin pasar por la interfaz). */
export async function tokenAdmin(): Promise<string> {
  const e = estado()
  const r = await json<{ access_token: string }>(
    await fetch(`${e.apiUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ usuario: e.admin.usuario, password: e.admin.clave }),
    }),
  )
  return r.access_token
}

/** Como si fuera la caja: registra un dispositivo POS, entra con el PIN del cajero y pide una autorización remota. */
/** La caja admite UN solo dispositivo activo: se revocan los que haya antes de registrar otro. */
export async function revocarDispositivosDeLaCaja(): Promise<void> {
  const e = estado()
  const admin = await tokenAdmin()
  const h = { 'content-type': 'application/json', authorization: `Bearer ${admin}` }
  const lista = await json<{ id: string; caja_id: string | null; estado: string }[]>(await fetch(`${e.apiUrl}/api/v1/cajas/dispositivos`, { headers: h }))
  for (const d of lista.filter((x) => x.caja_id === e.cajaId && x.estado === 'activo'))
    await json(await fetch(`${e.apiUrl}/api/v1/cajas/dispositivos/${d.id}/revocar`, { method: 'POST', headers: h }))
}

export async function pedirAutorizacionRemota(motivo: string, monto = 450000): Promise<string> {
  const e = estado()
  await revocarDispositivosDeLaCaja()
  const admin = await tokenAdmin()
  const disp = await json<{ token: string }>(
    await fetch(`${e.apiUrl}/api/v1/cajas/dispositivos`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${admin}` },
      body: JSON.stringify({ caja_id: e.cajaId, nombre: `POS E2E ${Date.now()}` }),
    }),
  )
  const ses = await json<{ token: string }>(
    await fetch(`${e.apiUrl}/api/v1/pos/auth/pin`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-dispositivo-token': disp.token },
      body: JSON.stringify({ pin: PIN_CAJERO }),
    }),
  )
  const sol = await json<{ id: string }>(
    await fetch(`${e.apiUrl}/api/v1/pos/solicitudes-autorizacion`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${ses.token}` },
      body: JSON.stringify({ accion: 'pos.retirar_efectivo', monto, motivo }),
    }),
  )
  return sol.id
}
