// Avisos de nuevas solicitudes: sonido (WebAudio) y notificación del navegador si el usuario la permitió.

let ctx: AudioContext | null = null

/** Dos pitidos cortos. Si el navegador aún no permite audio (sin gesto del usuario), se ignora en silencio. */
export function pitido() {
  try {
    ctx ??= new AudioContext()
    if (ctx.state === 'suspended') void ctx.resume()
    const t0 = ctx.currentTime
    for (const [i, f] of [880, 1175].entries()) {
      const o = ctx.createOscillator()
      const g = ctx.createGain()
      o.frequency.value = f
      g.gain.setValueAtTime(0.0001, t0 + i * 0.22)
      g.gain.exponentialRampToValueAtTime(0.25, t0 + i * 0.22 + 0.02)
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + i * 0.22 + 0.18)
      o.connect(g).connect(ctx.destination)
      o.start(t0 + i * 0.22)
      o.stop(t0 + i * 0.22 + 0.2)
    }
  } catch {
    /* sin audio */
  }
}

export const notificacionesSoportadas = () => typeof Notification !== 'undefined'
export const permisoNotificaciones = (): NotificationPermission | 'no-soportado' =>
  notificacionesSoportadas() ? Notification.permission : 'no-soportado'

export async function pedirPermisoNotificaciones(): Promise<NotificationPermission | 'no-soportado'> {
  if (!notificacionesSoportadas()) return 'no-soportado'
  return Notification.requestPermission()
}

export function notificar(titulo: string, cuerpo: string, etiqueta?: string) {
  if (!notificacionesSoportadas() || Notification.permission !== 'granted') return
  try {
    const n = new Notification(titulo, { body: cuerpo, tag: etiqueta })
    n.onclick = () => {
      window.focus()
      n.close()
    }
  } catch {
    /* algunos móviles solo permiten notificaciones desde un service worker */
  }
}

/** Preferencia local: avisar con sonido (por defecto sí). */
export const sonidoActivo = (): boolean => {
  try {
    return localStorage.getItem('mr.admin.sonido') !== '0'
  } catch {
    return true
  }
}
export const fijarSonido = (v: boolean) => {
  try {
    localStorage.setItem('mr.admin.sonido', v ? '1' : '0')
  } catch {
    /* sin almacenamiento */
  }
}
