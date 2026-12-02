// «Día completo de caja»: turno → venta → vendedor envía a caja → devolución parcial en efectivo → retiro con
// autorización REMOTA (aprobada desde el backoffice por API) → cierre con diferencia en revisión posterior → informe.
// El nombre va antes que «flujo-venta» a propósito: este recorrido cierra su turno y deja la caja libre.
import { expect, test } from '@playwright/test'
import {
  agregarProducto,
  asegurarTurno,
  cambiarUsuario,
  cobrarEfectivo,
  configurar,
  entrar,
  estado,
  foto,
  PIN_CAJERO,
  PIN_VENDEDOR,
  prepararEscaner,
} from './ayudas'

test.beforeEach(async ({ page }) => prepararEscaner(page))

test('día completo de caja', async ({ page }) => {
  const e = estado()
  await configurar(page)
  await entrar(page, PIN_CAJERO)

  // ------------------------------------------------------------------ turno y venta normal
  await asegurarTurno(page, '600000')
  await agregarProducto(page, 'bombillo')
  await cobrarEfectivo(page)
  await foto(page, '20-dia-venta-normal')
  await page.getByTestId('nueva-venta').click()

  // ------------------------------------------------------------------ el vendedor arma y envía a la caja
  await cambiarUsuario(page, PIN_VENDEDOR)
  await expect(page.getByTestId('btn-enviar-caja')).toBeVisible() // modo vendedor: no hay «Cobrar»
  await expect(page.getByTestId('btn-cobrar')).toHaveCount(0)
  await agregarProducto(page, 'pastillas spark')
  await foto(page, '21-vendedor-enviar-a-caja')
  await page.getByTestId('btn-enviar-caja').click()
  await page.getByTestId('espera-nota').fill('Don Pedro - Spark')
  await foto(page, '22-enviar-a-caja-nota')
  await page.getByTestId('espera-guardar').click()
  await expect(page.getByTestId('linea')).toHaveCount(0)

  // ------------------------------------------------------------------ la caja la ve y la cobra
  await cambiarUsuario(page, PIN_CAJERO)
  await expect(page.getByTestId('espera-contador')).toHaveText('1', { timeout: 15_000 })
  await page.keyboard.press('F7')
  await expect(page.getByTestId('espera-fila')).toContainText('Don Pedro')
  await foto(page, '23-lista-en-espera')
  await page.getByTestId('espera-retomar').click()
  await expect(page.getByTestId('linea')).toHaveCount(1)
  await cobrarEfectivo(page)
  await page.getByTestId('nueva-venta').click()

  // ------------------------------------------------------------------ historial del turno
  await page.getByTestId('nav-historial').click()
  await expect(page.getByTestId('hist-venta')).toHaveCount(2)
  await foto(page, '24-historial')
  // por fechas: hoy trae las mismas ventas; mañana, ninguna; al revés, avisa y no consulta
  await page.getByTestId('hist-alcance').selectOption('fechas')
  await expect(page.getByTestId('hist-venta')).toHaveCount(2)
  const manana = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date(Date.now() + 86_400_000))
  await page.getByTestId('hist-hasta').fill(manana)
  await page.getByTestId('hist-desde').fill(manana)
  await expect(page.getByTestId('hist-venta')).toHaveCount(0)
  await page.getByTestId('hist-alcance').selectOption('turno')
  await expect(page.getByTestId('hist-venta')).toHaveCount(2)
  await page.getByTestId('hist-venta').first().click()
  await expect(page.getByTestId('tirilla')).toBeVisible()
  await foto(page, '25-historial-detalle')
  await page.keyboard.press('Escape')

  // ------------------------------------------------------------------ devolución parcial con reembolso en efectivo
  await page.getByTestId('nav-devoluciones').click()
  await page.getByTestId('devol-buscar').fill('1')
  await page.getByTestId('devol-buscar-btn').click()
  await expect(page.getByTestId('devol-resultado').first()).toBeVisible()
  await page.getByTestId('devol-resultado').first().click()
  await expect(page.getByTestId('devol-formulario')).toBeVisible()
  await page.getByTestId('devol-cantidad').first().fill('1')
  await page.getByTestId('devol-motivo').selectOption({ index: 1 })
  await page.getByTestId('devol-reembolso').selectOption('efectivo')
  await foto(page, '26-devolucion')
  await page.getByTestId('devol-confirmar').click()
  await expect(page.getByTestId('devol-resultado-ok')).toBeVisible({ timeout: 30_000 })
  await expect(page.getByTestId('devol-estado-nc')).toContainText('Nota crédito')
  await foto(page, '27-devolucion-registrada')

  // ------------------------------------------------------------------ retiro con autorización REMOTA aprobada por API
  await page.getByTestId('nav-caja').click()
  await page.getByTestId('mov-valor').fill('350000')
  await page.getByTestId('mov-motivo').selectOption({ index: 1 })
  await foto(page, '28-movimientos-caja')
  await page.getByRole('button', { name: /Registrar retiro/ }).click()
  await expect(page.getByTestId('modal-autorizacion')).toBeVisible()
  await page.getByTestId('via-solicitud_remota').click()
  await page.getByTestId('sol-motivo').fill('Consignación del día')
  await page.getByTestId('sol-enviar').click()
  await expect(page.getByTestId('sol-espera')).toBeVisible()
  await foto(page, '29-autorizacion-remota')

  // el backoffice (otro empleado: el administrador) aprueba por API
  const cab = { 'content-type': 'application/json', authorization: `Bearer ${e.adminToken}` }
  let solicitudId: string | undefined
  await expect
    .poll(async () => {
      const r = await fetch(`${e.apiUrl}/api/v1/autorizaciones/solicitudes?estado=pendiente`, { headers: cab })
      solicitudId = ((await r.json()).items as { id: string }[])[0]?.id
      return solicitudId
    })
    .toBeTruthy()
  const ap = await fetch(`${e.apiUrl}/api/v1/autorizaciones/solicitudes/${solicitudId}/aprobar`, {
    method: 'POST',
    headers: cab,
    body: JSON.stringify({ comentario: 'Aprobado en E2E' }),
  })
  expect(ap.ok).toBeTruthy()
  await expect(page.getByTestId('mov-ok')).toBeVisible({ timeout: 30_000 })
  await expect(page.getByTestId('mov-lista')).toContainText('Retiro')
  await expect(page.getByTestId('tirilla')).toContainText('RETIRO DE EFECTIVO') // comprobante impreso (vista previa)
  await foto(page, '30-retiro-comprobante')
  await page.getByRole('button', { name: /Cerrar/ }).first().click()

  // ------------------------------------------------------------------ cierre con diferencia → revisión posterior
  await page.getByTestId('nav-cierre').click()
  await foto(page, '31-cierre-conteo-ciego')
  await page.getByTestId('cierre-usar-contador').check()
  await page.getByTestId('den-50000').fill('2')
  await page.getByTestId('den-20000').fill('3')
  await expect(page.getByTestId('cierre-total-efectivo')).toContainText('160.000')
  await foto(page, '32-cierre-contador-billetes')
  await expect(page.getByText('Esperado', { exact: true })).toHaveCount(0) // conteo ciego: nada de esperado antes de declarar
  await page.getByTestId('cierre-declarar').click()
  await page.getByTestId('cierre-confirmar').click()
  await expect(page.getByTestId('cierre-resultado')).toBeVisible({ timeout: 30_000 })
  await expect(page.getByTestId('cierre-arqueo').first()).toBeVisible()
  await expect(page.getByTestId('cierre-revision')).toBeVisible()
  await expect(page.getByTestId('cierre-diferencia')).not.toContainText('$ 0')
  await expect(page.getByTestId('tirilla')).toContainText('INFORME DE CIERRE') // se imprime solo al cerrar
  await foto(page, '33-informe-cierre-tirilla')
  await page.getByRole('button', { name: /Cerrar/ }).first().click()
  await foto(page, '34-informe-cierre')
  await page.getByTestId('cierre-terminar').click()
  await expect(page.getByTestId('turno-base')).toBeVisible()
})
