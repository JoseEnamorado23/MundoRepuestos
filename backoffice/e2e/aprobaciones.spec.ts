import { expect, test } from '@playwright/test'
import { entrar, foto, navLateral, pedirAutorizacionRemota } from './ayudas'

test('aprobar una solicitud remota que pide la caja', async ({ page }) => {
  await entrar(page)
  const motivo = `Retiro para proveedor ${Date.now()}`
  await navLateral(page, 'aprobaciones').click()
  await expect(page.getByRole('heading', { name: 'Aprobaciones' })).toBeVisible()

  // la caja pide la autorización mientras la pantalla está abierta: aparece sola (polling) y la insignia sube
  await pedirAutorizacionRemota(motivo)
  const tarjeta = page.getByTestId('solicitud-remota').filter({ hasText: motivo })
  await expect(tarjeta).toBeVisible({ timeout: 20_000 })
  await expect(tarjeta).toContainText('Retiro de caja')
  await expect(page.getByTestId('insignia-aprobaciones').first()).toBeVisible()
  await foto(page, 'admin-03-aprobaciones-escritorio')

  await tarjeta.getByTestId('aprobar-solicitud').click()
  await expect(tarjeta).toHaveCount(0)
})

test('rechazar exige un motivo', async ({ page }) => {
  await entrar(page)
  const motivo = `Retiro dudoso ${Date.now()}`
  await pedirAutorizacionRemota(motivo)
  await navLateral(page, 'aprobaciones').click()
  const tarjeta = page.getByTestId('solicitud-remota').filter({ hasText: motivo })
  await expect(tarjeta).toBeVisible({ timeout: 20_000 })
  await tarjeta.getByTestId('rechazar-solicitud').click()
  await expect(page.getByTestId('confirmar-rechazo')).toBeDisabled()
  await page.getByTestId('motivo-rechazo').fill('No corresponde')
  await page.getByTestId('confirmar-rechazo').click()
  await expect(tarjeta).toHaveCount(0)
})
