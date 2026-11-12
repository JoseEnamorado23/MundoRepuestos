// Modo kiosko e inicio automático (solo en la app de escritorio; en el navegador no hacen nada).
// - Kiosko: pantalla completa, sin decoraciones, y la ventana NO se puede cerrar (Alt+F4, botón, barra de tareas) hasta
//   que la interfaz pida salir tras un login de administrador con `admin.configuracion` (comando `salir_app`).
// - Inicio automático: plugin oficial `tauri-plugin-autostart` (entrada en el registro de inicio de Windows del usuario).
import { enTauri } from '@/storage/almacenamiento'

async function invocar<T>(comando: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core')
  return invoke<T>(comando, args)
}

/** Activa o desactiva el modo kiosko de la ventana. */
export async function aplicarKiosko(activo: boolean): Promise<void> {
  if (!enTauri()) return
  await invocar('kiosko_aplicar', { activo })
}

/** Cierra la aplicación (la interfaz ya verificó al administrador). */
export async function salirDeLaApp(): Promise<void> {
  if (!enTauri()) return
  await invocar('salir_app')
}

export async function autoinicioActivo(): Promise<boolean> {
  if (!enTauri()) return false
  const { isEnabled } = await import('@tauri-apps/plugin-autostart')
  return isEnabled()
}

export async function fijarAutoinicio(activo: boolean): Promise<void> {
  if (!enTauri()) return
  const { enable, disable } = await import('@tauri-apps/plugin-autostart')
  if (activo) await enable()
  else await disable()
}
