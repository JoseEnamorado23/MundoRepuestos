// Ficha de producto: datos, códigos de barras, referencias, compatibilidades, imágenes y precio.
import { Aviso, Button, Campo, formatoCOP, formatoFechaHora, Input, Modal, Select } from '@mundo/ui'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Trash2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { Insignia, Pestanas, Rejilla, Vacio, EstadoConsulta } from '@/componentes/comunes'
import { api, datos, descargar } from '@/lib/api'
import { useCategorias, useMarcas } from '@/lib/consultas'
import { mensajeHumano } from '@/lib/errores'
import { useSesion } from '@/lib/sesion'

type Sec = 'datos' | 'codigos' | 'referencias' | 'compat' | 'imagenes' | 'precio'

function useInvalidar() {
  const qc = useQueryClient()
  return () => {
    void qc.invalidateQueries({ queryKey: ['productos'] })
    void qc.invalidateQueries({ queryKey: ['producto'] })
  }
}

function Error({ e }: { e: unknown }) {
  return e ? <Aviso tipo="error">{mensajeHumano(e)}</Aviso> : null
}

// ------------------------------------------------------------------------------------------ datos
function Datos({ id }: { id: string }) {
  const editar = useSesion((s) => s.tiene('catalogo.editar'))
  const invalidar = useInvalidar()
  const cats = useCategorias()
  const marcas = useMarcas()
  const q = useQuery({
    queryKey: ['producto', id],
    queryFn: () => datos(api.GET('/api/v1/catalogo/productos/{producto_id}', { params: { path: { producto_id: id } } })),
  })
  const [f, setF] = useState<{ nombre?: string; descripcion?: string; categoria_id?: string; marca_id?: string; stock_minimo?: string }>({})
  const guardar = useMutation({
    mutationFn: () =>
      datos(
        api.PATCH('/api/v1/catalogo/productos/{producto_id}', {
          params: { path: { producto_id: id } },
          body: { ...f, marca_id: f.marca_id === '' ? null : f.marca_id },
        }),
      ),
    onSuccess: () => { setF({}); invalidar() },
  })
  const activo = useMutation({
    mutationFn: (a: boolean) =>
      datos(api.POST(a ? '/api/v1/catalogo/productos/{producto_id}/activar' : '/api/v1/catalogo/productos/{producto_id}/desactivar', { params: { path: { producto_id: id } } })),
    onSuccess: invalidar,
  })
  if (q.isPending || q.isError) return <EstadoConsulta q={q} />
  const p = q.data
  const v = <K extends keyof typeof f>(k: K, base: string | null | undefined) => (f[k] ?? base ?? '') as string
  return (
    <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); guardar.mutate() }}>
      <div className="flex items-center gap-2">
        <b>{p.sku}</b> <Insignia tono={p.activo ? 'ok' : 'neutro'}>{p.activo ? 'Activo' : 'Inactivo'}</Insignia>
      </div>
      <Rejilla>
        <Campo etiqueta="Nombre"><Input disabled={!editar} value={v('nombre', p.nombre)} onChange={(e) => setF({ ...f, nombre: e.target.value })} data-testid="ficha-nombre" /></Campo>
        <Campo etiqueta="Stock mínimo"><Input disabled={!editar} inputMode="decimal" value={v('stock_minimo', p.stock_minimo)} onChange={(e) => setF({ ...f, stock_minimo: e.target.value })} /></Campo>
        <Campo etiqueta="Categoría">
          <Select disabled={!editar} value={v('categoria_id', p.categoria_id)} onChange={(e) => setF({ ...f, categoria_id: e.target.value })}>
            {cats.data?.items.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
          </Select>
        </Campo>
        <Campo etiqueta="Marca">
          <Select disabled={!editar} value={v('marca_id', p.marca_id)} onChange={(e) => setF({ ...f, marca_id: e.target.value })}>
            <option value="">—</option>
            {marcas.data?.items.map((m) => <option key={m.id} value={m.id}>{m.nombre}</option>)}
          </Select>
        </Campo>
      </Rejilla>
      <Campo etiqueta="Descripción">
        <Input disabled={!editar} value={v('descripcion', p.descripcion)} onChange={(e) => setF({ ...f, descripcion: e.target.value })} />
      </Campo>
      <Error e={guardar.error ?? activo.error} />
      {editar && (
        <div className="flex flex-wrap justify-between gap-2">
          <Button onClick={() => activo.mutate(!p.activo)} disabled={activo.isPending}>{p.activo ? 'Desactivar' : 'Activar'}</Button>
          <Button type="submit" variante="primario" disabled={Object.keys(f).length === 0 || guardar.isPending} data-testid="guardar-ficha">Guardar cambios</Button>
        </div>
      )}
    </form>
  )
}

// ------------------------------------------------------------------------------------------ códigos y referencias
function Codigos({ id }: { id: string }) {
  const editar = useSesion((s) => s.tiene('catalogo.editar'))
  const invalidar = useInvalidar()
  const q = useQuery({
    queryKey: ['producto', id],
    queryFn: () => datos(api.GET('/api/v1/catalogo/productos/{producto_id}', { params: { path: { producto_id: id } } })),
  })
  const [codigo, setCodigo] = useState('')
  const crear = useMutation({
    mutationFn: () => datos(api.POST('/api/v1/catalogo/productos/{producto_id}/codigos-barras', { params: { path: { producto_id: id } }, body: { codigo: codigo.trim(), tipo: 'interno', unidades_por_codigo: 1 } })),
    onSuccess: () => { setCodigo(''); invalidar() },
  })
  const generar = useMutation({
    mutationFn: () => datos(api.POST('/api/v1/catalogo/productos/codigos-barras/generar', { body: { producto_ids: [id] } as never })),
    onSuccess: invalidar,
  })
  const quitar = useMutation({
    mutationFn: (cid: string) => datos(api.DELETE('/api/v1/catalogo/productos/{producto_id}/codigos-barras/{codigo_id}', { params: { path: { producto_id: id, codigo_id: cid } } })),
    onSuccess: invalidar,
  })
  if (q.isPending || q.isError) return <EstadoConsulta q={q} />
  const cs = q.data.codigos_barras ?? []
  return (
    <div className="flex flex-col gap-3">
      {cs.length === 0 && <Vacio texto="Sin códigos de barras." />}
      <ul className="divide-y divide-borde" data-testid="lista-codigos">
        {cs.map((c) => (
          <li key={c.id} className="flex items-center justify-between gap-2 py-2">
            <span><b className="num">{c.codigo}</b> <span className="text-sm text-suave">{c.tipo}{c.es_principal ? ' · principal' : ''}</span></span>
            {editar && <Button tamano="icono" variante="fantasma" aria-label="Quitar código" onClick={() => quitar.mutate(c.id)}><Trash2 className="size-5" /></Button>}
          </li>
        ))}
      </ul>
      <Error e={crear.error ?? quitar.error ?? generar.error} />
      {editar && (
        <div className="flex flex-wrap items-end gap-2">
          <Campo etiqueta="Nuevo código"><Input value={codigo} onChange={(e) => setCodigo(e.target.value)} data-testid="nuevo-codigo" /></Campo>
          <Button variante="primario" disabled={!codigo.trim() || crear.isPending} onClick={() => crear.mutate()} data-testid="agregar-codigo">Agregar</Button>
        </div>
      )}
    </div>
  )
}

function Referencias({ id }: { id: string }) {
  const editar = useSesion((s) => s.tiene('catalogo.editar'))
  const invalidar = useInvalidar()
  const q = useQuery({
    queryKey: ['producto', id],
    queryFn: () => datos(api.GET('/api/v1/catalogo/productos/{producto_id}', { params: { path: { producto_id: id } } })),
  })
  const [ref, setRef] = useState('')
  const [tipo, setTipo] = useState<'oem' | 'original' | 'alterna' | 'equivalente'>('alterna')
  const crear = useMutation({
    mutationFn: () => datos(api.POST('/api/v1/catalogo/productos/{producto_id}/referencias', { params: { path: { producto_id: id } }, body: { tipo, referencia: ref.trim() } })),
    onSuccess: () => { setRef(''); invalidar() },
  })
  const quitar = useMutation({
    mutationFn: (rid: string) => datos(api.DELETE('/api/v1/catalogo/productos/{producto_id}/referencias/{referencia_id}', { params: { path: { producto_id: id, referencia_id: rid } } })),
    onSuccess: invalidar,
  })
  if (q.isPending || q.isError) return <EstadoConsulta q={q} />
  const rs = q.data.referencias ?? []
  return (
    <div className="flex flex-col gap-3">
      {rs.length === 0 && <Vacio texto="Sin referencias." />}
      <ul className="divide-y divide-borde">
        {rs.map((r) => (
          <li key={r.id} className="flex items-center justify-between gap-2 py-2">
            <span><b>{r.referencia}</b> <Insignia>{r.tipo}</Insignia></span>
            {editar && <Button tamano="icono" variante="fantasma" aria-label="Quitar referencia" onClick={() => quitar.mutate(r.id)}><Trash2 className="size-5" /></Button>}
          </li>
        ))}
      </ul>
      <Error e={crear.error ?? quitar.error} />
      {editar && (
        <div className="flex flex-wrap items-end gap-2">
          <Campo etiqueta="Tipo">
            <Select value={tipo} onChange={(e) => setTipo(e.target.value as typeof tipo)}>
              <option value="oem">OEM</option><option value="original">Original</option><option value="alterna">Alterna</option><option value="equivalente">Equivalente</option>
            </Select>
          </Campo>
          <Campo etiqueta="Referencia"><Input value={ref} onChange={(e) => setRef(e.target.value)} data-testid="nueva-referencia" /></Campo>
          <Button variante="primario" disabled={!ref.trim() || crear.isPending} onClick={() => crear.mutate()} data-testid="agregar-referencia">Agregar</Button>
        </div>
      )}
    </div>
  )
}

// ------------------------------------------------------------------------------------------ compatibilidades
function Compatibilidades({ id }: { id: string }) {
  const editar = useSesion((s) => s.tiene('catalogo.editar'))
  const qc = useQueryClient()
  const lista = useQuery({
    queryKey: ['producto', id, 'compat'],
    queryFn: () => datos(api.GET('/api/v1/catalogo/productos/{producto_id}/compatibilidades', { params: { path: { producto_id: id } } })),
  })
  const marcas = useQuery({
    queryKey: ['veh-marcas'],
    queryFn: () => datos(api.GET('/api/v1/catalogo/vehiculos/marcas', { params: { query: { limit: 200 } } })),
  })
  const [marca, setMarca] = useState('')
  const [modelo, setModelo] = useState('')
  const modelos = useQuery({
    queryKey: ['veh-modelos', marca],
    queryFn: () => datos(api.GET('/api/v1/catalogo/vehiculos/modelos', { params: { query: { marca_id: marca, limit: 200 } } })),
    enabled: !!marca,
  })
  const versiones = useQuery({
    queryKey: ['veh-versiones', modelo],
    queryFn: () => datos(api.GET('/api/v1/catalogo/vehiculos/versiones', { params: { query: { modelo_id: modelo, limit: 200 } } })),
    enabled: !!modelo,
  })
  const todas = useQuery({
    queryKey: ['veh-versiones-todas'],
    queryFn: () => datos(api.GET('/api/v1/catalogo/vehiculos/versiones', { params: { query: { limit: 200 } } })),
  })
  const nombre = (vid: string) => todas.data?.items.find((v) => v.id === vid)?.nombre ?? vid.slice(0, 8)
  const asignar = useMutation({
    mutationFn: (vid: string) => datos(api.POST('/api/v1/catalogo/productos/{producto_id}/compatibilidades', { params: { path: { producto_id: id } }, body: { version_ids: [vid] } })),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['producto', id, 'compat'] }),
  })
  const quitar = useMutation({
    mutationFn: (vid: string) => datos(api.DELETE('/api/v1/catalogo/productos/{producto_id}/compatibilidades/{version_id}', { params: { path: { producto_id: id, version_id: vid } } })),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['producto', id, 'compat'] }),
  })
  if (lista.isPending || lista.isError) return <EstadoConsulta q={lista} />
  const asignadas = new Set(lista.data.map((c) => c.version_id))
  return (
    <div className="flex flex-col gap-3">
      {lista.data.length === 0 && <Vacio texto="Sin vehículos asignados." />}
      <ul className="divide-y divide-borde">
        {lista.data.map((c) => (
          <li key={c.version_id} className="flex items-center justify-between gap-2 py-2">
            <span>{nombre(c.version_id)} {c.posicion && <span className="text-sm text-suave">· {c.posicion}</span>}</span>
            {editar && <Button tamano="icono" variante="fantasma" aria-label="Quitar vehículo" onClick={() => quitar.mutate(c.version_id)}><Trash2 className="size-5" /></Button>}
          </li>
        ))}
      </ul>
      <Error e={asignar.error ?? quitar.error} />
      {editar && (
        <Rejilla cols={3}>
          <Campo etiqueta="Marca">
            <Select value={marca} onChange={(e) => { setMarca(e.target.value); setModelo('') }}>
              <option value="">—</option>
              {marcas.data?.items.map((m) => <option key={m.id} value={m.id}>{m.nombre}</option>)}
            </Select>
          </Campo>
          <Campo etiqueta="Modelo">
            <Select value={modelo} onChange={(e) => setModelo(e.target.value)} disabled={!marca}>
              <option value="">—</option>
              {modelos.data?.items.map((m) => <option key={m.id} value={m.id}>{m.nombre}</option>)}
            </Select>
          </Campo>
          <Campo etiqueta="Versión (agrega al elegir)">
            <Select value="" onChange={(e) => e.target.value && asignar.mutate(e.target.value)} disabled={!modelo}>
              <option value="">—</option>
              {versiones.data?.items.filter((v) => !asignadas.has(v.id)).map((v) => <option key={v.id} value={v.id}>{v.nombre} ({v.anio_desde}–{v.anio_hasta ?? '…'})</option>)}
            </Select>
          </Campo>
        </Rejilla>
      )}
    </div>
  )
}

// ------------------------------------------------------------------------------------------ imágenes
function Imagenes({ id }: { id: string }) {
  const editar = useSesion((s) => s.tiene('catalogo.editar'))
  const qc = useQueryClient()
  const input = useRef<HTMLInputElement>(null)
  const q = useQuery({
    queryKey: ['producto', id, 'imagenes'],
    queryFn: () => datos(api.GET('/api/v1/catalogo/productos/{producto_id}/imagenes', { params: { path: { producto_id: id } } })),
  })
  const subir = useMutation({
    mutationFn: async (archivo: File) => {
      const fd = new FormData()
      fd.append('archivo', archivo)
      await descargar(`/api/v1/catalogo/productos/${id}/imagenes`, { method: 'POST', body: fd })
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['producto', id, 'imagenes'] }),
  })
  const quitar = useMutation({
    mutationFn: (iid: string) => datos(api.DELETE('/api/v1/catalogo/productos/{producto_id}/imagenes/{imagen_id}', { params: { path: { producto_id: id, imagen_id: iid } } })),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['producto', id, 'imagenes'] }),
  })
  if (q.isPending || q.isError) return <EstadoConsulta q={q} />
  return (
    <div className="flex flex-col gap-3">
      {q.data.length === 0 && <Vacio texto="Sin imágenes." />}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {q.data.map((i) => (
          <figure key={i.id} className="relative overflow-hidden rounded-lg border-2 border-borde">
            <img src={i.url} alt={i.texto_alternativo ?? ''} className="aspect-square w-full object-cover" />
            {i.es_principal && <span className="absolute left-1 top-1"><Insignia tono="ok">Principal</Insignia></span>}
            {editar && (
              <Button tamano="icono" variante="peligro" className="absolute right-1 top-1 min-h-9 min-w-9" aria-label="Quitar imagen" onClick={() => quitar.mutate(i.id)}>
                <Trash2 className="size-4" />
              </Button>
            )}
          </figure>
        ))}
      </div>
      <Error e={subir.error ?? quitar.error} />
      {editar && (
        <>
          <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) subir.mutate(f); e.target.value = '' }} data-testid="subir-imagen" />
          <Button onClick={() => input.current?.click()} disabled={subir.isPending}>Subir imagen</Button>
        </>
      )}
    </div>
  )
}

// ------------------------------------------------------------------------------------------ precio
function Precio({ id }: { id: string }) {
  const editar = useSesion((s) => s.tiene('precios.editar'))
  const qc = useQueryClient()
  const q = useQuery({
    queryKey: ['producto', id, 'precios'],
    queryFn: () => datos(api.GET('/api/v1/catalogo/productos/{producto_id}/precios', { params: { path: { producto_id: id } } })),
  })
  const [precio, setPrecio] = useState('')
  const [motivo, setMotivo] = useState('')
  const fijar = useMutation({
    mutationFn: () => datos(api.POST('/api/v1/catalogo/productos/{producto_id}/precios', { params: { path: { producto_id: id } }, body: { precio: precio.replace(',', '.'), motivo: motivo.trim() || undefined } })),
    onSuccess: () => { setPrecio(''); setMotivo(''); void qc.invalidateQueries({ queryKey: ['producto', id, 'precios'] }); void qc.invalidateQueries({ queryKey: ['productos'] }) },
  })
  if (q.isPending || q.isError) return <EstadoConsulta q={q} />
  return (
    <div className="flex flex-col gap-3">
      <ul className="divide-y divide-borde" data-testid="historial-precios">
        {q.data.items.map((p) => (
          <li key={p.id} className="flex justify-between py-2">
            <span className="text-sm text-suave">{formatoFechaHora(p.vigente_desde)}{p.vigente_hasta ? ` → ${formatoFechaHora(p.vigente_hasta)}` : ' (vigente)'}</span>
            <b className="num">{formatoCOP(p.precio)}</b>
          </li>
        ))}
      </ul>
      <Error e={fijar.error} />
      {editar && (
        <div className="flex flex-wrap items-end gap-2">
          <Campo etiqueta="Nuevo precio (COP, con IVA)"><Input inputMode="decimal" value={precio} onChange={(e) => setPrecio(e.target.value)} data-testid="nuevo-precio" /></Campo>
          <Campo etiqueta="Motivo"><Input value={motivo} onChange={(e) => setMotivo(e.target.value)} /></Campo>
          <Button variante="primario" disabled={!precio.trim() || fijar.isPending} onClick={() => fijar.mutate()} data-testid="fijar-precio">Fijar precio</Button>
        </div>
      )}
    </div>
  )
}

export function Ficha({ id, nombre, onCerrar }: { id: string; nombre: string; onCerrar: () => void }) {
  const [sec, setSec] = useState<Sec>('datos')
  return (
    <Modal abierto onCerrar={onCerrar} titulo={nombre} ancho="xl">
      <div className="flex flex-col gap-4" data-testid="ficha-producto">
        <Pestanas<Sec>
          valor={sec}
          onCambiar={setSec}
          opciones={[
            { valor: 'datos', etiqueta: 'Datos' },
            { valor: 'codigos', etiqueta: 'Códigos' },
            { valor: 'referencias', etiqueta: 'Referencias' },
            { valor: 'compat', etiqueta: 'Vehículos' },
            { valor: 'imagenes', etiqueta: 'Imágenes' },
            { valor: 'precio', etiqueta: 'Precio' },
          ]}
        />
        {sec === 'datos' && <Datos id={id} />}
        {sec === 'codigos' && <Codigos id={id} />}
        {sec === 'referencias' && <Referencias id={id} />}
        {sec === 'compat' && <Compatibilidades id={id} />}
        {sec === 'imagenes' && <Imagenes id={id} />}
        {sec === 'precio' && <Precio id={id} />}
      </div>
    </Modal>
  )
}
