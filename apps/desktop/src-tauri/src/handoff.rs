use std::process::{Child, Command};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use tauri::{AppHandle, Manager, State, WebviewWindow};
use windows::Win32::Foundation::{HWND, LPARAM};
use windows::Win32::UI::WindowsAndMessaging::{
    EnumWindows, GetWindowThreadProcessId, IsWindowVisible,
};
use windows::core::BOOL;

const SETUP: &str = "ludra-setup.exe";
const APPEARS_WITHIN: Duration = Duration::from_secs(6);
const POLL: Duration = Duration::from_millis(50);
const PAINT: Duration = Duration::from_millis(700);

#[derive(Default)]
pub struct Handoff(Mutex<Option<Child>>);

#[tauri::command]
pub async fn update_window(
    app: AppHandle,
    window: WebviewWindow,
    language: String,
    alert: bool,
) -> Result<(), String> {
    if cfg!(debug_assertions) {
        return Ok(());
    }
    let child = open(&window, &language, alert)?;
    let process = child.id();
    if let Ok(mut current) = app.state::<Handoff>().0.lock() {
        *current = Some(child);
    }
    let started = Instant::now();
    while started.elapsed() < APPEARS_WITHIN {
        if shown(process) {
            tokio::time::sleep(PAINT).await;
            break;
        }
        tokio::time::sleep(POLL).await;
    }
    Ok(())
}

#[tauri::command]
pub fn update_window_close(handoff: State<Handoff>) {
    if let Some(mut child) = handoff.0.lock().ok().and_then(|mut child| child.take()) {
        let _ = child.kill();
    }
}

fn open(window: &WebviewWindow, language: &str, alert: bool) -> Result<Child, String> {
    let installed = std::env::current_exe().map_err(text)?.with_file_name(SETUP);
    let folder = std::env::temp_dir().join("ludra-setup");
    let copy = folder.join("ludra-update.exe");
    std::fs::create_dir_all(&folder).map_err(text)?;
    std::fs::copy(installed, &copy).map_err(text)?;
    let mut command = Command::new(copy);
    command.current_dir(std::env::temp_dir());
    command.args(["--updating", "--lang", language]);
    if alert {
        command.arg("--alert");
    }
    if let (Ok(position), Ok(size)) = (window.outer_position(), window.outer_size()) {
        let x = position.x + size.width as i32 / 2;
        let y = position.y + size.height as i32 / 2;
        command.args(["--at", &format!("{x},{y}")]);
    }
    command.spawn().map_err(text)
}

struct Search {
    process: u32,
    found: bool,
}

fn shown(process: u32) -> bool {
    let mut search = Search {
        process,
        found: false,
    };
    let _ = unsafe { EnumWindows(Some(inspect), LPARAM(&raw mut search as isize)) };
    search.found
}

unsafe extern "system" fn inspect(window: HWND, search: LPARAM) -> BOOL {
    let search = unsafe { &mut *(search.0 as *mut Search) };
    let mut owner = 0;
    unsafe { GetWindowThreadProcessId(window, Some(&mut owner)) };
    search.found = owner == search.process && unsafe { IsWindowVisible(window) }.as_bool();
    BOOL::from(!search.found)
}

fn text(error: impl std::fmt::Display) -> String {
    error.to_string()
}
