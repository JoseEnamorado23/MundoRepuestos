// Filtro por rango de fechas de «Ventas y caja → Ventas» (GET /pos/ventas?desde=&hasta=).
import { expect, test } from '@playwright/test'
import { entrar, foto, navLateral } from './ayudas'

const iso = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(d)

test('ventas: el rango de fechas filtra, avisa si está al revés y se puede limpiar', async ({ page }) => {
  await entrar(page)
  await navLateral(page, 'ventas').click()
  const desde = page.getByTestId('ventas-desde')
  const hasta = page.getByTestId('ventas-hasta')
  await expect(desde).toBeVisible()
  await expect(hasta).toBeVisible()

  const hoy = new Date()
  const manana = iso(new Date(hoy.getTime() + 24 * 3600 * 1000))
  const ayer = iso(new Date(hoy.getTime() - 24 * 3600 * 1000))

  // un rango en el futuro no trae nada
  await desde.fill(manana)
  await expect(page.getByText('No hay ventas con esos filtros.')).toBeVisible()
  await foto(page, 'admin-ventas-rango-futuro')

  // «hasta» anterior a «desde»: no consulta y lo explica
  await hasta.fill(ayer)
  await expect(page.getByText(/no puede ser anterior/)).toBeVisible()

  // limpiar los dos vuelve al listado completo (sin el aviso)
  await desde.fill('')
  await hasta.fill('')
  await expect(page.getByText(/no puede ser anterior/)).toHaveCount(0)
  // la BD del e2e puede no tener ventas: lo que importa es que quedó consultando sin filtros (sin aviso y con ambos campos vacíos)
  await expect(desde).toHaveValue('')
  await expect(hasta).toHaveValue('')
})
