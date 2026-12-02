// Ajuste de la tirilla al ancho del papel: UNA función (`ajustarTirilla`) parte el texto por palabras y lo consumen
// igual la vista previa/PDF y el ESC/POS. Aquí se prueba con nombres largos, palabras más largas que el ancho y ambos papeles.
import { describe, expect, it } from 'vitest'
import { ticketEjemplo } from '@/test/ticketEjemplo'
import { tirillaAEscPos } from './escpos'
import { aTextoPlano, ajustarTirilla, columnasDe, construirTirillaVenta, envolver, textoDeBloque } from './tirilla'

const NOMBRES = [
  'Filtro de aire Mann-Filter C 197/70 — Spark',
  'Kit de distribución (correa + tensor + rodillo)',
  'Amortiguador delantero izquierdo gas Monroe OESpectrum Chevrolet Spark GT 2014',
  'SUPERCALIFRAGILISTICOESPIALIDOSOREPUESTOUNIVERSALDEGRANTAMANO-0001234567890', // una «palabra» de 76 caracteres
]

function ticketConNombres() {
  const t = ticketEjemplo()
  t.lineas = NOMBRES.map((descripcion, i) => ({
    ...t.lineas[0]!,
    linea: i + 1,
    sku: `SKU-${i}`,
    descripcion,
    cantidad: '2',
    precio_unitario: '45900.00',
    total_linea: '91800.00',
  }))
  return t
}

describe('anchos de papel', () => {
  it('80 mm = 48 columnas y 58 mm = 32 (fuente A: 576 y 384 puntos, de 12 en 12)', () => {
    expect(columnasDe(80)).toBe(48)
    expect(columnasDe(58)).toBe(32)
    expect(576 / 12).toBe(48)
    expect(384 / 12).toBe(32)
  })
})

describe('envolver por palabras', () => {
  it('ninguna línea supera el ancho', () => {
    for (const n of [32, 48]) for (const nombre of NOMBRES) for (const l of envolver(nombre, n)) expect(l.length).toBeLessThanOrEqual(n)
  })
  it('los dos casos del reporte se parten entre palabras', () => {
    expect(envolver(NOMBRES[0]!, 32)).toEqual(['Filtro de aire Mann-Filter C', '197/70 — Spark'])
    expect(envolver(NOMBRES[1]!, 32)).toEqual(['Kit de distribución (correa +', 'tensor + rodillo)'])
  })
  it('una palabra más larga que el ancho se trocea en el ancho', () => {
    const ls = envolver(NOMBRES[3]!, 32)
    expect(ls.slice(0, -1).every((l) => l.length === 32)).toBe(true)
    expect(ls.join('')).toBe(NOMBRES[3])
  })
})

describe('la tirilla ya ajustada (lo que ven vista previa, PDF y ESC/POS)', () => {
  for (const ancho of [80, 58] as const) {
    const cols = columnasDe(ancho)
    const tirilla = construirTirillaVenta(ticketConNombres(), { ancho })

    it(`${ancho} mm: ninguna línea excede ${cols} columnas`, () => {
      for (const b of ajustarTirilla(tirilla).bloques) {
        const l = textoDeBloque(b, cols)
        if (l !== null) expect(l.length, l).toBeLessThanOrEqual(cols)
      }
    })

    it(`${ancho} mm: ajustar es idempotente (no se vuelve a partir nada)`, () => {
      const una = ajustarTirilla(tirilla)
      expect(ajustarTirilla(una)).toEqual(una)
    })

    it(`${ancho} mm: producto = nombre y debajo «cant x precio» con el total a la derecha, sin SKU`, () => {
      const txt = aTextoPlano(tirilla)
      expect(txt).not.toContain('SKU-')
      const filas = txt.split('\n').filter((l) => /^ {2}2 x /.test(l))
      expect(filas).toHaveLength(NOMBRES.length)
      for (const f of filas) {
        expect(f).toHaveLength(cols)
        expect(f).toMatch(/91\.800$/)
      }
    })

    it(`${ancho} mm: instantánea de las líneas`, () => {
      expect(aTextoPlano(tirilla)).toMatchSnapshot()
    })

    it(`${ancho} mm: el ESC/POS se genera del mismo texto ajustado y es determinista`, () => {
      const a = tirillaAEscPos(tirilla, { sinTildes: true })
      expect(a).toEqual(tirillaAEscPos(tirilla, { sinTildes: true }))
      expect(a.length).toBeGreaterThan(100)
    })
  }

  it('el SKU es opcional por configuración', () => {
    expect(aTextoPlano(construirTirillaVenta(ticketConNombres(), { ancho: 80, mostrarSku: true }))).toContain('SKU-0')
  })

  it('el texto «grande» (doble ancho) se parte a la mitad de columnas', () => {
    const a = ajustarTirilla({ columnas: 32, bloques: [{ t: 'texto', s: 'COMPROBANTE DE VENTA PROVISIONAL', grande: true, alinear: 'centro' }] })
    expect(a.bloques.length).toBeGreaterThan(1)
    for (const b of a.bloques) expect(b.t === 'texto' ? b.s.length : 0).toBeLessThanOrEqual(16)
  })
})
