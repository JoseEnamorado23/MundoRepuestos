// «Imprimir / Guardar como PDF» imprime SOLO la tirilla, completa y con el ancho del papel (80 mm), no el modal.
// También deja las capturas del carrito (destello de línea, sin avisos acumulados) y de la vista previa.
import { expect, test } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  humano,
  asegurarTurno,
  configurar,
  entrar,
  foto,
  numero,
  PIN_CAJERO,
  prepararEscaner,
} from './ayudas'

const aqui = dirname(fileURLToPath(import.meta.url))
const CAPTURAS = resolve(aqui, 'capturas')
mkdirSync(CAPTURAS, { recursive: true })
const MM_A_PT = 72 / 25.4

async function agregar(page: import('@playwright/test').Page, texto: string) {
  const antes = await page.getByTestId('linea').count()
  await page.getByTestId('buscador').fill('')
  await humano(page, texto)
  // esperar los resultados de ESTA búsqueda (la lista anterior sigue visible mientras llega la nueva)
  await expect(page.getByTestId('resultado').first()).toContainText(new RegExp(texto.slice(0, 3), 'i'))
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('linea')).toHaveCount(antes + 1)
}

async function textoDelPdf(pdf: Buffer): Promise<{ paginas: number; ancho: number; alto: number; texto: string }> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const doc = await pdfjs.getDocument({ data: new Uint8Array(pdf), useSystemFonts: true }).promise
  let texto = ''
  let ancho = 0
  let alto = 0
  for (let i = 1; i <= doc.numPages; i++) {
    const p = await doc.getPage(i)
    const [, , w, h] = p.view
    ancho = w!
    alto = h!
    const c = await p.getTextContent()
    texto += c.items.map((it) => ('str' in it ? it.str : '')).join('')
  }
  return { paginas: doc.numPages, ancho, alto, texto: texto.replace(/\s+/g, '') }
}

test('carrito con varios productos y PDF de la tirilla (80 mm): solo la tirilla, completa', async ({ page }) => {
  await prepararEscaner(page)
  await configurar(page)
  await entrar(page, PIN_CAJERO)
  await asegurarTurno(page)

  // ---- agregar varios productos seguidos: sin avisos de texto acumulados, con destello en la línea agregada
  await agregar(page, 'pastillas spark')
  await agregar(page, 'filtro aceite')
  await agregar(page, 'bujia')
  await expect(page.getByTestId('linea')).toHaveCount(3)
  await expect(page.getByTestId('aviso-ok')).toHaveCount(0)
  await expect(page.getByTestId('avisos')).toHaveCount(0)
  await foto(page, 'carrito-varios-productos')

  // ---- cobrar y abrir la vista previa
  await page.keyboard.press('F8')
  await expect(page.getByTestId('cobro')).toBeVisible()
  const total = numero(await page.getByTestId('cobro-total').textContent())
  await page.getByTestId('cobro-valor').fill(String(Math.ceil(total / 1000) * 1000))
  await page.keyboard.press('Enter')
  await page.getByTestId('cobro-confirmar').click()
  const tirilla = page.getByTestId('tirilla')
  await expect(tirilla).toBeVisible({ timeout: 45_000 })
  const vista = ((await tirilla.textContent()) ?? '').replace(/\s+/g, '')
  const cufe = /CUFE:([0-9a-zA-Z]{20,})/.exec(vista)?.[1]
  expect(cufe, 'la FE simulada queda aceptada y la tirilla trae el CUFE').toBeTruthy()
  const totalTirilla = /TOTAL(\$[\d.]+)/.exec(vista)?.[1]
  expect(totalTirilla).toBeTruthy()
  await foto(page, 'tirilla-vista-previa-80mm')

  // la vista previa muestra el texto tal cual: 48 columnas exactas, sin ajuste del navegador
  const columnas = await tirilla.locator('.tirilla-texto').evaluate((el) => (el as HTMLElement).dataset.columnas)
  expect(columnas).toBe('48')
  const parteLineas = await tirilla.locator('.tirilla-linea[data-linea]').evaluateAll((els) =>
    els.map((e) => ({ alto: (e as HTMLElement).getBoundingClientRect().height, texto: e.textContent ?? '' })),
  )
  const alturaNormal = Math.min(...parteLineas.map((l) => l.alto))
  // ninguna línea normal ocupa más de una fila (el navegador no partió nada)
  expect(parteLineas.filter((l) => l.alto > alturaNormal * 2.6 && l.texto.length > 0 && !/^\s*$/.test(l.texto)).length).toBe(0)

  // ---- PDF con los estilos de impresión (como "Guardar como PDF")
  await page.emulateMedia({ media: 'print' })
  const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true })
  writeFileSync(resolve(CAPTURAS, 'tirilla-80mm.pdf'), pdf)
  await foto(page, 'tirilla-impresion-80mm')

  const r = await textoDelPdf(pdf)
  expect(r.paginas, 'una sola página: la tirilla entera').toBe(1)
  expect(Math.abs(r.ancho - 80 * MM_A_PT)).toBeLessThan(1.5) // 80 mm = 226,8 pt
  expect(r.alto, 'alto automático: una tirilla, no una hoja carta/A4').toBeLessThan(297 * MM_A_PT)
  expect(r.alto).toBeGreaterThan(80 * MM_A_PT)
  expect(r.texto).toContain(totalTirilla!.replace(/\s+/g, ''))
  expect(r.texto).toContain(cufe!)
  expect(r.texto).toContain('¡Graciasporsucompra!')
  expect(r.texto).toContain('MundoRepuestos') // la última línea de la tirilla
  expect(r.texto).not.toContain('Vistapreviadelatirilla') // sin el modal
  expect(r.texto).not.toContain('Imprimir')
  await page.emulateMedia({ media: 'screen' })
  await page.getByRole('button', { name: /Cerrar/ }).first().click()
})
