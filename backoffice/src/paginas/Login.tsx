import { Aviso, Button, Campo, Cargando, Input } from '@mundo/ui'
import { useState, type FormEvent } from 'react'
import { mensajeHumano } from '@/lib/errores'
import { useSesion } from '@/lib/sesion'

export function Login() {
  const entrar = useSesion((s) => s.entrar)
  const [usuario, setUsuario] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)

  async function enviar(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setEnviando(true)
    try {
      await entrar(usuario.trim(), password)
    } catch (err) {
      setError(mensajeHumano(err))
    } finally {
      setEnviando(false)
    }
  }

  return (
    <main className="mx-auto flex min-h-full w-full max-w-md flex-col justify-center gap-6 p-6">
      <div className="text-center">
        <h1 className="text-3xl font-extrabold tracking-tight">
          Mundo<span className="text-marca">Repuestos</span>
        </h1>
        <p className="mt-1 text-suave">Administración</p>
      </div>
      <form onSubmit={enviar} className="flex flex-col gap-4 rounded-xl border-2 border-borde bg-superficie p-5" data-testid="form-login">
        <Campo etiqueta="Usuario">
          <Input autoFocus autoComplete="username" autoCapitalize="none" value={usuario} onChange={(e) => setUsuario(e.target.value)} data-testid="login-usuario" />
        </Campo>
        <Campo etiqueta="Contraseña">
          <Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} data-testid="login-password" />
        </Campo>
        {error && <Aviso tipo="error"><span data-testid="login-error">{error}</span></Aviso>}
        <Button type="submit" variante="primario" tamano="grande" disabled={enviando || !usuario || !password} data-testid="login-entrar">
          {enviando ? <Cargando texto="Entrando…" /> : 'Entrar'}
        </Button>
      </form>
    </main>
  )
}
