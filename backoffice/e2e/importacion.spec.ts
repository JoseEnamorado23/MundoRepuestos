import { expect, test } from '@playwright/test'
import { resolve } from 'node:path'
import { entrar, estado, foto } from './ayudas'

test('importar Excel: primero un archivo con errores (no deja confirmar) y luego uno válido', async ({ page }) => {
  await entrar(page)
  await page.getByTestId('nav-inventario').click()
  await page.getByTestId('pestana-importar').click()

  await page.getByTestId('archivo-excel').setInputFiles(resolve(estado().fixtures, 'con_errores.xlsx'))
  await expect(page.getByTestId('resultado-validacion')).toBeVisible()
  const errores = page.getByTestId('tabla-errores-importacion').getByTestId('fila')
  await expect(errores).toHaveCount(2)
  await expect(errores.first()).toContainText('Falta el nombre')
  await expect(errores.nth(1)).toContainText('NOEXISTE')
  await expect(page.getByTestId('confirmar-importacion')).toBeDisabled()
  await foto(page, 'admin-05-importacion-errores')

  await page.getByTestId('archivo-excel').setInputFiles(resolve(estado().fixtures, 'valido.xlsx'))
  await expect(page.getByTestId('tabla-errores-importacion')).toHaveCount(0)
  await expect(page.getByTestId('confirmar-importacion')).toBeEnabled()
  await page.getByTestId('confirmar-importacion').click()
  await expect(page.getByTestId('importacion-confirmada')).toBeVisible()

  // los productos quedaron en el catálogo
  await page.getByTestId('nav-catalogo').click()
  await page.getByTestId('buscar-producto').fill('E2E-IMP-1')
  await expect(page.getByTestId('tabla-productos')).toContainText('Importado E2E uno')
})
