use tauri::{AppHandle, Manager, Runtime};

#[tauri::command]
pub fn show_app(app: AppHandle) {
    show_main(&app);
}

pub fn show_main<R: Runtime>(app: &AppHandle<R>) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    #[cfg(windows)]
    crate::webview::webview_memory(window.clone(), false);
    let _ = window.show();
    let _ = window.unminimize();
    let _ = window.set_always_on_top(true);
    let _ = window.set_always_on_top(false);
    let _ = window.set_focus();
}
