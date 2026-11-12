// Pérdida de conexión a mitad del cobro: el servidor «se corta» justo cuando llega la venta (la petición SÍ llega y se
// registra, pero el POS no ve la respuesta). El POS no debe mostrar la venta como confirmada, el carrito se conserva y,
// al volver la conexión, la confirmación se reintenta sola con el MISMO id: en el servidor queda UNA sola venta.
import { expect, test } from '@playwright/test'
import { agregarProducto, asegurarTurno, configurar, entrar, estado, foto, numero, PIN_CAJERO, prepararEscaner } from './ayudas'

test.beforeEach(async ({ page }) => prepararEscaner(page))

test('servidor cortado a mitad del cobro: se reanuda y queda UNA sola venta', async ({ page }) => {
  const e = estado()
  await configurar(page)
  await entrar(page, PIN_CAJERO)
  await asegurarTurno(page)
  await agregarProducto(page, 'bombillo')

  let cortado = false
  let llegoUna = false
  const ids: string[] = []
  await page.route('**/api/v1/**', async (ruta) => {
    const req = ruta.request()
    if (!cortado) return ruta.continue()
    if (req.method() === 'POST' && req.url().endsWith('/api/v1/pos/ventas')) {
      ids.push(JSON.parse(req.postData() ?? '{}').id)
      if (!llegoUna) {
        llegoUna = true
        await ruta.fetch() // la venta LLEGA al servidor y se registra…
      }
    }
    return ruta.abort('connectionrefused') // …pero el cliente nunca ve respuesta (y nada más pasa mientras está cortado)
  })

  await page.keyboard.press('F8')
  const total = numero(await page.getByTestId('cobro-total').textContent())
  await page.getByTestId('cobro-valor').fill(String(Math.ceil(total / 1000) * 1000))
  await page.keyboard.press('Enter')
  cortado = true // el corte ocurre con el cobro ya armado
  await page.getByTestId('cobro-confirmar').click()

  // sin confirmación del servidor NUNCA se muestra una venta registrada
  await expect(page.getByTestId('venta-pendiente')).toBeVisible({ timeout: 30_000 })
  await expect(page.getByTestId('banner-sin-conexion')).toBeVisible({ timeout: 30_000 })
  await expect(page.getByTestId('venta-lista')).toHaveCount(0)
  await expect(page.getByText('Venta registrada')).toHaveCount(0)
  await foto(page, '50-sin-conexion-cobro-pendiente')

  // vuelve la conexión: la confirmación se reintenta sola, con el mismo id
  cortado = false
  await expect(page.getByTestId('tirilla')).toBeVisible({ timeout: 60_000 })
  await page.getByRole('button', { name: /Cerrar/ }).first().click()
  await expect(page.getByTestId('venta-lista')).toBeVisible({ timeout: 30_000 })
  await expect(page.getByTestId('banner-sin-conexion')).toHaveCount(0, { timeout: 30_000 })
  await foto(page, '51-conexion-recuperada-venta-confirmada')

  expect(ids.length).toBeGreaterThanOrEqual(1)
  expect(new Set(ids).size).toBe(1)

  // en el servidor hay UNA sola venta con ese id
  const sesion = await fetch(`${e.apiUrl}/api/v1/pos/auth/pin`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-dispositivo-token': e.tokenDispositivo },
    body: JSON.stringify({ pin: PIN_CAJERO }),
  }).then((x) => x.json())
  const ventas = await fetch(`${e.apiUrl}/api/v1/pos/ventas?turno_actual=true&limit=200`, {
    headers: { authorization: `Bearer ${sesion.token}` },
  }).then((x) => x.json())
  expect((ventas.items as { id: string }[]).filter((v) => v.id === ids[0])).toHaveLength(1)
})
