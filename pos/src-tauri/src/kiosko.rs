//! Modo kiosko: pantalla completa, sin decoraciones y sin poder cerrar la ventana (Alt+F4, botón, barra de tareas)
//! hasta que la interfaz haya verificado a un administrador y llame a `salir_app`.
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{AppHandle, Manager, State, WebviewWindow};

#[derive(Default)]
pub struct EstadoKiosko {
    activo: AtomicBool,
    salida_autorizada: AtomicBool,
}

/// ¿Se debe bloquear la petición de cierre de la ventana? Solo en kiosko y mientras la interfaz no haya
/// autorizado la salida (login de administrador con `admin.configuracion`).
pub fn bloquear_cierre(kiosko: bool, salida_autorizada: bool) -> bool {
    kiosko && !salida_autorizada
}

impl EstadoKiosko {
    pub fn debe_bloquear_cierre(&self) -> bool {
        bloquear_cierre(self.activo.load(Ordering::SeqCst), self.salida_autorizada.load(Ordering::SeqCst))
    }
}

fn ventana(app: &AppHandle) -> Result<WebviewWindow, String> {
    app.get_webview_window("main").ok_or_else(|| "No se encontró la ventana principal".to_string())
}

/// Activa o desactiva el modo kiosko de la ventana principal.
#[tauri::command]
pub fn kiosko_aplicar(app: AppHandle, estado: State<'_, EstadoKiosko>, activo: bool) -> Result<(), String> {
    estado.activo.store(activo, Ordering::SeqCst);
    let v = ventana(&app)?;
    v.set_decorations(!activo).map_err(|e| e.to_string())?;
    v.set_fullscreen(activo).map_err(|e| e.to_string())?;
    v.set_always_on_top(activo).map_err(|e| e.to_string())?;
    Ok(())
}

/// Cierra la aplicación. La interfaz ya verificó al administrador antes de llamar a este comando.
#[tauri::command]
pub fn salir_app(app: AppHandle, estado: State<'_, EstadoKiosko>) {
    estado.salida_autorizada.store(true, Ordering::SeqCst);
    app.exit(0);
}

#[cfg(test)]
mod pruebas {
    use super::*;

    #[test]
    fn sin_kiosko_el_cierre_nunca_se_bloquea() {
        assert!(!bloquear_cierre(false, false));
        assert!(!bloquear_cierre(false, true));
    }

    #[test]
    fn en_kiosko_el_cierre_se_bloquea_hasta_que_se_autoriza_la_salida() {
        assert!(bloquear_cierre(true, false));
        assert!(!bloquear_cierre(true, true));
    }

    #[test]
    fn el_estado_arranca_sin_bloqueo_y_bloquea_al_activar_el_kiosko() {
        let e = EstadoKiosko::default();
        assert!(!e.debe_bloquear_cierre());
        e.activo.store(true, Ordering::SeqCst);
        assert!(e.debe_bloquear_cierre());
        e.salida_autorizada.store(true, Ordering::SeqCst);
        assert!(!e.debe_bloquear_cierre());
    }
}
