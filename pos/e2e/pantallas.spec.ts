// Pantallas sueltas de la parte 2: puerta de administrador de la configuración, creación rápida de cliente y selector
// de vehículo.
import { expect, test } from '@playwright/test'
import { asegurarTurno, configurar, entrar, estado, foto, PIN_CAJERO, prepararEscaner } from './ayudas'

test.beforeEach(async ({ page }) => prepararEscaner(page))

test('la configuración del equipo ya configurado exige login de administrador', async ({ page }) => {
  const e = estado()
  await configurar(page) // primera ejecución: entra directo, sin login
  await page.getByTestId('pin-puntos').waitFor()

  await page.getByTestId('abrir-config').click()
  await expect(page.getByTestId('acceso-admin')).toBeVisible()
  await foto(page, '40-config-pide-administrador')

  // contraseña incorrecta: error y NO entra (ni se cierra nada)
  await page.getByTestId('admin-usuario').fill(e.admin.usuario)
  await page.getByTestId('admin-clave').fill('clave-equivocada')
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('admin-error')).toBeVisible()
  await expect(page.getByTestId('acceso-admin')).toBeVisible()

  // un usuario sin el permiso de configurar (el cajero demo no tiene usuario de backoffice) tampoco entra
  await page.getByTestId('admin-usuario').fill('cajero')
  await page.getByTestId('admin-clave').fill(e.admin.clave)
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('admin-error')).toBeVisible()

  // administrador correcto: entra a los ajustes
  await page.getByTestId('admin-usuario').fill(e.admin.usuario)
  await page.getByTestId('admin-clave').fill(e.admin.clave)
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('acceso-admin')).toHaveCount(0)
  await foto(page, '41-ajustes-tras-login-admin')
})

test('creación rápida de cliente y selector de vehículo', async ({ page }) => {
  await configurar(page)
  await entrar(page, PIN_CAJERO)
  await asegurarTurno(page)

  // ------------------------------------------------------------------ cliente nuevo
  const documento = String(Date.now()).slice(-9)
  await page.getByTestId('btn-cliente').click()
  await page.getByTestId('cliente-doc').fill(documento)
  await page.getByTestId('cliente-buscar').click()
  await page.getByTestId('cliente-nuevo').click()
  await expect(page.getByTestId('cliente-form')).toBeVisible()
  await page.getByLabel('Primer nombre').fill('Marta')
  await page.getByLabel('Primer apellido').fill('Prueba')
  await page.getByLabel('Correo').fill('marta.prueba@example.com')
  await foto(page, '42-cliente-rapido')
  await page.getByTestId('cliente-guardar').click()
  await expect(page.getByTestId('cliente-chip')).toContainText('Marta', { timeout: 15_000 })

  // ------------------------------------------------------------------ selector de vehículo
  await page.getByTestId('btn-vehiculo').click()
  await expect(page.getByTestId('dialogo-vehiculo')).toBeVisible()
  await page.getByTestId('veh-marca').selectOption({ index: 1 })
  await expect(page.getByTestId('veh-modelo')).toBeEnabled()
  await page.getByTestId('veh-modelo').selectOption({ index: 1 })
  await expect(page.getByTestId('veh-anio')).toBeEnabled()
  await page.getByTestId('veh-anio').selectOption({ index: 1 })
  await expect(page.getByTestId('veh-version')).toBeEnabled()
  await page.getByTestId('veh-version').selectOption({ index: 1 })
  await foto(page, '43-selector-vehiculo')
  await page.getByTestId('veh-aplicar').click()
  await expect(page.getByTestId('chip-vehiculo')).toBeVisible()
  await foto(page, '44-vehiculo-aplicado')
})
