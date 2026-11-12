// Inventario: existencias, kardex de un producto, bajo mínimo, entradas, ajustes e importación desde Excel (validar → confirmar).
import { Aviso, Button, Campo, formatoCOP, formatoCantidad, formatoFechaHora, Input, Modal, Select } from '@mundo/ui'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { ColumnDef } from '@tanstack/react-table'
import { Download, Upload } from 'lucide-react'
import { useRef, useState } from 'react'
import { derecha, EstadoConsulta, Insignia, Pagina, Paginador, Pestanas, Tabla, Tarjeta, useDebounced, usePaginacion } from '@/componentes/comunes'
import { api, datos, descargar, guardarArchivo } from '@/lib/api'
import { useBodegas, useSedeActual } from '@/lib/consultas'
import { mensajeHumano } from '@/lib/errores'
import { useSesion } from '@/lib/sesion'
import type { S } from '@mundo/api-client'

type Pest = 'existencias' | 'bajo' | 'movimientos' | 'importar'

// ------------------------------------------------------------------------------------------ kardex
function Kardex({ producto, onCerrar }: { producto: S['ExistenciaOut']; onCerrar: () => void }) {
  const pag = usePaginacion(50)
  const q = useQuery({
    queryKey: ['kardex', producto.producto_id, producto.bodega_id, pag.offset],
    queryFn: () =>
      datos(api.GET('/api/v1/inventario/productos/{producto_id}/kardex', { params: { path: { producto_id: producto.producto_id }, query: { bodega_id: producto.bodega_id, limit: pag.limit, offset: pag.offset } } })),
  })
  return (
    <Modal abierto onCerrar={onCerrar} titulo={`Kardex · ${producto.producto_nombre}`} descripcion={`${producto.sku} · ${producto.bodega_nombre}`} ancho="xl">
      {q.isPending || q.isError ? <EstadoConsulta q={q} /> : (
        <div className="flex flex-col gap-3" data-testid="kardex">
          <Tabla<S['app__modules__inventario__router__MovimientoOut']>
            columnas={[
              { header: 'Fecha', cell: (c) => formatoFechaHora(c.row.original.ocurrido_at) },
              { header: 'Tipo', cell: (c) => <Insignia>{c.row.original.tipo}</Insignia> },
              { header: 'Origen', cell: (c) => c.row.original.origen_tipo },
              { header: 'Cantidad', meta: derecha, cell: (c) => <b className={Number(c.row.original.cantidad) < 0 ? 'num text-error' : 'num'}>{formatoCantidad(c.row.original.cantidad)}</b> },
              { header: 'Costo', meta: derecha, cell: (c) => formatoCOP(c.row.original.costo_unitario) },
              { header: 'Saldo', meta: derecha, cell: (c) => formatoCantidad(c.row.original.saldo_cantidad) },
              { header: 'Costo prom.', meta: derecha, cell: (c) => formatoCOP(c.row.original.costo_promedio_resultante) },
            ] as ColumnDef<S['app__modules__inventario__router__MovimientoOut'], unknown>[]}
            datos={q.data.items}
            vacio="Sin movimientos."
          />
          <Paginador total={q.data.total} limit={pag.limit} offset={pag.offset} onCambiar={pag.setOffset} />
        </div>
      )}
    </Modal>
  )
}

function Existencias({ sedeId }: { sedeId?: string }) {
  const pag = usePaginacion()
  const bodegas = useBodegas()
  const [texto, setTexto] = useState('')
  const [bodega, setBodega] = useState('')
  const [kardex, setKardex] = useState<S['ExistenciaOut'] | null>(null)
  const qd = useDebounced(texto)
  const q = useQuery({
    queryKey: ['existencias', sedeId, bodega, qd, pag.offset],
    queryFn: () => datos(api.GET('/api/v1/inventario/existencias', { params: { query: { sede_id: sedeId, bodega_id: bodega || undefined, q: qd || undefined, limit: pag.limit, offset: pag.offset } } })),
    enabled: !!sedeId,
  })
  const cols: ColumnDef<S['ExistenciaOut'], unknown>[] = [
    { header: 'SKU', cell: (c) => <b>{c.row.original.sku}</b> },
    { header: 'Producto', cell: (c) => c.row.original.producto_nombre },
    { header: 'Bodega', cell: (c) => c.row.original.bodega_codigo },
    { header: 'Cantidad', meta: derecha, cell: (c) => formatoCantidad(c.row.original.cantidad) },
    { header: 'Disponible', meta: derecha, cell: (c) => { const bajo = Number(c.row.original.cantidad_disponible) < Number(c.row.original.stock_minimo); return <b className={bajo ? 'num text-error' : 'num'}>{formatoCantidad(c.row.original.cantidad_disponible)}</b> } },
    { header: 'Costo prom.', meta: derecha, cell: (c) => formatoCOP(c.row.original.costo_promedio) },
  ]
  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <Campo etiqueta="Buscar"><Input value={texto} onChange={(e) => { setTexto(e.target.value); pag.reiniciar() }} data-testid="buscar-existencia" /></Campo>
        <Campo etiqueta="Bodega">
          <Select value={bodega} onChange={(e) => { setBodega(e.target.value); pag.reiniciar() }}>
            <option value="">Todas</option>
            {bodegas.data?.items.map((b) => <option key={b.id} value={b.id}>{b.nombre}</option>)}
          </Select>
        </Campo>
      </div>
      {q.isPending || q.isError ? <EstadoConsulta q={q} /> : (
        <>
          <Tabla columnas={cols} datos={q.data.items} onFila={setKardex} vacio="Sin existencias." testId="tabla-existencias" />
          <Paginador total={q.data.total} limit={pag.limit} offset={pag.offset} onCambiar={pag.setOffset} />
        </>
      )}
      {kardex && <Kardex producto={kardex} onCerrar={() => setKardex(null)} />}
    </div>
  )
}

function BajoMinimo({ sedeId }: { sedeId?: string }) {
  const pag = usePaginacion()
  const q = useQuery({
    queryKey: ['bajo-minimo', sedeId, pag.offset],
    queryFn: () => datos(api.GET('/api/v1/inventario/bajo-minimo', { params: { query: { sede_id: sedeId, limit: pag.limit, offset: pag.offset } } })),
    enabled: !!sedeId,
  })
  if (q.isPending || q.isError) return <EstadoConsulta q={q} />
  return (
    <div className="flex flex-col gap-3">
      <Tabla<S['BajoMinimoOut']>
        columnas={[
          { header: 'SKU', cell: (c) => <b>{c.row.original.sku}</b> },
          { header: 'Producto', cell: (c) => c.row.original.nombre },
          { header: 'Mínimo', meta: derecha, cell: (c) => formatoCantidad(c.row.original.stock_minimo) },
          { header: 'Disponible', meta: derecha, cell: (c) => formatoCantidad(c.row.original.disponible) },
          { header: 'Faltante', meta: derecha, cell: (c) => <b className="num text-error">{formatoCantidad(c.row.original.faltante)}</b> },
        ] as ColumnDef<S['BajoMinimoOut'], unknown>[]}
        datos={q.data.items}
        vacio="Ningún producto por debajo del mínimo."
        testId="tabla-bajo-minimo"
      />
      <Paginador total={q.data.total} limit={pag.limit} offset={pag.offset} onCambiar={pag.setOffset} />
    </div>
  )
}

// ------------------------------------------------------------------------------------------ entradas y ajustes
function BuscadorProducto({ onElegir, elegido }: { onElegir: (p: { id: string; sku: string; nombre: string }) => void; elegido?: string }) {
  const [texto, setTexto] = useState('')
  const qd = useDebounced(texto)
  const q = useQuery({
    queryKey: ['buscar-mov', qd],
    queryFn: () => datos(api.GET('/api/v1/catalogo/productos/buscar', { params: { query: { q: qd, limit: 8 } } })),
    enabled: qd.trim().length >= 2,
  })
  return (
    <div className="flex flex-col gap-1">
      <Campo etiqueta="Producto (SKU, nombre o código)">
        <Input value={texto} onChange={(e) => setTexto(e.target.value)} data-testid="mov-buscar" />
      </Campo>
      {elegido && <p className="text-sm">Elegido: <b data-testid="mov-elegido">{elegido}</b></p>}
      {q.data && q.data.items.length > 0 && (
        <ul className="rounded-lg border-2 border-borde" data-testid="mov-resultados">
          {q.data.items.map((p) => (
            <li key={p.id}>
              <button type="button" className="min-h-11 w-full px-3 text-left hover:bg-superficie2" onClick={() => { onElegir({ id: p.id, sku: p.sku, nombre: p.nombre }); setTexto('') }}>
                <b>{p.sku}</b> · {p.nombre}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function Movimientos() {
  const tieneEntradas = useSesion((s) => s.tiene('inventario.entradas'))
  const tieneAjustes = useSesion((s) => s.tiene('inventario.ajustar'))
  const qc = useQueryClient()
  const bodegas = useBodegas()
  const [tipo, setTipo] = useState<'entrada' | 'ajuste'>(tieneEntradas ? 'entrada' : 'ajuste')
  const [bodega, setBodega] = useState('')
  const [prod, setProd] = useState<{ id: string; sku: string; nombre: string } | null>(null)
  const [cantidad, setCantidad] = useState('')
  const [costo, setCosto] = useState('')
  const [motivo, setMotivo] = useState('')
  const [factura, setFactura] = useState('')
  const [resultado, setResultado] = useState<{ pendiente: boolean } | null>(null)
  const num = (v: string) => v.replace(',', '.').trim()

  const enviar = useMutation({
    mutationFn: async () => {
      setResultado(null)
      if (tipo === 'entrada') {
        return datos(api.POST('/api/v1/inventario/entradas', { body: { bodega_id: bodega, numero_factura: factura || null, observaciones: motivo || null, lineas: [{ producto_id: prod!.id, cantidad: num(cantidad), costo_unitario: num(costo) }] } }))
      }
      return datos(api.POST('/api/v1/inventario/ajustes', { body: { bodega_id: bodega, producto_id: prod!.id, cantidad: num(cantidad), motivo: motivo.trim(), costo_unitario: costo ? num(costo) : null } }))
    },
    onSuccess: (r) => {
      setResultado({ pendiente: 'estado' in (r as object) && (r as { estado?: string }).estado === 'pendiente_aprobacion' })
      setProd(null); setCantidad(''); setCosto(''); setMotivo(''); setFactura('')
      for (const k of ['existencias', 'bajo-minimo', 'inv-solicitudes', 'hoy']) void qc.invalidateQueries({ queryKey: [k] })
    },
  })
  const ok = bodega && prod && num(cantidad) && (tipo === 'entrada' ? num(costo) : motivo.trim())
  return (
    <form className="mx-auto flex max-w-xl flex-col gap-3" onSubmit={(e) => { e.preventDefault(); if (ok) enviar.mutate() }} data-testid="form-movimiento">
      <Pestanas<'entrada' | 'ajuste'> valor={tipo} onCambiar={setTipo} opciones={[...(tieneEntradas ? [{ valor: 'entrada' as const, etiqueta: 'Entrada de mercancía' }] : []), ...(tieneAjustes ? [{ valor: 'ajuste' as const, etiqueta: 'Ajuste' }] : [])]} />
      <Campo etiqueta="Bodega">
        <Select value={bodega} onChange={(e) => setBodega(e.target.value)} data-testid="mov-bodega">
          <option value="">—</option>
          {bodegas.data?.items.map((b) => <option key={b.id} value={b.id}>{b.nombre}</option>)}
        </Select>
      </Campo>
      <BuscadorProducto onElegir={setProd} elegido={prod ? `${prod.sku} · ${prod.nombre}` : undefined} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Campo etiqueta={tipo === 'entrada' ? 'Cantidad que entra' : 'Cantidad (negativa descuenta)'}><Input inputMode="decimal" value={cantidad} onChange={(e) => setCantidad(e.target.value)} data-testid="mov-cantidad" /></Campo>
        <Campo etiqueta={tipo === 'entrada' ? 'Costo unitario' : 'Costo unitario (opcional)'}><Input inputMode="decimal" value={costo} onChange={(e) => setCosto(e.target.value)} data-testid="mov-costo" /></Campo>
      </div>
      {tipo === 'entrada' && <Campo etiqueta="Nº de factura del proveedor"><Input value={factura} onChange={(e) => setFactura(e.target.value)} /></Campo>}
      <Campo etiqueta={tipo === 'ajuste' ? 'Motivo (obligatorio)' : 'Observaciones'}><Input value={motivo} onChange={(e) => setMotivo(e.target.value)} data-testid="mov-motivo" /></Campo>
      {enviar.error && <Aviso tipo="error">{mensajeHumano(enviar.error)}</Aviso>}
      {resultado && (
        <Aviso tipo={resultado.pendiente ? 'aviso' : 'ok'}>
          <span data-testid="mov-resultado">
            {resultado.pendiente ? 'Superó el umbral de la sede: quedó pendiente de aprobación por otro usuario.' : 'Registrado.'}
          </span>
        </Aviso>
      )}
      <Button type="submit" variante="primario" tamano="grande" disabled={!ok || enviar.isPending} data-testid="mov-enviar">Registrar</Button>
    </form>
  )
}

// ------------------------------------------------------------------------------------------ importación
function Importar() {
  const qc = useQueryClient()
  const input = useRef<HTMLInputElement>(null)
  const [validacion, setValidacion] = useState<S['ValidacionOut'] | null>(null)
  const [confirmada, setConfirmada] = useState<S['ImportacionOut'] | null>(null)

  const validar = useMutation({
    mutationFn: async (archivo: File) => {
      const fd = new FormData()
      fd.append('archivo', archivo)
      const { blob } = await descargar('/api/v1/inventario/importaciones/validar', { method: 'POST', body: fd })
      return JSON.parse(await blob.text()) as S['ValidacionOut']
    },
    onMutate: () => { setValidacion(null); setConfirmada(null) },
    onSuccess: setValidacion,
  })
  const confirmar = useMutation({
    mutationFn: () => datos(api.POST('/api/v1/inventario/importaciones/{importacion_id}/confirmar', { params: { path: { importacion_id: validacion!.id } } })),
    onSuccess: (r) => {
      setConfirmada(r)
      setValidacion(null)
      for (const k of ['productos', 'existencias', 'bajo-minimo']) void qc.invalidateQueries({ queryKey: [k] })
    },
  })
  const plantilla = useMutation({
    mutationFn: async () => {
      const { blob, nombre } = await descargar('/api/v1/inventario/importaciones/plantilla')
      guardarArchivo(blob, nombre ?? 'plantilla-importacion.xlsx')
    },
  })

  const errores = validacion?.reporte.filter((f) => f.estado === 'error') ?? []
  const oks = validacion ? validacion.reporte.length - errores.length : 0
  return (
    <div className="flex flex-col gap-4" data-testid="importar">
      <p className="text-suave">
        1) Descarga la plantilla y llénala. 2) Súbela: se valida sin cambiar nada. 3) Si no hay errores, confirma. Reimportar actualiza por SKU, no duplica.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => plantilla.mutate()}><Download className="size-5" /> Descargar plantilla</Button>
        <input ref={input} type="file" accept=".xlsx" hidden data-testid="archivo-excel" onChange={(e) => { const f = e.target.files?.[0]; if (f) validar.mutate(f); e.target.value = '' }} />
        <Button variante="primario" onClick={() => input.current?.click()} disabled={validar.isPending}><Upload className="size-5" /> Subir y validar Excel</Button>
      </div>
      {(validar.error || confirmar.error || plantilla.error) && <Aviso tipo="error">{mensajeHumano(validar.error ?? confirmar.error ?? plantilla.error)}</Aviso>}
      {validacion && (
        <Tarjeta titulo={`Validación de ${validacion.nombre_archivo}`} data-testid="resultado-validacion">
          <p>
            <Insignia tono="ok">{oks} filas correctas</Insignia> <Insignia tono={errores.length ? 'error' : 'neutro'}>{errores.length} con error</Insignia>
          </p>
          {errores.length > 0 && (
            <div className="mt-3">
              <Aviso tipo="error">Corrige el archivo y vuelve a subirlo. No se puede confirmar con errores (todo o nada).</Aviso>
              <div className="mt-2">
                <Tabla<S['FilaReporte']>
                  columnas={[
                    { header: 'Fila', cell: (c) => c.row.original.fila },
                    { header: 'SKU', cell: (c) => c.row.original.sku ?? '—' },
                    { header: 'Problema', cell: (c) => c.row.original.detalle },
                  ] as ColumnDef<S['FilaReporte'], unknown>[]}
                  datos={errores}
                  testId="tabla-errores-importacion"
                />
              </div>
            </div>
          )}
          <div className="mt-3 flex justify-end">
            <Button variante="ok" tamano="grande" disabled={errores.length > 0 || confirmar.isPending} onClick={() => confirmar.mutate()} data-testid="confirmar-importacion">
              Confirmar importación
            </Button>
          </div>
        </Tarjeta>
      )}
      {confirmada && (
        <Aviso tipo="ok"><span data-testid="importacion-confirmada">Importación confirmada: {confirmada.nombre_archivo}.</span></Aviso>
      )}
    </div>
  )
}

export default function Inventario() {
  const { sedeId } = useSedeActual()
  const tiene = useSesion((s) => s.tiene)
  const opciones: { valor: Pest; etiqueta: string }[] = [
    { valor: 'existencias', etiqueta: 'Existencias' },
    { valor: 'bajo', etiqueta: 'Bajo mínimo' },
    ...(tiene('inventario.entradas') || tiene('inventario.ajustar') ? [{ valor: 'movimientos' as const, etiqueta: 'Entradas y ajustes' }] : []),
    ...(tiene('inventario.importar') ? [{ valor: 'importar' as const, etiqueta: 'Importar Excel' }] : []),
  ]
  const [pest, setPest] = useState<Pest>('existencias')
  return (
    <Pagina titulo="Inventario">
      <Pestanas valor={pest} onCambiar={setPest} opciones={opciones} />
      <Tarjeta>
        {pest === 'existencias' && <Existencias sedeId={sedeId} />}
        {pest === 'bajo' && <BajoMinimo sedeId={sedeId} />}
        {pest === 'movimientos' && <Movimientos />}
        {pest === 'importar' && <Importar />}
      </Tarjeta>
    </Pagina>
  )
}
