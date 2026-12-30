use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};

use serde::{Deserialize, Serialize};
use tauri::{
    AppHandle, Emitter, Manager, Monitor, PhysicalPosition, PhysicalSize, Runtime, State,
    WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent,
};

use crate::{front, popup};

const LABEL: &str = "toast";
const WIDTH: f64 = 372.0;

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Toast {
    title: String,
    body: String,
    kind: String,
    id: String,
    name: String,
    avatar: String,
    target: String,
    #[serde(default)]
    mentions: Vec<String>,
}

#[derive(Default)]
pub struct ToastState {
    queue: Mutex<Vec<Toast>>,
    closing: AtomicBool,
}

#[cfg(windows)]
fn suppressed() -> bool {
    use windows::Win32::UI::Shell::{QUNS_ACCEPTS_NOTIFICATIONS, SHQueryUserNotificationState};
    match unsafe { SHQueryUserNotificationState() } {
        Ok(state) => state != QUNS_ACCEPTS_NOTIFICATIONS,
        Err(_) => false,
    }
}

#[cfg(not(windows))]
fn suppressed() -> bool {
    false
}

#[tauri::command]
pub async fn toast_push<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, ToastState>,
    toast: Toast,
) -> Result<(), String> {
    if suppressed() {
        return Ok(());
    }
    let mut queue = state.queue.lock().map_err(|error| error.to_string())?;
    queue.push(toast);
    if state.closing.load(Ordering::Acquire) {
        return Ok(());
    }
    match app.get_webview_window(LABEL) {
        Some(window) => window.emit("toast", ()).map_err(|error| error.to_string()),
        None => create(&app).map(|_| ()),
    }
}

#[tauri::command]
pub async fn toast_take(state: State<'_, ToastState>) -> Result<Vec<Toast>, String> {
    let mut queue = state.queue.lock().map_err(|error| error.to_string())?;
    Ok(queue.drain(..).collect())
}

#[tauri::command]
pub async fn toast_hovered<R: Runtime>(window: WebviewWindow<R>) -> Result<bool, String> {
    let cursor = window
        .cursor_position()
        .map_err(|error| error.to_string())?;
    let origin = window.outer_position().map_err(|error| error.to_string())?;
    let size = window.outer_size().map_err(|error| error.to_string())?;
    let x = cursor.x - f64::from(origin.x);
    let y = cursor.y - f64::from(origin.y);
    Ok((0.0..f64::from(size.width)).contains(&x) && (0.0..f64::from(size.height)).contains(&y))
}

#[tauri::command]
pub async fn toast_layout<R: Runtime>(
    window: WebviewWindow<R>,
    state: State<'_, ToastState>,
    height: f64,
) -> Result<(), String> {
    let queue = state.queue.lock().map_err(|error| error.to_string())?;
    if height <= 0.0 {
        if queue.is_empty() {
            state.closing.store(true, Ordering::Release);
            return window.destroy().map_err(|error| {
                state.closing.store(false, Ordering::Release);
                error.to_string()
            });
        }
        return window.emit("toast", ()).map_err(|error| error.to_string());
    }
    drop(queue);

    let Some(monitor) = monitor(window.app_handle()) else {
        return Ok(());
    };
    let scale = monitor.scale_factor();
    let area = monitor.work_area();
    let width = (WIDTH * scale).round() as u32;
    let height = ((height * scale).round() as u32).min(area.size.height);
    let x = area.position.x + area.size.width as i32 - width as i32;
    let y = area.position.y + area.size.height as i32 - height as i32;
    window
        .set_size(PhysicalSize::new(width, height))
        .and_then(|_| window.set_position(PhysicalPosition::new(x, y)))
        .and_then(|_| window.show())
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn toast_open<R: Runtime>(app: AppHandle<R>, target: String) -> Result<(), String> {
    front::show_main(&app);
    app.emit_to("main", "toast-open", target)
        .map_err(|error| error.to_string())
}

fn monitor<R: Runtime>(app: &AppHandle<R>) -> Option<Monitor> {
    app.get_webview_window("main")
        .and_then(|main| main.current_monitor().ok().flatten())
        .or_else(|| app.primary_monitor().ok().flatten())
}

fn create<R: Runtime>(app: &AppHandle<R>) -> Result<WebviewWindow<R>, String> {
    let builder = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("toast.html".into()))
        .title("Ludra")
        .inner_size(WIDTH, 96.0)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .resizable(false)
        .skip_taskbar(true)
        .always_on_top(true)
        .focusable(false);
    let window = popup::create(builder).map_err(|error| error.to_string())?;
    let handle = app.clone();
    window.on_window_event(move |event| {
        if matches!(event, WindowEvent::Destroyed) {
            reopen(handle.clone());
        }
    });
    Ok(window)
}

fn reopen<R: Runtime>(app: AppHandle<R>) {
    tauri::async_runtime::spawn(async move {
        let state = app.state::<ToastState>();
        let Ok(queue) = state.queue.lock() else {
            return;
        };
        state.closing.store(false, Ordering::Release);
        if !queue.is_empty() && app.get_webview_window(LABEL).is_none() {
            let _ = create(&app);
        }
    });
}
