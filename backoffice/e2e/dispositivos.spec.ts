import { expect, test } from '@playwright/test'
import { entrar, estado, foto, revocarDispositivosDeLaCaja } from './ayudas'

test('registrar un dispositivo POS: el token se muestra una sola vez y sirve para el login por PIN', async ({ page }) => {
  await revocarDispositivosDeLaCaja()
  await entrar(page)
  await page.getByTestId('nav-admin').click()
  await page.getByTestId('pestana-dispositivos').click()

  const nombre = `POS prueba ${Date.now()}`
  await page.getByTestId('dispositivo-caja').selectOption({ index: 1 })
  await page.getByTestId('dispositivo-nombre').fill(nombre)
  await page.getByTestId('registrar-dispositivo').click()

  await expect(page.getByTestId('token-dispositivo')).toBeVisible()
  const token = (await page.getByTestId('token-valor').textContent())?.trim() ?? ''
  expect(token.length).toBeGreaterThan(20)
  await foto(page, 'admin-06-token-dispositivo')

  // el token funciona de verdad contra el POS
  const r = await fetch(`${estado().apiUrl}/api/v1/pos/auth/pin`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-dispositivo-token': token },
    body: JSON.stringify({ pin: '123456' }),
  })
  expect(r.status).toBe(200)

  // al cerrar el diálogo el token ya no está en ninguna parte de la pantalla
  await page.getByTestId('cerrar-token').click()
  await expect(page.getByTestId('token-dispositivo')).toHaveCount(0)
  await expect(page.getByTestId('tabla-dispositivos')).toContainText(nombre)
  await expect(page.locator('body')).not.toContainText(token)
  await page.reload()
  await page.getByTestId('nav-admin').click()
  await page.getByTestId('pestana-dispositivos').click()
  await expect(page.locator('body')).not.toContainText(token)
})
