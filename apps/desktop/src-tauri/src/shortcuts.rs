use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;
use tauri::{AppHandle, Emitter};

const INTERVAL: Duration = Duration::from_millis(20);
const ACTIONS: [&str; 2] = ["mute", "deafen"];
const MAX_KEYS: usize = 8;

static GENERATION: AtomicU64 = AtomicU64::new(0);

#[derive(serde::Deserialize)]
pub struct Shortcut {
    action: String,
    keys: Vec<u16>,
}

#[tauri::command]
pub fn set_shortcuts(app: AppHandle, shortcuts: Vec<Shortcut>) {
    let generation = GENERATION.fetch_add(1, Ordering::SeqCst) + 1;
    let mut shortcuts: Vec<Shortcut> = shortcuts
        .into_iter()
        .filter(|shortcut| {
            (1..=MAX_KEYS).contains(&shortcut.keys.len())
                && ACTIONS.contains(&shortcut.action.as_str())
        })
        .collect();
    shortcuts.truncate(ACTIONS.len());
    if !shortcuts.is_empty() {
        std::thread::spawn(move || watch(app, shortcuts, generation));
    }
}

fn watch(app: AppHandle, shortcuts: Vec<Shortcut>, generation: u64) {
    let mut held: Vec<bool> = shortcuts.iter().map(pressed).collect();
    while GENERATION.load(Ordering::SeqCst) == generation {
        std::thread::sleep(INTERVAL);
        let down: Vec<bool> = shortcuts.iter().map(pressed).collect();
        for (index, shortcut) in shortcuts.iter().enumerate() {
            let shadowed = shortcuts.iter().zip(&down).any(|(other, &active)| {
                active
                    && other.keys.len() > shortcut.keys.len()
                    && shortcut.keys.iter().all(|key| other.keys.contains(key))
            });
            if down[index] && !held[index] && !shadowed {
                let _ = app.emit_to("main", "shortcut", &shortcut.action);
            }
        }
        held = down;
    }
}

fn pressed(shortcut: &Shortcut) -> bool {
    shortcut.keys.iter().all(|&key| key_down(key))
}

#[cfg(windows)]
fn key_down(key: u16) -> bool {
    use windows::Win32::UI::Input::KeyboardAndMouse::GetAsyncKeyState;

    (unsafe { GetAsyncKeyState(i32::from(key)) }) < 0
}

#[cfg(not(windows))]
fn key_down(_: u16) -> bool {
    false
}
