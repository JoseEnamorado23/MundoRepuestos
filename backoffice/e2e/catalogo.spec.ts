import { expect, test } from '@playwright/test'
import { entrar, foto } from './ayudas'

test('crear un producto, ponerle precio y generar sus etiquetas en PDF (rollo y carta)', async ({ page }) => {
  await entrar(page)
  await page.getByTestId('nav-catalogo').click()
  const sku = `E2E-${Date.now().toString().slice(-6)}`

  await page.getByTestId('nuevo-producto').click()
  await page.getByTestId('producto-sku').fill(sku)
  await page.getByTestId('producto-nombre').fill(`Producto E2E ${sku}`)
  await page.getByTestId('producto-categoria').selectOption({ index: 1 })
  await page.getByTestId('producto-impuesto').selectOption({ index: 1 })
  await page.getByTestId('crear-producto').click()

  // se abre la ficha del producto recién creado: fijamos el precio
  await expect(page.getByTestId('ficha-producto')).toBeVisible()
  await page.getByTestId('pestana-precio').click()
  await page.getByTestId('nuevo-precio').fill('23500')
  await page.getByTestId('fijar-precio').click()
  await expect(page.getByTestId('historial-precios')).toContainText('23.500')
  await foto(page, 'admin-04-ficha-producto')
  await page.keyboard.press('Escape')

  // buscarlo, seleccionarlo y generar etiquetas
  await page.getByTestId('buscar-producto').fill(sku)
  const fila = page.getByTestId('tabla-productos').getByTestId('fila').filter({ hasText: sku })
  await expect(fila).toBeVisible()
  await fila.getByTestId('seleccionar-producto').check()
  for (const formato of ['rollo', 'carta']) {
    await page.getByTestId('abrir-etiquetas').click()
    await page.getByTestId('etiqueta-formato').selectOption(formato)
    await page.getByTestId('etiqueta-copias').fill('2')
    const [resp] = await Promise.all([
      page.waitForResponse((r) => r.url().includes('/catalogo/etiquetas/pdf')),
      page.getByTestId('generar-etiquetas').click(),
    ])
    expect(resp.status()).toBe(200)
    expect(resp.headers()['content-type']).toContain('application/pdf')
    const cuerpo = await resp.body()
    expect(cuerpo.subarray(0, 5).toString()).toBe('%PDF-')
    await expect(page.getByTestId('dialogo-etiquetas')).toHaveCount(0)
  }
})
