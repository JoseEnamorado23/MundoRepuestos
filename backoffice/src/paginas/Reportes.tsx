// Reportes de ventas y utilidad: por día, producto, categoría, marca o vendedor, con exportación a Excel/CSV.
// La utilidad usa el costo de la línea al momento de la venta (snapshot) y descuenta las devoluciones.
import { Aviso, Button, Campo, diaISO, formatoCOP, formatoCantidad, formatoPorcentaje, Input, Select, sumarDias } from '@mundo/ui'
import { useMutation, useQuery } from '@tanstack/react-query'
import type { ColumnDef } from '@tanstack/react-table'
import { FileSpreadsheet, FileText } from 'lucide-react'
import { useState } from 'react'
import { Cifra, derecha, EstadoConsulta, Pagina, Tabla, Tarjeta } from '@/componentes/comunes'
import { api, datos, descargar, guardarArchivo } from '@/lib/api'
import { useSedeActual } from '@/lib/consultas'
import { mensajeHumano } from '@/lib/errores'
import type { S } from '@mundo/api-client'

type Agrupar = 'dia' | 'producto' | 'categoria' | 'marca' | 'vendedor'
const AGRUPAR: Record<Agrupar, string> = { dia: 'Por día', producto: 'Por producto', categoria: 'Por categoría', marca: 'Por marca', vendedor: 'Por vendedor' }

export default function Reportes() {
  const { sedeId } = useSedeActual()
  const hoy = diaISO(new Date())
  const [desde, setDesde] = useState(sumarDias(hoy, -29))
  const [hasta, setHasta] = useState(hoy)
  const [agrupar, setAgrupar] = useState<Agrupar>('dia')
  const valido = !!desde && !!hasta && desde <= hasta

  const q = useQuery({
    queryKey: ['reporte-ventas', sedeId, desde, hasta, agrupar],
    queryFn: () => datos(api.GET('/api/v1/reportes/ventas', { params: { query: { desde, hasta, agrupar, sede_id: sedeId } } })),
    enabled: !!sedeId && valido,
  })
  const exportar = useMutation({
    mutationFn: async (formato: 'xlsx' | 'csv') => {
      const p = new URLSearchParams({ desde, hasta, agrupar, formato, ...(sedeId ? { sede_id: sedeId } : {}) })
      const { blob, nombre } = await descargar(`/api/v1/reportes/ventas/exportar?${p}`)
      guardarArchivo(blob, nombre ?? `reporte-ventas-${desde}-${hasta}.${formato}`)
    },
  })

  const cols: ColumnDef<S['FilaReporteOut'], unknown>[] = [
    { header: AGRUPAR[agrupar].replace('Por ', ''), cell: (c) => <b>{c.row.original.etiqueta}</b> },
    { header: 'Ventas', meta: derecha, cell: (c) => c.row.original.num_ventas },
    { header: 'Unidades', meta: derecha, cell: (c) => formatoCantidad(c.row.original.unidades) },
    { header: 'Venta neta', meta: derecha, cell: (c) => formatoCOP(c.row.original.venta_neta) },
    { header: 'Costo', meta: derecha, cell: (c) => formatoCOP(c.row.original.costo) },
    { header: 'Utilidad', meta: derecha, cell: (c) => <b className={Number(c.row.original.utilidad) < 0 ? 'num text-error' : 'num'}>{formatoCOP(c.row.original.utilidad)}</b> },
    { header: 'Margen', meta: derecha, cell: (c) => (c.row.original.margen_pct == null ? '—' : formatoPorcentaje(Number(c.row.original.margen_pct))) },
  ]
  const t = q.data?.totales
  return (
    <Pagina
      titulo="Reportes"
      descripcion="Ventas netas de devoluciones. La utilidad usa el costo registrado al vender."
      acciones={
        <>
          <Button disabled={!valido || exportar.isPending} onClick={() => exportar.mutate('xlsx')} data-testid="exportar-xlsx"><FileSpreadsheet className="size-5" /> Excel</Button>
          <Button disabled={!valido || exportar.isPending} onClick={() => exportar.mutate('csv')} data-testid="exportar-csv"><FileText className="size-5" /> CSV</Button>
        </>
      }
    >
      <Tarjeta>
        <div className="grid gap-3 sm:grid-cols-3">
          <Campo etiqueta="Desde"><Input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} data-testid="rep-desde" /></Campo>
          <Campo etiqueta="Hasta"><Input type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} data-testid="rep-hasta" /></Campo>
          <Campo etiqueta="Agrupar">
            <Select value={agrupar} onChange={(e) => setAgrupar(e.target.value as Agrupar)} data-testid="rep-agrupar">
              {Object.entries(AGRUPAR).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
          </Campo>
        </div>
      </Tarjeta>
      {!valido && <Aviso tipo="aviso">La fecha inicial debe ser anterior o igual a la final.</Aviso>}
      {exportar.error && <Aviso tipo="error">{mensajeHumano(exportar.error)}</Aviso>}
      {valido && (q.isPending || q.isError) && <EstadoConsulta q={q} />}
      {t && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="totales-reporte">
            <Cifra rotulo="Venta neta" valor={formatoCOP(t.venta_neta)} />
            <Cifra rotulo="Costo" valor={formatoCOP(t.costo)} />
            <Cifra rotulo="Utilidad" valor={formatoCOP(t.utilidad)} tono={Number(t.utilidad) < 0 ? 'error' : 'ok'} />
            <Cifra rotulo="Margen" valor={t.margen_pct == null ? '—' : formatoPorcentaje(Number(t.margen_pct))} />
          </div>
          <Tarjeta>
            <Tabla columnas={cols} datos={q.data!.filas} vacio="Sin ventas en el periodo." testId="tabla-reporte" />
          </Tarjeta>
        </>
      )}
    </Pagina>
  )
}
