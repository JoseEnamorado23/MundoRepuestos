// Catálogo: productos (búsqueda, alta, ficha, etiquetas en PDF), categorías, marcas y vehículos con sus alias.
import { Aviso, Button, Campo, formatoCOP, formatoCantidad, Input, Modal, Select } from '@mundo/ui'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { ColumnDef } from '@tanstack/react-table'
import { Plus, Printer } from 'lucide-react'
import { useState } from 'react'
import { derecha, EstadoConsulta, Insignia, Pagina, Paginador, Pestanas, Rejilla, Tabla, Tarjeta, useDebounced, usePaginacion } from '@/componentes/comunes'
import { abrirBlob, api, datos, descargar } from '@/lib/api'
import { useCategorias, useMarcas, useSedeActual } from '@/lib/consultas'
import { mensajeHumano } from '@/lib/errores'
import { useSesion } from '@/lib/sesion'
import type { S } from '@mundo/api-client'
import { Ficha } from './catalogo/Ficha'

type Pest = 'productos' | 'categorias' | 'marcas' | 'vehiculos'
type Fila = S['ProductoBuscadoOut']

// ------------------------------------------------------------------------------------------ alta de producto
function NuevoProducto({ onCerrar, onCreado }: { onCerrar: () => void; onCreado: (id: string, nombre: string) => void }) {
  const qc = useQueryClient()
  const cats = useCategorias()
  const marcas = useMarcas()
  const impuestos = useQuery({
    queryKey: ['impuestos'],
    queryFn: () => datos(api.GET('/api/v1/catalogo/impuestos', { params: { query: { limit: 100 } } })),
  })
  const [f, setF] = useState({ sku: '', nombre: '', categoria_id: '', impuesto_id: '', marca_id: '', stock_minimo: '0', codigo: '' })
  const crear = useMutation({
    mutationFn: () =>
      datos(
        api.POST('/api/v1/catalogo/productos', {
          body: {
            sku: f.sku.trim(),
            nombre: f.nombre.trim(),
            categoria_id: f.categoria_id,
            impuesto_id: f.impuesto_id,
            marca_id: f.marca_id || null,
            stock_minimo: f.stock_minimo.replace(',', '.') || '0',
            unidad_codigo: '94',
            es_inventariable: true,
            vendible_pos: true,
            publicado_web: false,
            referencias: [],
            codigos_barras: f.codigo.trim() ? [{ codigo: f.codigo.trim(), tipo: 'interno', unidades_por_codigo: 1, es_principal: true }] : [],
          },
        }),
      ),
    onSuccess: (p) => {
      void qc.invalidateQueries({ queryKey: ['productos'] })
      onCreado(p.id, p.nombre)
    },
  })
  const ok = f.sku.trim() && f.nombre.trim() && f.categoria_id && f.impuesto_id
  return (
    <Modal abierto onCerrar={onCerrar} titulo="Nuevo producto" ancho="md">
      <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); if (ok) crear.mutate() }} data-testid="form-producto">
        <Rejilla>
          <Campo etiqueta="SKU"><Input autoFocus value={f.sku} onChange={(e) => setF({ ...f, sku: e.target.value })} data-testid="producto-sku" /></Campo>
          <Campo etiqueta="Nombre"><Input value={f.nombre} onChange={(e) => setF({ ...f, nombre: e.target.value })} data-testid="producto-nombre" /></Campo>
          <Campo etiqueta="Categoría">
            <Select value={f.categoria_id} onChange={(e) => setF({ ...f, categoria_id: e.target.value })} data-testid="producto-categoria">
              <option value="">—</option>
              {cats.data?.items.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
            </Select>
          </Campo>
          <Campo etiqueta="Impuesto">
            <Select value={f.impuesto_id} onChange={(e) => setF({ ...f, impuesto_id: e.target.value })} data-testid="producto-impuesto">
              <option value="">—</option>
              {impuestos.data?.items.map((i) => <option key={i.id} value={i.id}>{i.nombre}</option>)}
            </Select>
          </Campo>
          <Campo etiqueta="Marca">
            <Select value={f.marca_id} onChange={(e) => setF({ ...f, marca_id: e.target.value })}>
              <option value="">—</option>
              {marcas.data?.items.map((m) => <option key={m.id} value={m.id}>{m.nombre}</option>)}
            </Select>
          </Campo>
          <Campo etiqueta="Stock mínimo"><Input inputMode="decimal" value={f.stock_minimo} onChange={(e) => setF({ ...f, stock_minimo: e.target.value })} /></Campo>
        </Rejilla>
        <Campo etiqueta="Código de barras (opcional)"><Input value={f.codigo} onChange={(e) => setF({ ...f, codigo: e.target.value })} data-testid="producto-codigo" /></Campo>
        {crear.error && <Aviso tipo="error">{mensajeHumano(crear.error)}</Aviso>}
        <div className="flex justify-end gap-2">
          <Button onClick={onCerrar}>Cancelar</Button>
          <Button type="submit" variante="primario" disabled={!ok || crear.isPending} data-testid="crear-producto">Crear</Button>
        </div>
      </form>
    </Modal>
  )
}

// ------------------------------------------------------------------------------------------ etiquetas
function Etiquetas({ ids, onCerrar }: { ids: string[]; onCerrar: () => void }) {
  const [formato, setFormato] = useState<'rollo' | 'carta'>('rollo')
  const [copias, setCopias] = useState('1')
  const generar = useMutation({
    mutationFn: async () => {
      const { blob } = await descargar('/api/v1/catalogo/etiquetas/pdf', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ producto_ids: ids, formato, copias: Math.max(1, Number(copias) || 1) }),
      })
      abrirBlob(blob)
    },
    onSuccess: onCerrar,
  })
  return (
    <Modal abierto onCerrar={onCerrar} titulo="Imprimir etiquetas" descripcion={`${ids.length} producto(s) seleccionado(s)`} ancho="sm">
      <div className="flex flex-col gap-3" data-testid="dialogo-etiquetas">
        <Campo etiqueta="Formato" ayuda="Rollo: 50 × 30 mm, una por página. Carta: 3 × 8 por hoja.">
          <Select value={formato} onChange={(e) => setFormato(e.target.value as 'rollo' | 'carta')} data-testid="etiqueta-formato">
            <option value="rollo">Rollo (50 × 30 mm)</option>
            <option value="carta">Hoja carta (3 × 8)</option>
          </Select>
        </Campo>
        <Campo etiqueta="Copias de cada etiqueta"><Input inputMode="numeric" value={copias} onChange={(e) => setCopias(e.target.value)} data-testid="etiqueta-copias" /></Campo>
        {generar.error && <Aviso tipo="error">{mensajeHumano(generar.error)}</Aviso>}
        <div className="flex justify-end gap-2">
          <Button onClick={onCerrar}>Cancelar</Button>
          <Button variante="primario" disabled={generar.isPending} onClick={() => generar.mutate()} data-testid="generar-etiquetas">
            <Printer className="size-5" /> Generar PDF
          </Button>
        </div>
      </div>
    </Modal>
  )
}

// ------------------------------------------------------------------------------------------ productos
function Productos() {
  const editar = useSesion((s) => s.tiene('catalogo.editar'))
  const { sedeId } = useSedeActual()
  const cats = useCategorias()
  const pag = usePaginacion()
  const [texto, setTexto] = useState('')
  const [cat, setCat] = useState('')
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [ficha, setFicha] = useState<{ id: string; nombre: string } | null>(null)
  const [nuevo, setNuevo] = useState(false)
  const [etiquetas, setEtiquetas] = useState(false)
  const qd = useDebounced(texto)
  const q = useQuery({
    queryKey: ['productos', sedeId, qd, cat, pag.offset],
    queryFn: () =>
      datos(api.GET('/api/v1/catalogo/productos/buscar', { params: { query: { q: qd || undefined, categoria_id: cat || undefined, sede_id: sedeId, limit: pag.limit, offset: pag.offset } } })),
    placeholderData: (prev) => prev,
  })
  const alternar = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const cols: ColumnDef<Fila, unknown>[] = [
    { id: 'sel', header: '', cell: (c) => <input type="checkbox" className="size-5" aria-label="Seleccionar" checked={sel.has(c.row.original.id)} onClick={(e) => e.stopPropagation()} onChange={() => alternar(c.row.original.id)} data-testid="seleccionar-producto" /> },
    { header: 'SKU', cell: (c) => <b>{c.row.original.sku}</b> },
    { header: 'Producto', cell: (c) => <span>{c.row.original.nombre}<span className="block text-xs text-suave">{c.row.original.marca ?? ''} {c.row.original.categoria ? `· ${c.row.original.categoria}` : ''}</span></span> },
    { header: 'Código', cell: (c) => <span className="num">{c.row.original.codigo_barras ?? '—'}</span> },
    { header: 'Stock', meta: derecha, cell: (c) => { const bajo = Number(c.row.original.stock_disponible) < Number(c.row.original.stock_minimo); return <span className={bajo ? 'num font-bold text-error' : 'num'}>{formatoCantidad(c.row.original.stock_disponible)}</span> } },
    { header: 'Precio', meta: derecha, cell: (c) => (c.row.original.precio ? <b className="num">{formatoCOP(c.row.original.precio)}</b> : <Insignia tono="aviso">sin precio</Insignia>) },
  ]
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end gap-3">
        <Campo etiqueta="Buscar (nombre, SKU, código, referencia, vehículo)" className="min-w-64 flex-1">
          <Input value={texto} onChange={(e) => { setTexto(e.target.value); pag.reiniciar() }} placeholder="pastillas spark 2018" data-testid="buscar-producto" />
        </Campo>
        <Campo etiqueta="Categoría">
          <Select value={cat} onChange={(e) => { setCat(e.target.value); pag.reiniciar() }}>
            <option value="">Todas</option>
            {cats.data?.items.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
          </Select>
        </Campo>
        <Button disabled={sel.size === 0} onClick={() => setEtiquetas(true)} data-testid="abrir-etiquetas"><Printer className="size-5" /> Etiquetas ({sel.size})</Button>
        {editar && <Button variante="primario" onClick={() => setNuevo(true)} data-testid="nuevo-producto"><Plus className="size-5" /> Nuevo producto</Button>}
      </div>
      {q.isPending || q.isError ? <EstadoConsulta q={q} /> : (
        <>
          <Tabla columnas={cols} datos={q.data.items} onFila={(p) => setFicha({ id: p.id, nombre: p.nombre })} vacio="No se encontraron productos." testId="tabla-productos" />
          <Paginador total={q.data.total} limit={pag.limit} offset={pag.offset} onCambiar={pag.setOffset} />
        </>
      )}
      {ficha && <Ficha id={ficha.id} nombre={ficha.nombre} onCerrar={() => setFicha(null)} />}
      {nuevo && <NuevoProducto onCerrar={() => setNuevo(false)} onCreado={(id, nombre) => { setNuevo(false); setFicha({ id, nombre }) }} />}
      {etiquetas && <Etiquetas ids={[...sel]} onCerrar={() => setEtiquetas(false)} />}
    </div>
  )
}

// ------------------------------------------------------------------------------------------ categorías y marcas
function Categorias() {
  const editar = useSesion((s) => s.tiene('catalogo.editar'))
  const qc = useQueryClient()
  const q = useCategorias()
  const [nombre, setNombre] = useState('')
  const [padre, setPadre] = useState('')
  const crear = useMutation({
    mutationFn: () => datos(api.POST('/api/v1/catalogo/categorias', { body: { nombre: nombre.trim(), parent_id: padre || null, orden: 0 } })),
    onSuccess: () => { setNombre(''); void qc.invalidateQueries({ queryKey: ['categorias'] }) },
  })
  if (q.isPending || q.isError) return <EstadoConsulta q={q} />
  const nom = (id: string | null) => q.data.items.find((c) => c.id === id)?.nombre ?? '—'
  return (
    <div className="flex flex-col gap-3">
      <Tabla<S['CategoriaOut']>
        columnas={[
          { header: 'Categoría', cell: (c) => <b>{c.row.original.nombre}</b> },
          { header: 'Padre', cell: (c) => nom(c.row.original.parent_id) },
          { header: 'Estado', cell: (c) => <Insignia tono={c.row.original.activo ? 'ok' : 'neutro'}>{c.row.original.activo ? 'Activa' : 'Inactiva'}</Insignia> },
        ] as ColumnDef<S['CategoriaOut'], unknown>[]}
        datos={q.data.items}
      />
      {crear.error && <Aviso tipo="error">{mensajeHumano(crear.error)}</Aviso>}
      {editar && (
        <div className="flex flex-wrap items-end gap-2">
          <Campo etiqueta="Nueva categoría"><Input value={nombre} onChange={(e) => setNombre(e.target.value)} data-testid="nueva-categoria" /></Campo>
          <Campo etiqueta="Dentro de">
            <Select value={padre} onChange={(e) => setPadre(e.target.value)}>
              <option value="">(raíz)</option>
              {q.data.items.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
            </Select>
          </Campo>
          <Button variante="primario" disabled={!nombre.trim() || crear.isPending} onClick={() => crear.mutate()}>Crear</Button>
        </div>
      )}
    </div>
  )
}

function Marcas() {
  const editar = useSesion((s) => s.tiene('catalogo.editar'))
  const qc = useQueryClient()
  const q = useMarcas()
  const [nombre, setNombre] = useState('')
  const crear = useMutation({
    mutationFn: () => datos(api.POST('/api/v1/catalogo/marcas', { body: { nombre: nombre.trim(), es_fabricante_oem: false } })),
    onSuccess: () => { setNombre(''); void qc.invalidateQueries({ queryKey: ['marcas'] }) },
  })
  if (q.isPending || q.isError) return <EstadoConsulta q={q} />
  return (
    <div className="flex flex-col gap-3">
      <Tabla<S['MarcaOut']>
        columnas={[
          { header: 'Marca', cell: (c) => <b>{c.row.original.nombre}</b> },
          { header: 'País', cell: (c) => c.row.original.pais_origen ?? '—' },
          { header: 'Tipo', cell: (c) => (c.row.original.es_fabricante_oem ? 'Fabricante OEM' : 'Comercial') },
          { header: 'Estado', cell: (c) => <Insignia tono={c.row.original.activo ? 'ok' : 'neutro'}>{c.row.original.activo ? 'Activa' : 'Inactiva'}</Insignia> },
        ] as ColumnDef<S['MarcaOut'], unknown>[]}
        datos={q.data.items}
      />
      {crear.error && <Aviso tipo="error">{mensajeHumano(crear.error)}</Aviso>}
      {editar && (
        <div className="flex flex-wrap items-end gap-2">
          <Campo etiqueta="Nueva marca"><Input value={nombre} onChange={(e) => setNombre(e.target.value)} /></Campo>
          <Button variante="primario" disabled={!nombre.trim() || crear.isPending} onClick={() => crear.mutate()}>Crear</Button>
        </div>
      )}
    </div>
  )
}

// ------------------------------------------------------------------------------------------ vehículos
function Vehiculos() {
  const editar = useSesion((s) => s.tiene('catalogo.editar'))
  const qc = useQueryClient()
  const marcas = useQuery({ queryKey: ['veh-marcas'], queryFn: () => datos(api.GET('/api/v1/catalogo/vehiculos/marcas', { params: { query: { limit: 200 } } })) })
  const [marca, setMarca] = useState('')
  const modelos = useQuery({
    queryKey: ['veh-modelos', marca],
    queryFn: () => datos(api.GET('/api/v1/catalogo/vehiculos/modelos', { params: { query: { marca_id: marca || undefined, limit: 200 } } })),
  })
  const alias = useQuery({ queryKey: ['veh-alias'], queryFn: () => datos(api.GET('/api/v1/catalogo/vehiculos/alias', { params: { query: { limit: 200 } } })) })
  const [texto, setTexto] = useState('')
  const [modelo, setModelo] = useState('')
  const crear = useMutation({
    mutationFn: () => datos(api.POST('/api/v1/catalogo/vehiculos/alias', { body: { alias: texto.trim(), modelo_id: modelo } })),
    onSuccess: () => { setTexto(''); void qc.invalidateQueries({ queryKey: ['veh-alias'] }) },
  })
  const nombreModelo = (id: string | null) => modelos.data?.items.find((m) => m.id === id)?.nombre ?? '—'
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Tarjeta titulo="Modelos">
        <Campo etiqueta="Marca">
          <Select value={marca} onChange={(e) => setMarca(e.target.value)}>
            <option value="">Todas</option>
            {marcas.data?.items.map((m) => <option key={m.id} value={m.id}>{m.nombre}</option>)}
          </Select>
        </Campo>
        {modelos.isPending || modelos.isError ? <EstadoConsulta q={modelos} /> : (
          <ul className="mt-2 max-h-96 divide-y divide-borde overflow-y-auto">
            {modelos.data.items.map((m) => <li key={m.id} className="py-1.5">{m.nombre}</li>)}
          </ul>
        )}
      </Tarjeta>
      <Tarjeta titulo="Alias de búsqueda" >
        <p className="mb-2 text-sm text-suave">Cómo escribe la gente un modelo («spark», «chevi spark»). Hace que la búsqueda lo encuentre.</p>
        {alias.isPending || alias.isError ? <EstadoConsulta q={alias} /> : (
          <ul className="max-h-72 divide-y divide-borde overflow-y-auto" data-testid="lista-alias">
            {alias.data.items.map((a) => <li key={a.id} className="flex justify-between py-1.5"><b>{a.alias}</b><span className="text-suave">{nombreModelo(a.modelo_id)}</span></li>)}
          </ul>
        )}
        {crear.error && <Aviso tipo="error">{mensajeHumano(crear.error)}</Aviso>}
        {editar && (
          <div className="mt-3 flex flex-wrap items-end gap-2">
            <Campo etiqueta="Alias"><Input value={texto} onChange={(e) => setTexto(e.target.value)} /></Campo>
            <Campo etiqueta="Modelo">
              <Select value={modelo} onChange={(e) => setModelo(e.target.value)}>
                <option value="">—</option>
                {modelos.data?.items.map((m) => <option key={m.id} value={m.id}>{m.nombre}</option>)}
              </Select>
            </Campo>
            <Button variante="primario" disabled={!texto.trim() || !modelo || crear.isPending} onClick={() => crear.mutate()}>Agregar</Button>
          </div>
        )}
      </Tarjeta>
    </div>
  )
}

export default function Catalogo() {
  const [pest, setPest] = useState<Pest>('productos')
  return (
    <Pagina titulo="Catálogo">
      <Pestanas valor={pest} onCambiar={setPest} opciones={[{ valor: 'productos', etiqueta: 'Productos' }, { valor: 'categorias', etiqueta: 'Categorías' }, { valor: 'marcas', etiqueta: 'Marcas' }, { valor: 'vehiculos', etiqueta: 'Vehículos' }]} />
      <Tarjeta>
        {pest === 'productos' && <Productos />}
        {pest === 'categorias' && <Categorias />}
        {pest === 'marcas' && <Marcas />}
        {pest === 'vehiculos' && <Vehiculos />}
      </Tarjeta>
    </Pagina>
  )
}
