// Ayudas compartidas por los E2E de la parte 2 (la parte 1 conserva las suyas en flujo-venta.spec.ts).
import { expect, type Page } from '@playwright/test'
import { mkdirSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const aqui = dirname(fileURLToPath(import.meta.url))
export const estado = () =>
  JSON.parse(readFileSync(resolve(aqui, '.estado.json'), 'utf8')) as {
    apiUrl: string
    tokenDispositivo: string
    adminToken: string
    admin: { usuario: string; clave: string }
  }
const CAPTURAS = resolve(aqui, 'capturas')
mkdirSync(CAPTURAS, { recursive: true })
export const foto = (page: Page, nombre: string) => page.screenshot({ path: resolve(CAPTURAS, `${nombre}.png`), fullPage: false })

export const PIN_CAJERO = '123456'
export const PIN_VENDEDOR = '654321'
export const PIN_PROPIETARIO = '246810'

export const humano = (page: Page, texto: string) => page.keyboard.type(texto, { delay: 120 })
export const numero = (txt: string | null) => Number((txt ?? '').replace(/\D/g, ''))

/** El umbral del escáner solo se sube por configuración (en producción es 30 ms): Playwright teclea más lento que un lector. */
export async function prepararEscaner(page: Page) {
  await page.addInitScript(() => {
    if (!localStorage.getItem('mr.config')) localStorage.setItem('mr.config', JSON.stringify({ umbralEscanerMs: 80 }))
  })
}

export async function configurar(page: Page) {
  const e = estado()
  await page.goto('/')
  await expect(page).toHaveURL(/#\/config/)
  await page.getByTestId('cfg-url').fill(e.apiUrl)
  await page.getByTestId('cfg-probar').click()
  await expect(page.getByTestId('cfg-resultado')).toContainText('Conectado')
  await page.getByTestId('cfg-token').fill(e.tokenDispositivo)
  await page.getByTestId('cfg-guardar').click()
  await expect(page).toHaveURL(/#\/pin/)
}

export async function entrar(page: Page, pin: string) {
  await page.getByTestId('pin-puntos').waitFor()
  await humano(page, pin)
  await page.keyboard.press('Enter')
}

/** Abre el turno si hace falta (con la sesión de un cajero). Decide por la RUTA ya estable, no por dos lecturas de visibilidad. */
export async function asegurarTurno(page: Page, base = '50000') {
  await expect(page).toHaveURL(/#\/(turno|venta)$/)
  if (/#\/turno$/.test(page.url())) {
    await page.getByTestId('turno-base').fill(base)
    await page.getByTestId('turno-abrir').click()
  }
  await expect(page.getByTestId('buscador')).toBeVisible()
}

/** Busca y agrega el primer resultado al carrito. */
export async function agregarProducto(page: Page, texto: string) {
  const antes = await page.getByTestId('linea').count()
  await page.getByTestId('buscador').click()
  await humano(page, texto)
  await expect(page.getByTestId('resultado').first()).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('linea')).toHaveCount(antes + 1)
}

/** Cobra el carrito actual en efectivo exacto y deja la pantalla de «venta lista». */
export async function cobrarEfectivo(page: Page) {
  await page.keyboard.press('F8')
  await expect(page.getByTestId('cobro')).toBeVisible()
  const total = numero(await page.getByTestId('cobro-total').textContent())
  await page.getByTestId('cobro-valor').fill(String(Math.ceil(total / 1000) * 1000))
  await page.keyboard.press('Enter')
  await page.getByTestId('cobro-confirmar').click()
  // modo navegador: la «impresión» abre la vista previa de la tirilla; se cierra para seguir
  await expect(page.getByTestId('tirilla')).toBeVisible({ timeout: 45_000 })
  await page.getByRole('button', { name: /Cerrar/ }).first().click()
  await expect(page.getByTestId('venta-lista')).toBeVisible({ timeout: 45_000 })
}

export async function cambiarUsuario(page: Page, pin: string) {
  await page.getByTestId('cambiar-usuario').click()
  await expect(page).toHaveURL(/#\/pin/)
  await entrar(page, pin)
}
