// Los avisos se cierran solos (informativos ~2,5 s; error más), se cierran con un clic, caben 3 como máximo y un mismo
// aviso repetido no se acumula.
import { DURACION_AVISO_MS, MAX_AVISOS, PilaAvisos } from '@mundo/ui'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAvisos } from './avisos'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function Pila() {
  const items = useAvisos((s) => s.items)
  const quitar = useAvisos((s) => s.quitar)
  return <PilaAvisos items={items} onQuitar={quitar} />
}

let raiz: Root
let cont: HTMLElement
const visibles = () => cont.querySelectorAll('[role="status"],[role="alert"]').length
const avanzar = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms)
  })

beforeEach(() => {
  vi.useFakeTimers()
  useAvisos.setState({ items: [] })
  cont = document.createElement('div')
  document.body.appendChild(cont)
  raiz = createRoot(cont)
  act(() => raiz.render(<Pila />))
})
afterEach(() => {
  act(() => raiz.unmount())
  cont.remove()
  vi.useRealTimers()
})

describe('avisos', () => {
  it('un aviso informativo desaparece solo (~2,5 s) aunque no pase nada más', () => {
    act(() => useAvisos.getState().avisar('Venta retomada.', 'ok'))
    expect(visibles()).toBe(1)
    avanzar(DURACION_AVISO_MS.ok - 100)
    expect(visibles()).toBe(1)
    avanzar(200)
    expect(visibles()).toBe(0)
    expect(useAvisos.getState().items).toHaveLength(0)
  })

  it('un error dura más y se cierra con un clic', () => {
    expect(DURACION_AVISO_MS.error).toBeGreaterThan(DURACION_AVISO_MS.info)
    act(() => useAvisos.getState().avisar('Código no encontrado: 123', 'error'))
    avanzar(DURACION_AVISO_MS.info + 500)
    expect(visibles()).toBe(1) // sigue
    act(() => cont.querySelector<HTMLElement>('[role="alert"]')!.click())
    expect(visibles()).toBe(0)
  })

  it('máximo 3 visibles y el mismo aviso repetido no se acumula', () => {
    act(() => {
      for (let i = 0; i < 10; i++) useAvisos.getState().avisar(`Aviso distinto ${i}`, 'info')
    })
    expect(visibles()).toBe(MAX_AVISOS)
    act(() => {
      for (let i = 0; i < 10; i++) useAvisos.getState().avisar('Código no encontrado: 999', 'error')
    })
    expect(useAvisos.getState().items.filter((a) => a.texto.startsWith('Código'))).toHaveLength(1)
    expect(visibles()).toBeLessThanOrEqual(MAX_AVISOS)
  })

  it('los avisos van arriba a la derecha (no tapan el carrito ni el cobro)', () => {
    act(() => useAvisos.getState().avisar('x', 'info'))
    const pila = cont.querySelector<HTMLElement>('[data-testid="avisos"]')!
    expect(pila.className).toMatch(/\bfixed\b/)
    expect(pila.className).toMatch(/\bright-3\b/)
    expect(pila.className).toMatch(/\btop-3\b/)
    expect(pila.className).not.toMatch(/bottom-/)
  })
})
