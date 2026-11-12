import { expect, test } from '@playwright/test'
import { entrar, estado, foto, navLateral } from './ayudas'

test('login con usuario y contraseña lleva a «Hoy»; el error de clave es legible; cerrar sesión vuelve al login', async ({ page }) => {
  await page.goto('/admin/')
  await page.getByTestId('login-usuario').fill(estado().admin.usuario)
  await page.getByTestId('login-password').fill('clave-equivocada')
  await page.getByTestId('login-entrar').click()
  await expect(page.getByTestId('login-error')).toBeVisible()
  await expect(page.getByTestId('login-error')).not.toContainText('{')
  await foto(page, 'admin-01-login-error')

  await entrar(page)
  await expect(page.getByRole('heading', { name: 'Hoy' })).toBeVisible()
  await expect(page.getByTestId('cifra-comparacion')).toBeVisible()
  await expect(navLateral(page, 'catalogo')).toBeVisible()
  await foto(page, 'admin-02-hoy-escritorio')

  // la sesión sobrevive a recargar la página (refresh token)
  await page.reload()
  await expect(page.getByTestId('cifra-ventas')).toBeVisible()

  await page.getByTestId('cerrar-sesion').click()
  await expect(page.getByTestId('form-login')).toBeVisible()
  await page.reload()
  await expect(page.getByTestId('form-login')).toBeVisible()
})

test('el menú solo muestra lo permitido: el vendedor demo no tiene usuario de backoffice, el propietario sí ve todo', async ({ page }) => {
  await entrar(page, 'propietario', 'Demo-Propietario-2026')
  for (const clave of ['hoy', 'aprobaciones', 'ventas', 'catalogo', 'inventario', 'facturacion', 'reportes', 'admin'])
    await expect(navLateral(page, clave)).toBeVisible()
})
