// «Hoy»: ventas del día contra el mismo día de la semana anterior, medios de pago, vendedores, top 10, turnos abiertos y
// alertas accionables. Pensada primero para el celular (una columna, cifras grandes).
import { formatoCOP, formatoCantidad, formatoHora, formatoPorcentaje, aNumero } from '@mundo/ui'
import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, ArrowDownRight, ArrowUpRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Cifra, EstadoConsulta, Pagina, Tarjeta } from '@/componentes/comunes'
import { api, datos } from '@/lib/api'
import { useSedeActual } from '@/lib/consultas'
import { etiquetaComparacion, textoAlerta } from '@/lib/hoy'
import { useSesion } from '@/lib/sesion'

const ALERTAS = [
  { clave: 'solicitudes_autorizacion', uno: 'solicitud de autorización por aprobar', texto: 'solicitudes de autorización por aprobar', ruta: '/aprobaciones', permiso: 'autorizaciones.aprobar' },
  { clave: 'inventario_pendiente_aprobacion', uno: 'movimiento de inventario por aprobar', texto: 'movimientos de inventario por aprobar', ruta: '/aprobaciones', permiso: 'inventario.aprobar' },
  { clave: 'revisiones_pendientes', uno: 'revisión posterior pendiente', texto: 'revisiones posteriores pendientes', ruta: '/aprobaciones', permiso: 'revisiones.gestionar' },
  { clave: 'fiscal_rechazados', uno: 'documento rechazado por la DIAN', texto: 'documentos rechazados por la DIAN', ruta: '/facturacion', permiso: 'fiscal.ver' },
  { clave: 'fiscal_abiertas', uno: 'documento fiscal sin resolver', texto: 'documentos fiscales sin resolver', ruta: '/facturacion', permiso: 'fiscal.ver' },
  { clave: 'stock_bajo', uno: 'producto por debajo del mínimo', texto: 'productos por debajo del mínimo', ruta: '/inventario', permiso: 'inventario.ver' },
] as const

export default function Hoy() {
  const { sedeId, nombre } = useSedeActual()
  const tiene = useSesion((s) => s.tiene)
  const q = useQuery({
    queryKey: ['hoy', sedeId],
    queryFn: () => datos(api.GET('/api/v1/reportes/hoy', { params: { query: { sede_id: sedeId } } })),
    refetchInterval: 30_000,
  })
  const h = q.data
  const variacion = h?.variacion_pct != null ? aNumero(h.variacion_pct) : null
  // «vs. jueves pasado a esta hora»: si el día está en curso se compara hasta la misma hora; si no, día completo.
  const rotuloComparacion = h ? etiquetaComparacion(h.fecha, h.comparacion_parcial) : ''

  return (
    <Pagina titulo="Hoy" descripcion={nombre ? `${nombre} · ${h?.fecha ?? ''}` : h?.fecha}>
      <EstadoConsulta q={q} />
      {h && (
        <>
          {/* alertas primero: lo que pide acción */}
          {ALERTAS.some((a) => h.alertas[a.clave] > 0 && tiene(a.permiso)) && (
            <div className="flex flex-col gap-2" data-testid="alertas">
              {ALERTAS.filter((a) => h.alertas[a.clave] > 0 && tiene(a.permiso)).map((a) => (
                <Link
                  key={a.clave}
                  to={a.ruta}
                  className="flex min-h-12 items-center gap-3 rounded-xl border-2 border-aviso px-4 py-2 font-semibold hover:bg-superficie2"
                  data-testid={`alerta-${a.clave}`}
                >
                  <AlertTriangle className="size-5 shrink-0 text-aviso" aria-hidden />
                  <span>
                    <b className="num">{h.alertas[a.clave]}</b> {textoAlerta(h.alertas[a.clave], a)}
                  </span>
                </Link>
              ))}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Cifra rotulo="Ventas de hoy" valor={formatoCOP(h.hoy.total)} detalle={`${h.hoy.num_ventas} ventas`} testId="cifra-ventas" />
            <Cifra
              rotulo={rotuloComparacion}
              valor={formatoCOP(h.mismo_dia_semana_anterior.total)}
              detalle={
                variacion == null ? (
                  'Sin referencia'
                ) : (
                  <span className={variacion >= 0 ? 'text-ok' : 'text-error'}>
                    {variacion >= 0 ? <ArrowUpRight className="inline size-4" /> : <ArrowDownRight className="inline size-4" />}{' '}
                    {formatoPorcentaje(Math.abs(variacion))}
                  </span>
                )
              }
              testId="cifra-comparacion"
            />
            <Cifra rotulo="Ticket promedio" valor={formatoCOP(h.hoy.ticket_promedio)} />
            <Cifra rotulo="Devoluciones" valor={formatoCOP(h.hoy.devoluciones)} tono={aNumero(h.hoy.devoluciones) > 0 ? 'aviso' : undefined} />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Tarjeta titulo="Por medio de pago">
              {h.por_medio_pago.length === 0 ? <p className="text-suave">Sin pagos todavía.</p> : (
                <ul className="divide-y divide-borde" data-testid="por-medio">
                  {h.por_medio_pago.map((m) => (
                    <li key={m.codigo} className="flex justify-between py-2">
                      <span>{m.nombre} <span className="text-suave">({m.num_pagos})</span></span>
                      <b className="num">{formatoCOP(m.total)}</b>
                    </li>
                  ))}
                </ul>
              )}
            </Tarjeta>
            <Tarjeta titulo="Por vendedor">
              {h.por_vendedor.length === 0 ? <p className="text-suave">Sin ventas todavía.</p> : (
                <ul className="divide-y divide-borde">
                  {h.por_vendedor.map((v) => (
                    <li key={v.empleado_id ?? v.nombre} className="flex justify-between py-2">
                      <span>{v.nombre} <span className="text-suave">({v.num_ventas})</span></span>
                      <b className="num">{formatoCOP(v.total)}</b>
                    </li>
                  ))}
                </ul>
              )}
            </Tarjeta>
            <Tarjeta titulo="Los 10 más vendidos">
              {h.top_productos.length === 0 ? <p className="text-suave">Sin ventas todavía.</p> : (
                <ol className="divide-y divide-borde">
                  {h.top_productos.map((p) => (
                    <li key={p.producto_id} className="flex justify-between gap-3 py-2">
                      <span className="min-w-0">
                        <span className="block truncate">{p.nombre}</span>
                        <span className="text-xs text-suave">{p.sku} · {formatoCantidad(p.unidades)} u.</span>
                      </span>
                      <b className="num shrink-0">{formatoCOP(p.total)}</b>
                    </li>
                  ))}
                </ol>
              )}
            </Tarjeta>
            <Tarjeta titulo="Turnos abiertos" acciones={<Link className="text-sm underline" to="/ventas">Ver caja</Link>}>
              {h.turnos_abiertos.length === 0 ? <p className="text-suave">No hay turnos abiertos.</p> : (
                <ul className="divide-y divide-borde" data-testid="turnos-abiertos">
                  {h.turnos_abiertos.map((t) => (
                    <li key={t.id} className="flex justify-between gap-3 py-2">
                      <span>
                        {t.caja_nombre} · {t.cajero}
                        <span className="block text-xs text-suave">desde {formatoHora(t.abierto_at)} · {t.num_ventas} ventas</span>
                      </span>
                      <b className="num">{formatoCOP(t.total_ventas)}</b>
                    </li>
                  ))}
                </ul>
              )}
            </Tarjeta>
          </div>
        </>
      )}
    </Pagina>
  )
}
