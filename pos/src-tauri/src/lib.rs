//! Comandos nativos del POS: almacén seguro de secretos, impresión ESC/POS cruda, modo kiosko e inicio automático.
//! Los bytes ESC/POS los construye el frontend (TypeScript); aquí solo se entregan a la impresora.
mod impresion;
mod kiosko;
mod secretos;

use tauri::{Manager, WindowEvent};
use tauri_plugin_autostart::MacosLauncher;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Inicio automático con Windows (entrada en el registro del usuario); lo activa/desactiva la interfaz.
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, None))
        .manage(kiosko::EstadoKiosko::default())
        .on_window_event(|ventana, evento| {
            if let WindowEvent::CloseRequested { api, .. } = evento {
                if ventana.state::<kiosko::EstadoKiosko>().debe_bloquear_cierre() {
                    api.prevent_close();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            secretos::secreto_leer,
            secretos::secreto_guardar,
            secretos::secreto_borrar,
            impresion::imprimir_raw,
            impresion::abrir_cajon,
            kiosko::kiosko_aplicar,
            kiosko::salir_app,
        ])
        .run(tauri::generate_context!())
        .expect("error al iniciar MundoRepuestos POS");
}
