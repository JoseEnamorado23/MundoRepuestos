// Administración: empleados, matriz de roles (solo lectura), cajas y dispositivos POS (el token se muestra UNA vez),
// políticas de autorización por sede y parámetros de la sede.
import { Aviso, Button, Campo, formatoFechaHora, Input, Modal, Select } from '@mundo/ui'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { ColumnDef } from '@tanstack/react-table'
import { Copy, Plus } from 'lucide-react'
import { useState } from 'react'
import { EstadoConsulta, Insignia, Pagina, Pestanas, Rejilla, Tabla, Tarjeta, useDebounced } from '@/componentes/comunes'
import { api, datos } from '@/lib/api'
import { useCajas, useSedeActual } from '@/lib/consultas'
import { mensajeHumano } from '@/lib/errores'
import { useSesion } from '@/lib/sesion'
import type { S } from '@mundo/api-client'

type Pest = 'empleados' | 'roles' | 'dispositivos' | 'politicas' | 'config'

// ------------------------------------------------------------------------------------------ empleados
function NuevoEmpleado({ onCerrar }: { onCerrar: () => void }) {
  const qc = useQueryClient()
  const roles = useQuery({ queryKey: ['roles'], queryFn: () => datos(api.GET('/api/v1/roles')) })
  const { sedeId } = useSedeActual()
  const [f, setF] = useState({ numero_documento: '', nombres: '', apellidos: '', usuario: '', password: '', codigo_carne: '', rol: '' })
  const crear = useMutation({
    mutationFn: () =>
      datos(
        api.POST('/api/v1/empleados', {
          body: {
            tipo_documento_codigo: '13',
            numero_documento: f.numero_documento.trim(),
            nombres: f.nombres.trim(),
            apellidos: f.apellidos.trim(),
            usuario: f.usuario.trim() || null,
            password: f.password || null,
            codigo_carne: f.codigo_carne.trim() || null,
            roles: f.rol ? [f.rol] : [],
            sedes: sedeId ? [sedeId] : [],
          },
        }),
      ),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['empleados-lista'] }); onCerrar() },
  })
  const ok = f.numero_documento.trim() && f.nombres.trim() && f.apellidos.trim()
  return (
    <Modal abierto onCerrar={onCerrar} titulo="Nuevo empleado" ancho="md">
      <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); if (ok) crear.mutate() }}>
        <Rejilla>
          <Campo etiqueta="Cédula"><Input autoFocus value={f.numero_documento} onChange={(e) => setF({ ...f, numero_documento: e.target.value })} /></Campo>
          <Campo etiqueta="Carné (opcional)"><Input value={f.codigo_carne} onChange={(e) => setF({ ...f, codigo_carne: e.target.value })} /></Campo>
          <Campo etiqueta="Nombres"><Input value={f.nombres} onChange={(e) => setF({ ...f, nombres: e.target.value })} /></Campo>
          <Campo etiqueta="Apellidos"><Input value={f.apellidos} onChange={(e) => setF({ ...f, apellidos: e.target.value })} /></Campo>
          <Campo etiqueta="Usuario de backoffice (opcional)"><Input autoCapitalize="none" value={f.usuario} onChange={(e) => setF({ ...f, usuario: e.target.value })} /></Campo>
          <Campo etiqueta="Contraseña (si tiene usuario)"><Input type="password" autoComplete="new-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Campo>
        </Rejilla>
        <Campo etiqueta="Rol">
          <Select value={f.rol} onChange={(e) => setF({ ...f, rol: e.target.value })}>
            <option value="">Sin rol</option>
            {roles.data?.map((r) => <option key={r.codigo} value={r.codigo}>{r.nombre}</option>)}
          </Select>
        </Campo>
        <p className="text-sm text-suave">El PIN del POS se asigna después desde la ficha del empleado.</p>
        {crear.error && <Aviso tipo="error">{mensajeHumano(crear.error)}</Aviso>}
        <div className="flex justify-end gap-2">
          <Button onClick={onCerrar}>Cancelar</Button>
          <Button type="submit" variante="primario" disabled={!ok || crear.isPending}>Crear</Button>
        </div>
      </form>
    </Modal>
  )
}

function FichaEmpleado({ emp, onCerrar }: { emp: S['EmpleadoOut']; onCerrar: () => void }) {
  const qc = useQueryClient()
  const roles = useQuery({ queryKey: ['roles'], queryFn: () => datos(api.GET('/api/v1/roles')) })
  const [rolesSel, setRolesSel] = useState<string[]>(emp.roles ?? [])
  const [pin, setPin] = useState('')
  const [pass, setPass] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const invalidar = () => void qc.invalidateQueries({ queryKey: ['empleados-lista'] })
  const params = { path: { empleado_id: emp.id } }
  const guardarRoles = useMutation({ mutationFn: () => datos(api.PUT('/api/v1/empleados/{empleado_id}/roles', { params, body: { roles: rolesSel } })), onSuccess: () => { setMsg('Roles guardados.'); invalidar() } })
  const guardarPin = useMutation({ mutationFn: () => datos(api.POST('/api/v1/empleados/{empleado_id}/pin', { params, body: { pin } })), onSuccess: () => { setPin(''); setMsg('PIN actualizado.') } })
  const guardarPass = useMutation({ mutationFn: () => datos(api.POST('/api/v1/empleados/{empleado_id}/password', { params, body: { password: pass } })), onSuccess: () => { setPass(''); setMsg('Contraseña actualizada.') } })
  const activo = useMutation({ mutationFn: () => datos(api.PATCH('/api/v1/empleados/{empleado_id}/activo', { params, body: { activo: !emp.activo } })), onSuccess: () => { invalidar(); onCerrar() } })
  const err = guardarRoles.error ?? guardarPin.error ?? guardarPass.error ?? activo.error
  return (
    <Modal abierto onCerrar={onCerrar} titulo={`${emp.nombres} ${emp.apellidos}`} descripcion={`CC ${emp.numero_documento}${emp.usuario ? ` · usuario ${emp.usuario}` : ''}`} ancho="md">
      <div className="flex flex-col gap-4">
        <div>
          <h3 className="mb-1 font-bold">Roles</h3>
          <div className="flex flex-wrap gap-3">
            {roles.data?.map((r) => (
              <label key={r.codigo} className="flex min-h-11 items-center gap-2">
                <input type="checkbox" className="size-5" checked={rolesSel.includes(r.codigo)} onChange={(e) => setRolesSel(e.target.checked ? [...rolesSel, r.codigo] : rolesSel.filter((x) => x !== r.codigo))} />
                {r.nombre}
              </label>
            ))}
          </div>
          <Button className="mt-2" onClick={() => guardarRoles.mutate()} disabled={guardarRoles.isPending}>Guardar roles</Button>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <Campo etiqueta="Nuevo PIN del POS (6 dígitos)"><Input inputMode="numeric" maxLength={6} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} /></Campo>
          <Button disabled={pin.length !== 6 || guardarPin.isPending} onClick={() => guardarPin.mutate()}>Cambiar PIN</Button>
        </div>
        {emp.usuario && (
          <div className="flex flex-wrap items-end gap-2">
            <Campo etiqueta="Nueva contraseña"><Input type="password" autoComplete="new-password" value={pass} onChange={(e) => setPass(e.target.value)} /></Campo>
            <Button disabled={pass.length < 8 || guardarPass.isPending} onClick={() => guardarPass.mutate()}>Cambiar contraseña</Button>
          </div>
        )}
        {msg && <Aviso tipo="ok">{msg}</Aviso>}
        {err && <Aviso tipo="error">{mensajeHumano(err)}</Aviso>}
        <div className="flex justify-between">
          <Button variante={emp.activo ? 'peligro' : 'ok'} onClick={() => activo.mutate()} disabled={activo.isPending}>{emp.activo ? 'Desactivar' : 'Activar'}</Button>
          <Button onClick={onCerrar}>Cerrar</Button>
        </div>
      </div>
    </Modal>
  )
}

function Empleados() {
  const [texto, setTexto] = useState('')
  const [nuevo, setNuevo] = useState(false)
  const [ficha, setFicha] = useState<S['EmpleadoOut'] | null>(null)
  const qd = useDebounced(texto)
  const q = useQuery({
    queryKey: ['empleados-lista', 'admin', qd],
    queryFn: () => datos(api.GET('/api/v1/empleados', { params: { query: { q: qd || undefined, limite: 200 } } })),
  })
  const cols: ColumnDef<S['EmpleadoOut'], unknown>[] = [
    { header: 'Nombre', cell: (c) => <b>{c.row.original.nombres} {c.row.original.apellidos}</b> },
    { header: 'Cédula', cell: (c) => c.row.original.numero_documento },
    { header: 'Usuario', cell: (c) => c.row.original.usuario ?? '—' },
    { header: 'Roles', cell: (c) => (c.row.original.roles ?? []).join(', ') || '—' },
    { header: 'Estado', cell: (c) => <Insignia tono={c.row.original.activo ? 'ok' : 'neutro'}>{c.row.original.activo ? 'Activo' : 'Inactivo'}</Insignia> },
  ]
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end gap-3">
        <Campo etiqueta="Buscar" className="min-w-56 flex-1"><Input value={texto} onChange={(e) => setTexto(e.target.value)} /></Campo>
        <Button variante="primario" onClick={() => setNuevo(true)} data-testid="nuevo-empleado"><Plus className="size-5" /> Nuevo empleado</Button>
      </div>
      {q.isPending || q.isError ? <EstadoConsulta q={q} /> : <Tabla columnas={cols} datos={q.data} onFila={setFicha} vacio="Sin empleados." testId="tabla-empleados" />}
      {nuevo && <NuevoEmpleado onCerrar={() => setNuevo(false)} />}
      {ficha && <FichaEmpleado emp={ficha} onCerrar={() => setFicha(null)} />}
    </div>
  )
}

// ------------------------------------------------------------------------------------------ roles (solo lectura)
function Roles() {
  const q = useQuery({ queryKey: ['roles-matriz'], queryFn: () => datos(api.GET('/api/v1/roles/matriz')) })
  if (q.isPending || q.isError) return <EstadoConsulta q={q} />
  const { roles, permisos } = q.data
  const modulos = [...new Set(permisos.map((p) => p.modulo))]
  return (
    <div className="flex flex-col gap-3">
      <p className="text-suave">Vista de solo lectura. Los roles y permisos se definen en migraciones (ver <code>docs/permisos.md</code>).</p>
      <div className="overflow-x-auto" data-testid="matriz-roles">
        <table className="min-w-max border-collapse text-sm">
          <thead>
            <tr>
              <th className="sticky left-0 border-b-2 border-borde bg-superficie px-2 py-2 text-left">Permiso</th>
              {roles.map((r) => <th key={r.codigo} className="border-b-2 border-borde px-2 py-2 text-center">{r.nombre}</th>)}
            </tr>
          </thead>
          <tbody>
            {modulos.map((m) => (
              <>
                <tr key={`m-${m}`}><td colSpan={roles.length + 1} className="bg-superficie2 px-2 py-1 text-xs font-bold uppercase tracking-wide text-suave">{m}</td></tr>
                {permisos.filter((p) => p.modulo === m).map((p) => (
                  <tr key={p.codigo} className="border-b border-borde">
                    <td className="sticky left-0 bg-superficie px-2 py-1.5" title={p.descripcion}>{p.codigo}</td>
                    {roles.map((r) => <td key={r.codigo} className="px-2 py-1.5 text-center">{r.permisos.includes(p.codigo) ? '●' : ''}</td>)}
                  </tr>
                ))}
              </>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

// ------------------------------------------------------------------------------------------ cajas y dispositivos
function Dispositivos() {
  const qc = useQueryClient()
  const cajas = useCajas()
  const q = useQuery({ queryKey: ['dispositivos'], queryFn: () => datos(api.GET('/api/v1/cajas/dispositivos')) })
  const [caja, setCaja] = useState('')
  const [nombre, setNombre] = useState('')
  const [token, setToken] = useState<S['DispositivoCreadoOut'] | null>(null)
  const [copiado, setCopiado] = useState(false)
  const crear = useMutation({
    mutationFn: () => datos(api.POST('/api/v1/cajas/dispositivos', { body: { caja_id: caja, nombre: nombre.trim() } })),
    onSuccess: (d) => { setToken(d); setNombre(''); setCopiado(false); void qc.invalidateQueries({ queryKey: ['dispositivos'] }) },
  })
  const revocar = useMutation({
    mutationFn: (id: string) => datos(api.POST('/api/v1/cajas/dispositivos/{dispositivo_id}/revocar', { params: { path: { dispositivo_id: id } } })),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['dispositivos'] }),
  })
  const nombreCaja = (id: string | null) => cajas.data?.find((c) => c.id === id)?.nombre ?? '—'
  return (
    <div className="flex flex-col gap-4">
      {cajas.data && (
        <div className="flex flex-wrap gap-2" data-testid="lista-cajas">
          {cajas.data.map((c) => <Insignia key={c.id} tono={c.activo ? 'info' : 'neutro'}>{c.codigo} · {c.nombre}</Insignia>)}
        </div>
      )}
      {q.isPending || q.isError ? <EstadoConsulta q={q} /> : (
        <Tabla<S['DispositivoOut']>
          columnas={[
            { header: 'Dispositivo', cell: (c) => <b>{c.row.original.nombre}</b> },
            { header: 'Caja', cell: (c) => nombreCaja(c.row.original.caja_id) },
            { header: 'Creado', cell: (c) => formatoFechaHora(c.row.original.created_at) },
            { header: 'Estado', cell: (c) => <Insignia tono={c.row.original.estado === 'activo' ? 'ok' : 'error'}>{c.row.original.estado}</Insignia> },
            { id: 'acciones', header: '', cell: (c) => c.row.original.estado === 'activo' ? <Button variante="peligro" onClick={() => revocar.mutate(c.row.original.id)} data-testid="revocar-dispositivo">Revocar</Button> : null },
          ] as ColumnDef<S['DispositivoOut'], unknown>[]}
          datos={q.data}
          vacio="No hay dispositivos registrados."
          testId="tabla-dispositivos"
        />
      )}
      <Tarjeta titulo="Registrar un POS">
        <div className="flex flex-wrap items-end gap-2">
          <Campo etiqueta="Caja">
            <Select value={caja} onChange={(e) => setCaja(e.target.value)} data-testid="dispositivo-caja">
              <option value="">—</option>
              {cajas.data?.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
            </Select>
          </Campo>
          <Campo etiqueta="Nombre del equipo"><Input value={nombre} onChange={(e) => setNombre(e.target.value)} data-testid="dispositivo-nombre" /></Campo>
          <Button variante="primario" disabled={!caja || !nombre.trim() || crear.isPending} onClick={() => crear.mutate()} data-testid="registrar-dispositivo">Registrar</Button>
        </div>
        {(crear.error || revocar.error) && <div className="mt-2"><Aviso tipo="error">{mensajeHumano(crear.error ?? revocar.error)}</Aviso></div>}
      </Tarjeta>
      {token && (
        <Modal abierto bloquear onCerrar={() => setToken(null)} titulo="Token del dispositivo" descripcion="Cópialo ahora: por seguridad no se vuelve a mostrar." ancho="md">
          <div className="flex flex-col gap-3" data-testid="token-dispositivo">
            <Aviso tipo="aviso">Pégalo en la configuración del POS (Ajustes → Equipo). Si lo pierdes, revoca el dispositivo y registra otro.</Aviso>
            <code className="break-all rounded-lg border-2 border-borde bg-superficie2 p-3 text-sm" data-testid="token-valor">{token.token}</code>
            <div className="flex justify-between gap-2">
              <Button onClick={async () => { try { await navigator.clipboard.writeText(token.token); setCopiado(true) } catch { /* sin portapapeles */ } }}>
                <Copy className="size-5" /> {copiado ? 'Copiado' : 'Copiar'}
              </Button>
              <Button variante="primario" onClick={() => setToken(null)} data-testid="cerrar-token">Ya lo guardé</Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}

// ------------------------------------------------------------------------------------------ políticas y configuración
const ETIQUETA_POLITICA = { libre: 'Libre', revision_posterior: 'Revisión posterior', requiere_autorizacion: 'Requiere autorización' } as const
const ACCIONES: Record<string, string> = {
  devolucion: 'Devolución', descuento_mayor: 'Descuento mayor al tope', cambiar_precio: 'Cambio de precio', retiro_caja: 'Retiro de caja',
  diferencia_arqueo: 'Diferencia de arqueo', ajuste_inventario: 'Ajuste de inventario', entrada_inventario: 'Entrada de inventario',
}

function FilaPolitica({ sedeId, accion, valor, editable }: { sedeId: string; accion: string; valor: { politica: keyof typeof ETIQUETA_POLITICA; umbral?: number | null; sobre_umbral?: keyof typeof ETIQUETA_POLITICA | null }; editable: boolean }) {
  const qc = useQueryClient()
  const [politica, setPolitica] = useState(valor.politica)
  const [umbral, setUmbral] = useState(valor.umbral != null ? String(valor.umbral) : '')
  const [sobre, setSobre] = useState<keyof typeof ETIQUETA_POLITICA | ''>(valor.sobre_umbral ?? '')
  const guardar = useMutation({
    mutationFn: () =>
      datos(
        api.PUT('/api/v1/organizacion/politicas-autorizacion/{sede_id}/{accion}', {
          params: { path: { sede_id: sedeId, accion } },
          body: { politica, umbral: umbral ? Number(umbral) : null, sobre_umbral: sobre || null },
        }),
      ),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['politicas', sedeId] }),
  })
  return (
    <div className="rounded-xl border-2 border-borde p-3" data-testid={`politica-${accion}`}>
      <p className="font-bold">{ACCIONES[accion] ?? accion}</p>
      <div className="mt-2 grid items-end gap-3 sm:grid-cols-4">
        <Campo etiqueta={umbral ? 'Hasta el umbral' : 'Política'}>
          <Select disabled={!editable} value={politica} onChange={(e) => setPolitica(e.target.value as typeof politica)}>
            {Object.entries(ETIQUETA_POLITICA).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
        </Campo>
        <Campo etiqueta="Umbral (COP)"><Input disabled={!editable} inputMode="numeric" value={umbral} onChange={(e) => setUmbral(e.target.value.replace(/\D/g, ''))} /></Campo>
        <Campo etiqueta="Por encima del umbral">
          <Select disabled={!editable || !umbral} value={sobre} onChange={(e) => setSobre(e.target.value as typeof sobre)}>
            <option value="">—</option>
            {Object.entries(ETIQUETA_POLITICA).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
        </Campo>
        {editable && <Button onClick={() => guardar.mutate()} disabled={guardar.isPending}>Guardar</Button>}
      </div>
      {!editable && <p className="mt-2 text-sm text-suave">Se gobierna con el umbral de aprobación de inventario (pestaña Configuración).</p>}
      {guardar.error && <div className="mt-2"><Aviso tipo="error">{mensajeHumano(guardar.error)}</Aviso></div>}
    </div>
  )
}

function Politicas() {
  const { sedeId } = useSedeActual()
  const q = useQuery({
    queryKey: ['politicas', sedeId],
    queryFn: () => datos(api.GET('/api/v1/organizacion/politicas-autorizacion/{sede_id}', { params: { path: { sede_id: sedeId! } } })),
    enabled: !!sedeId,
  })
  if (!sedeId || q.isPending || q.isError) return <EstadoConsulta q={q} />
  const editables = ['devolucion', 'descuento_mayor', 'cambiar_precio', 'retiro_caja', 'diferencia_arqueo']
  return (
    <div className="flex flex-col gap-3">
      {Object.entries(q.data as Record<string, never>).map(([accion, valor]) => (
        <FilaPolitica key={`${accion}-${JSON.stringify(valor)}`} sedeId={sedeId} accion={accion} valor={valor} editable={editables.includes(accion)} />
      ))}
    </div>
  )
}

function Configuracion() {
  const { sedeId } = useSedeActual()
  const qc = useQueryClient()
  const q = useQuery({
    queryKey: ['config-sede', sedeId],
    queryFn: () => datos(api.GET('/api/v1/organizacion/configuracion/{sede_id}', { params: { path: { sede_id: sedeId! } } })),
    enabled: !!sedeId,
  })
  const [edit, setEdit] = useState<Record<string, string>>({})
  const guardar = useMutation({
    mutationFn: async (clave: string) => {
      const orig = q.data!.find((c) => c.clave === clave)!
      const txt = edit[clave]!
      const valor = typeof orig.por_defecto === 'boolean' ? txt === 'true' : typeof orig.por_defecto === 'number' ? Number(txt.replace(',', '.')) : txt
      return datos(api.PUT('/api/v1/organizacion/configuracion/{sede_id}/{clave}', { params: { path: { sede_id: sedeId!, clave } }, body: { valor } }))
    },
    onSuccess: (_, clave) => { setEdit(({ [clave]: _x, ...r }) => r); void qc.invalidateQueries({ queryKey: ['config-sede', sedeId] }) },
  })
  if (!sedeId || q.isPending || q.isError) return <EstadoConsulta q={q} />
  return (
    <div className="flex flex-col gap-3" data-testid="config-sede">
      {q.data.map((c) => {
        const actual = edit[c.clave] ?? String(c.valor)
        return (
          <div key={c.clave} className="rounded-xl border-2 border-borde p-3">
            <p className="font-semibold">{c.clave}</p>
            <p className="text-sm text-suave">{c.descripcion}</p>
            <div className="mt-2 flex flex-wrap items-end gap-2">
              {typeof c.por_defecto === 'boolean' ? (
                <Select value={actual} onChange={(e) => setEdit({ ...edit, [c.clave]: e.target.value })}><option value="true">Sí</option><option value="false">No</option></Select>
              ) : (
                <Input value={actual} onChange={(e) => setEdit({ ...edit, [c.clave]: e.target.value })} />
              )}
              <Button disabled={edit[c.clave] === undefined || guardar.isPending} onClick={() => guardar.mutate(c.clave)}>Guardar</Button>
              <span className="text-xs text-suave">por defecto: {String(c.por_defecto)}</span>
            </div>
          </div>
        )
      })}
      {guardar.error && <Aviso tipo="error">{mensajeHumano(guardar.error)}</Aviso>}
    </div>
  )
}

export default function Administracion() {
  const tiene = useSesion((s) => s.tiene)
  const opciones: { valor: Pest; etiqueta: string }[] = [
    ...(tiene('admin.usuarios') ? [{ valor: 'empleados' as const, etiqueta: 'Empleados' }, { valor: 'roles' as const, etiqueta: 'Roles' }] : []),
    ...(tiene('cajas.dispositivos.gestionar') ? [{ valor: 'dispositivos' as const, etiqueta: 'Cajas y POS' }] : []),
    ...(tiene('admin.configuracion') ? [{ valor: 'politicas' as const, etiqueta: 'Políticas' }, { valor: 'config' as const, etiqueta: 'Configuración' }] : []),
  ]
  const [pest, setPest] = useState<Pest>(opciones[0]?.valor ?? 'empleados')
  const actual = opciones.some((o) => o.valor === pest) ? pest : opciones[0]?.valor
  return (
    <Pagina titulo="Administración">
      <Pestanas valor={actual ?? 'empleados'} onCambiar={setPest} opciones={opciones} />
      <Tarjeta>
        {actual === 'empleados' && <Empleados />}
        {actual === 'roles' && <Roles />}
        {actual === 'dispositivos' && <Dispositivos />}
        {actual === 'politicas' && <Politicas />}
        {actual === 'config' && <Configuracion />}
      </Tarjeta>
    </Pagina>
  )
}
