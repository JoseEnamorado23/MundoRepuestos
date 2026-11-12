// Ventas en espera: del carrito del POS a `EsperaIn` y de una venta en espera de vuelta al carrito.
import type { EsperaIn, EsperaResumen, Tercero, Venta } from '@/api/pos'
import type { LineaCarrito } from '@/stores/carrito'

/** El cliente "Consumidor final" de la base (id fijo sembrado por la migración 0004). */
export const CONSUMIDOR_FINAL_ID = '00000000-0000-7000-8000-000000000002'

export interface EstadoCarrito {
  lineas: LineaCarrito[]
  descuentoGlobalPct: number
  cliente: Tercero | null
}

/** Cuerpo de POST /pos/ventas/espera. Con `id` (espera retomada) se REEMPLAZA esa misma espera. */
export function cuerpoEspera(c: EstadoCarrito, opciones: { id?: string | null; notas?: string }): EsperaIn {
  return {
    id: opciones.id ?? undefined,
    tercero_id: c.cliente && !c.cliente.es_consumidor_final ? c.cliente.id : null,
    notas: opciones.notas?.trim() || null,
    descuento_global_pct: String(c.descuentoGlobalPct),
    lineas: c.lineas.map((l) => ({
      producto_id: l.producto.id,
      cantidad: String(l.cantidad),
      descuento_pct: String(l.descuentoPct),
      ...(l.precioManual != null ? { precio_manual: String(l.precioManual) } : {}),
    })),
  }
}

const num = (x: string | number | null | undefined): number => {
  const n = Number(x)
  return Number.isFinite(n) ? n : 0
}

/**
 * Carrito a partir de la venta en espera que devuelve el servidor (ya recalculada con los precios vigentes).
 * El descuento de cada línea que devuelve el servidor YA incluye el descuento global, por eso el global queda en 0.
 * Un precio distinto del de lista se conserva como precio manual.
 */
export function carritoDeEspera(
  venta: Venta,
  resumen?: Pick<EsperaResumen, 'cliente'> | null,
): { lineas: LineaCarrito[]; descuentoGlobalPct: number; cliente: Tercero | null; esperaId: string } {
  const esConsumidor = venta.tercero_id === CONSUMIDOR_FINAL_ID
  return {
    esperaId: venta.id,
    descuentoGlobalPct: 0,
    cliente: esConsumidor
      ? null
      : {
          id: venta.tercero_id,
          tipo_documento_codigo: '',
          numero_documento: '',
          dv: null,
          nombre_completo: resumen?.cliente ?? 'Cliente de la venta',
          email_facturacion: null,
          telefono: null,
          es_consumidor_final: false,
        },
    lineas: venta.lineas.map((l) => {
      const lista = num(l.precio_lista)
      const unitario = num(l.precio_unitario)
      return {
        producto: { id: l.producto_id, sku: l.sku, nombre: l.descripcion, marca: null, precio: lista, stock: 0 },
        cantidad: num(l.cantidad),
        precio: unitario,
        descuentoPct: num(l.descuento_pct),
        precioManual: Math.abs(unitario - lista) > 0.00005 ? unitario : null,
      }
    }),
  }
}

/** «Vence en 3 h 20 min» / «Vencida». */
export function textoVencimiento(expiraAt: string, ahora = Date.now()): string {
  const min = Math.floor((new Date(expiraAt).getTime() - ahora) / 60_000)
  if (min <= 0) return 'Vencida'
  if (min < 60) return `${min} min`
  return `${Math.floor(min / 60)} h ${min % 60} min`
}

/** Ids de espera que no se habían visto, ignorando las armadas por mí (para avisar a la caja). */
export function esperasNuevas(
  actuales: Pick<EsperaResumen, 'id' | 'vendedor_id'>[],
  vistas: ReadonlySet<string>,
  yoId: string | null,
): string[] {
  return actuales.filter((e) => !vistas.has(e.id) && e.vendedor_id !== yoId).map((e) => e.id)
}
