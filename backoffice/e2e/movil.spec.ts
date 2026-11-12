import { expect, test, type Page } from '@playwright/test'
import { entrar, foto, navInferior, pedirAutorizacionRemota } from './ayudas'

// Celular: 390 x 844, táctil. «Hoy» y «Aprobaciones» deben ser cómodas (sin scroll horizontal, objetivos táctiles grandes).
test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

async function sinDesbordeHorizontal(page: Page) {
  const { sw, cw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }))
  expect(sw).toBeLessThanOrEqual(cw)
}

test('Hoy en el celular: una columna, barra inferior y sin scroll horizontal', async ({ page }) => {
  await entrar(page)
  await expect(page.getByRole('navigation', { name: 'Accesos rápidos' })).toBeVisible()
  await expect(page.getByRole('complementary', { name: 'Menú principal' })).toBeHidden()
  await sinDesbordeHorizontal(page)
  await foto(page, 'admin-07-hoy-movil')

  // menú «Más» con el resto de secciones
  await page.getByRole('button', { name: 'Más' }).click()
  await expect(page.getByRole('navigation', { name: 'Todas las secciones' }).getByTestId('nav-catalogo')).toBeVisible()
})

test('Aprobaciones en el celular: aprobar con un toque', async ({ page }) => {
  await entrar(page)
  const motivo = `Retiro movil ${Date.now()}`
  await navInferior(page, 'aprobaciones').tap()
  await pedirAutorizacionRemota(motivo)
  const tarjeta = page.getByTestId('solicitud-remota').filter({ hasText: motivo })
  await expect(tarjeta).toBeVisible({ timeout: 20_000 })
  await sinDesbordeHorizontal(page)

  const caja = await tarjeta.getByTestId('aprobar-solicitud').boundingBox()
  expect(caja!.height).toBeGreaterThanOrEqual(48) // objetivo táctil cómodo
  await foto(page, 'admin-08-aprobaciones-movil')
  await tarjeta.getByTestId('aprobar-solicitud').tap()
  await expect(tarjeta).toHaveCount(0)
})
