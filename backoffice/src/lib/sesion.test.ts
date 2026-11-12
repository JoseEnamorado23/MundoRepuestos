import { beforeEach, describe, expect, it, vi } from 'vitest'

const tokens = (n: number) => ({ access_token: `a${n}`, refresh_token: `r${n}`, token_type: 'bearer', expira_en: 900 })
const me = { empleado: { id: 'e1', nombres: 'Ana', apellidos: 'Perez', sedes: [] }, permisos: ['ventas.ver'] }

function respuesta(cuerpo: unknown, status = 200) {
  return new Response(JSON.stringify(cuerpo), { status, headers: { 'content-type': 'application/json' } })
}

async function cargar() {
  vi.resetModules()
  return (await import('./sesion')).useSesion
}

beforeEach(() => {
  localStorage.clear()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('sesión', () => {
  it('login guarda el refresh token, carga /auth/me y expone permisos', async () => {
    const f = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) =>
      String((url as Request).url ?? url).endsWith('/auth/login') ? respuesta(tokens(1)) : respuesta(me),
    )
    const useSesion = await cargar()
    await useSesion.getState().entrar('ana', 'clave')
    const s = useSesion.getState()
    expect(s.estado).toBe('autenticado')
    expect(s.tiene('ventas.ver')).toBe(true)
    expect(s.tiene('catalogo.editar')).toBe(false)
    expect(localStorage.getItem('mr.admin.refresh')).toBe('r1')
    expect(f).toHaveBeenCalledTimes(2)
  })

  it('refrescos simultáneos comparten UNA petición y rotan el refresh token', async () => {
    localStorage.setItem('mr.admin.refresh', 'r0')
    const f = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => respuesta(tokens(2)))
    const useSesion = await cargar()
    const [a, b, c] = await Promise.all([useSesion.getState().refrescar(), useSesion.getState().refrescar(), useSesion.getState().refrescar()])
    expect([a, b, c]).toEqual([true, true, true])
    expect(f).toHaveBeenCalledTimes(1)
    expect(localStorage.getItem('mr.admin.refresh')).toBe('r2')
    expect(useSesion.getState().access).toBe('a2')
  })

  it('un refresh rechazado (401) cierra la sesión local', async () => {
    localStorage.setItem('mr.admin.refresh', 'viejo')
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => respuesta({ detail: 'Refresh token inválido.', code: 'no_autenticado' }, 401))
    const useSesion = await cargar()
    expect(await useSesion.getState().refrescar()).toBe(false)
    expect(useSesion.getState().estado).toBe('anonimo')
    expect(localStorage.getItem('mr.admin.refresh')).toBeNull()
  })

  it('sin red al abrir NO se destruye el refresh token', async () => {
    localStorage.setItem('mr.admin.refresh', 'r0')
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'))
    const useSesion = await cargar()
    await useSesion.getState().iniciar()
    expect(useSesion.getState().estado).toBe('anonimo')
    expect(localStorage.getItem('mr.admin.refresh')).toBe('r0')
  })

  it('salir limpia todo aunque la red falle', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      const u = String((url as Request).url ?? url)
      if (u.endsWith('/auth/login')) return respuesta(tokens(1))
      if (u.endsWith('/auth/me')) return respuesta(me)
      throw new TypeError('red')
    })
    const useSesion = await cargar()
    await useSesion.getState().entrar('ana', 'clave')
    await useSesion.getState().salir()
    expect(useSesion.getState().estado).toBe('anonimo')
    expect(useSesion.getState().me).toBeNull()
    expect(localStorage.getItem('mr.admin.refresh')).toBeNull()
  })
})
