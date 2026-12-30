#![windows_subsystem = "windows"]

mod failure;
#[cfg_attr(debug_assertions, allow(dead_code))]
mod handoff;
mod install;
#[cfg(debug_assertions)]
mod rehearsal;
mod release;
#[cfg_attr(debug_assertions, allow(dead_code))]
mod uninstall;

use failure::Failure;
use handoff::{Handoff, Mode, Request};
use serde::Serialize;
use std::process::Command;
use tauri::ipc::Channel;
use tauri::window::Color;
use tauri::{AppHandle, Manager, State, WebviewUrl, WebviewWindowBuilder};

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
fn request(handoff: State<Handoff>) -> Request {
    handoff.request.clone()
}

#[tauri::command]
async fn update(app: AppHandle) -> Result<(), Failure> {
    #[cfg(debug_assertions)]
    {
        let _ = app;
        rehearsal::update(rehearsal::outcome().unwrap_or_default()).await
    }
    #[cfg(not(debug_assertions))]
    tauri::async_runtime::spawn_blocking(move || {
        let installer = app.state::<Handoff>().wait()?;
        install::silently(&installer, &["/S", "/UPDATE"]).map_err(|_| Failure::Update)
    })
    .await
    .map_err(|_| Failure::Update)?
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
async fn install(
    handoff: State<'_, Handoff>,
    local: bool,
    progress: Channel<Step>,
) -> Result<(), Failure> {
    #[cfg(debug_assertions)]
    if let Some(outcome) = rehearsal::outcome() {
        return rehearsal::install(progress, outcome).await;
    }
    if let Some(installer) = handoff.installer().filter(|_| local) {
        let _ = progress.send(Step::Installing);
        return tauri::async_runtime::spawn_blocking(move || {
            install::silently(&installer, &["/S"])
        })
        .await
        .map_err(|_| Failure::Install)?;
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
async fn open_ludra(app: AppHandle) -> Result<(), Failure> {
    #[cfg(debug_assertions)]
    if let Some(outcome) = rehearsal::outcome() {
        rehearsal::launch(&outcome)?;
        app.exit(0);
        return Ok(());
    }
    tauri::async_runtime::spawn_blocking(install::launch)
        .await
        .map_err(|_| Failure::Launch)??;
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
    } else if app.state::<Handoff>().request.mode == Mode::Update {
        if let Some(installer) = app.state::<Handoff>().installer() {
            let _ = Command::new(installer)
                .args(["/S", "/UPDATE", "/R"])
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
        .plugin(tauri_plugin_single_instance::init(|app, arguments, _| {
            handoff::receive(app, arguments);
            if let Some(window) = app.get_webview_window("setup") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .invoke_handler(tauri::generate_handler![
            install, update, open_ludra, request, uninstall
        ])
        .manage(Handoff::new(Request::parse(std::env::args().skip(1))))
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
            match window {
                Ok(window) => app.state::<Handoff>().request.place(&window),
                Err(_) => fallback(app.handle()),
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
