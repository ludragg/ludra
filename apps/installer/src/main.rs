#![windows_subsystem = "windows"]

mod failure;
mod install;
#[cfg(debug_assertions)]
mod rehearsal;
mod release;
#[cfg_attr(debug_assertions, allow(dead_code))]
mod uninstall;

use failure::Failure;
use serde::Serialize;
use std::process::Command;
use tauri::ipc::Channel;
use tauri::window::Color;
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

const FALLBACK_PAGE: &str = "https://github.com/ludragg/ludra/releases";

#[derive(Clone, Serialize)]
#[serde(tag = "step", rename_all = "camelCase")]
pub enum Step {
    Downloading { received: u64, total: u64 },
    Installing,
    Closing,
    Removing,
    Wiping,
}

impl From<uninstall::Stage> for Step {
    fn from(stage: uninstall::Stage) -> Self {
        match stage {
            uninstall::Stage::Closing => Step::Closing,
            uninstall::Stage::Removing => Step::Removing,
            uninstall::Stage::Wiping => Step::Wiping,
        }
    }
}

#[tauri::command]
fn mode() -> &'static str {
    if uninstall::requested() {
        "uninstall"
    } else {
        "install"
    }
}

#[tauri::command]
async fn uninstall(wipe: bool, progress: Channel<Step>) -> Result<(), Failure> {
    #[cfg(debug_assertions)]
    let _ = wipe;
    #[cfg(debug_assertions)]
    return rehearsal::uninstall(progress, rehearsal::outcome().unwrap_or_default()).await;
    #[cfg(not(debug_assertions))]
    tauri::async_runtime::spawn_blocking(move || {
        uninstall::run(wipe, |stage| {
            let _ = progress.send(stage.into());
        })
    })
    .await
    .map_err(|_| Failure::Uninstall)?
}

#[tauri::command]
async fn install(progress: Channel<Step>) -> Result<(), Failure> {
    #[cfg(debug_assertions)]
    if let Some(outcome) = rehearsal::outcome() {
        return rehearsal::install(progress, outcome).await;
    }
    let latest = release::latest().await?;
    let installer = release::download(&latest, |received, total| {
        let _ = progress.send(Step::Downloading { received, total });
    })
    .await?;
    let _ = progress.send(Step::Installing);
    tauri::async_runtime::spawn_blocking(move || install::run(installer))
        .await
        .map_err(|_| Failure::Install)?
}

#[tauri::command]
fn open_ludra(app: AppHandle) -> Result<(), Failure> {
    #[cfg(debug_assertions)]
    if let Some(outcome) = rehearsal::outcome() {
        rehearsal::launch(&outcome)?;
        app.exit(0);
        return Ok(());
    }
    install::launch()?;
    app.exit(0);
    Ok(())
}

fn fallback(app: &AppHandle) {
    if uninstall::requested() {
        if let Some(folder) = install::folder() {
            let _ = Command::new(folder.join("uninstall.exe"))
                .arg("/NATIVE")
                .spawn();
        }
    } else {
        let _ = Command::new("explorer").arg(FALLBACK_PAGE).spawn();
    }
    app.exit(0);
}

fn main() {
    if !cfg!(debug_assertions) && uninstall::requested() && uninstall::relaunch_outside() {
        return;
    }
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(window) = app.get_webview_window("setup") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .invoke_handler(tauri::generate_handler![
            install, open_ludra, mode, uninstall
        ])
        .setup(|app| {
            let window = WebviewWindowBuilder::new(app, "setup", WebviewUrl::default())
                .title("Ludra")
                .inner_size(860.0, 500.0)
                .resizable(false)
                .maximizable(false)
                .decorations(false)
                .center()
                .background_color(Color(8, 8, 10, 255))
                .data_directory(std::env::temp_dir().join("ludra-setup").join("webview"))
                .build();
            if window.is_err() {
                fallback(app.handle());
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("failed to run the Ludra setup")
        .run(|_, event| {
            if let tauri::RunEvent::Exit = event {
                clean_temp();
            }
        });
}

fn clean_temp() {
    use std::os::windows::process::CommandExt;
    let folder = std::env::temp_dir().join("ludra-setup");
    if !folder.is_dir() {
        return;
    }
    let _ = Command::new("cmd")
        .raw_arg(format!(
            "/c ping -n 6 127.0.0.1 >nul & rmdir /s /q \"{}\"",
            folder.display()
        ))
        .creation_flags(0x0800_0000)
        .spawn();
}
