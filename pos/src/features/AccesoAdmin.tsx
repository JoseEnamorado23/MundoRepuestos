import { useMutation } from '@tanstack/react-query'
import { ShieldCheck } from 'lucide-react'
import { useState, type FormEvent, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { verificarAdministrador } from '@/api/pos'
import { Aviso, Button, Campo, Input, Modal } from '@/components/ui'
import { mensajeHumano } from '@/lib/errores'
import { adminVigente, useAccesoAdmin } from '@/stores/accesoAdmin'
import { estaConfigurado, useConfig } from '@/stores/config'

/** Usuario y contraseña de un ADMINISTRADOR (backoffice) contra el servidor actual; exige `admin.configuracion`. */
export function FormularioAdmin({ onConcedido, onCancelar }: { onConcedido: () => void; onCancelar: () => void }) {
  const conceder = useAccesoAdmin((s) => s.conceder)
  const [usuario, setUsuario] = useState('')
  const [clave, setClave] = useState('')
  const m = useMutation({
    mutationFn: () => verificarAdministrador(usuario.trim(), clave),
    onSuccess: () => {
      conceder()
      setClave('')
      onConcedido()
    },
    onError: () => setClave(''),
  })
  function enviar(e: FormEvent) {
    e.preventDefault()
    if (usuario.trim() && clave && !m.isPending) m.mutate()
  }
  return (
    <form onSubmit={enviar} className="flex flex-col gap-4" data-testid="acceso-admin">
      <Campo etiqueta="Usuario de administrador">
        <Input
          autoFocus
          autoComplete="off"
          value={usuario}
          onChange={(e) => setUsuario(e.target.value)}
          aria-label="Usuario de administrador"
          data-testid="admin-usuario"
        />
      </Campo>
      <Campo etiqueta="Contraseña" ayuda="Se verifica contra el servidor de la tienda; no se guarda.">
        <Input
          type="password"
          autoComplete="off"
          value={clave}
          onChange={(e) => setClave(e.target.value)}
          aria-label="Contraseña de administrador"
          data-testid="admin-clave"
        />
      </Campo>
      {m.isError && (
        <Aviso tipo="error">
          <span data-testid="admin-error">{mensajeHumano(m.error)}</span>
        </Aviso>
      )}
      <div className="flex justify-end gap-3">
        <Button onClick={onCancelar}>Cancelar</Button>
        <Button type="submit" variante="primario" disabled={!usuario.trim() || !clave || m.isPending} data-testid="admin-entrar">
          <ShieldCheck className="size-5" aria-hidden /> Entrar
        </Button>
      </div>
    </form>
  )
}

/**
 * Puerta de la configuración del equipo. Primera ejecución (sin configurar): entra directo. Ya configurado: exige el
 * login de un administrador; la autorización vale unos minutos y solo vive en memoria.
 */
export function RequiereAdmin({ children }: { children: ReactNode }) {
  const navegar = useNavigate()
  const configurado = useConfig(estaConfigurado)
  const hasta = useAccesoAdmin((s) => s.hasta)
  if (!configurado || adminVigente(hasta)) return <>{children}</>
  return (
    <main className="mx-auto flex max-w-md flex-col gap-5 p-6">
      <div>
        <h1 className="text-3xl font-bold">Configuración del equipo</h1>
        <p className="text-suave">Solo un administrador puede cambiar el servidor, la impresora o volver a registrar este equipo.</p>
      </div>
      <div className="rounded-xl border-2 border-borde bg-superficie p-5">
        <FormularioAdmin onConcedido={() => {}} onCancelar={() => navegar(-1)} />
      </div>
    </main>
  )
}

/** Mismo formulario dentro de un modal (p. ej. para salir de la app en modo kiosko). */
export function ModalAdmin({ abierto, titulo, onConcedido, onCancelar }: { abierto: boolean; titulo: string; onConcedido: () => void; onCancelar: () => void }) {
  return (
    <Modal abierto={abierto} onCerrar={onCancelar} titulo={titulo} descripcion="Requiere un administrador con el permiso de configurar el equipo." ancho="sm">
      {abierto && <FormularioAdmin onConcedido={onConcedido} onCancelar={onCancelar} />}
    </Modal>
  )
}
