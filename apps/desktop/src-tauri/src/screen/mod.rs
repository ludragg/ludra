mod audio;
mod bridge;
mod capture;
mod desktop;
mod handoff;
mod minimized;
mod obs;
mod scaler;
mod sources;

use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};

use tauri::ipc::{Channel, InvokeResponseBody};
use tauri::{AppHandle, Manager, State, Webview};
use windows_capture::graphics_capture_api::GraphicsCaptureApi;

use audio::SystemAudio;
use bridge::Bridge;
use capture::Flags;
use desktop::Desktop;
use handoff::Handoff;
use sources::{Source, Target};

use crate::encoder::Mode;
use crate::stream::{self, Quality, Selection, StreamState};

struct Session {
    desktop: Arc<Desktop>,
    watched: Arc<AtomicBool>,
    audio: Option<SystemAudio>,
    obs: Option<obs::Feed>,
}

#[derive(serde::Deserialize)]
pub struct ShareOptions {
    source: String,
    width: u32,
    height: u32,
    fps: u32,
    encoder: String,
    mode: String,
    obs: bool,
}

#[derive(Debug, serde::Serialize)]
#[serde(tag = "code", content = "detail", rename_all = "kebab-case")]
pub enum ShareError {
    Unsupported,
    SourceMissing,
    Webview(String),
    Cancelled,
    Failed(String),
}

impl ShareError {
    fn failed(error: impl std::fmt::Display) -> Self {
        Self::Failed(error.to_string())
    }
}

#[derive(serde::Serialize)]
pub struct ShareStarted {
    session: u64,
    audio: bool,
}

#[derive(Default)]
pub struct ScreenState {
    session: Mutex<Option<Session>>,
    generation: AtomicU64,
    handoff: OnceLock<Option<Arc<Mutex<Handoff>>>>,
    obs: obs::Slot,
}

#[tauri::command]
pub async fn screen_sources() -> Vec<Source> {
    tauri::async_runtime::spawn_blocking(sources::list)
        .await
        .unwrap_or_default()
}

#[tauri::command]
pub async fn screen_start(
    app: AppHandle,
    webview: Webview,
    state: State<'_, ScreenState>,
    options: ShareOptions,
    audio: Channel<InvokeResponseBody>,
) -> Result<ShareStarted, ShareError> {
    stop(&state);
    let session_id = state.generation.load(Ordering::SeqCst);
    let source = options.source;
    let width = options.width.clamp(2, 3840);
    let height = options.height.clamp(2, 2160);
    let fps = options.fps.clamp(1, 120);
    let publisher = app.state::<StreamState>().publisher(&app);
    let handoff = state
        .handoff
        .get_or_init(|| {
            Handoff::new()
                .ok()
                .map(|handoff| Arc::new(Mutex::new(handoff)))
        })
        .clone();
    publisher.configure(
        Quality {
            height,
            fps,
            mode: Mode::parse(&options.mode),
        },
        Selection::parse(&options.encoder),
    );
    let slot = state.obs.clone();
    if !options.obs {
        slot.release();
    }
    let with_obs = options.obs;

    let session = tauri::async_runtime::spawn_blocking(move || -> Result<Session, ShareError> {
        if matches!(GraphicsCaptureApi::is_supported(), Ok(false)) {
            return Err(ShareError::Unsupported);
        }
        let target = sources::resolve(&source).ok_or(ShareError::SourceMissing)?;
        let (buffer_width, buffer_height) = match &target {
            Target::Monitor(monitor) => capture::fit(
                monitor.width().unwrap_or(width),
                monitor.height().unwrap_or(height),
                width,
                height,
            ),
            Target::Window(_) => (width, height),
        };
        let size = (buffer_width * buffer_height * 4) as usize;
        let watching = match &target {
            Target::Monitor(monitor) => obs::Target::screen(monitor.as_raw_hmonitor() as isize),
            Target::Window(window) => obs::Target::Window(window.as_raw_hwnd() as isize),
        };
        let excluded = bridge::browser_process(&webview).unwrap_or_else(std::process::id);
        let watched = Arc::new(AtomicBool::new(true));
        let flags = Flags {
            bridge: Arc::new(Bridge::new(webview, size, session_id).map_err(ShareError::Webview)?),
            watched: watched.clone(),
            publisher,
            handoff,
            app,
            width: buffer_width,
            height: buffer_height,
            fps,
        };
        let feeding = with_obs.then(|| flags.clone());
        let desktop = Desktop::new(target, flags);
        let obs =
            feeding.and_then(|flags| obs::Feed::start(slot, watching, desktop.clone(), flags, fps));
        if obs.is_none() {
            desktop.resume().map_err(ShareError::failed)?;
        }
        Ok(Session {
            desktop,
            watched,
            audio: SystemAudio::start(audio, excluded).ok(),
            obs,
        })
    })
    .await
    .map_err(ShareError::failed)??;

    let audio = session.audio.is_some();
    let previous = {
        let mut guard = state.session.lock().map_err(ShareError::failed)?;
        if state.generation.load(Ordering::SeqCst) != session_id {
            drop(guard);
            halt(session);
            return Err(ShareError::Cancelled);
        }
        guard.replace(session)
    };
    if let Some(previous) = previous {
        halt(previous);
    }
    Ok(ShareStarted {
        session: session_id,
        audio,
    })
}

#[tauri::command]
pub async fn screen_prepare(state: State<'_, ScreenState>, fps: u32) -> Result<(), ()> {
    let slot = state.obs.clone();
    let _ = tauri::async_runtime::spawn_blocking(move || slot.prepare(fps)).await;
    Ok(())
}

#[tauri::command]
pub async fn screen_unprepare(state: State<'_, ScreenState>) -> Result<(), ()> {
    let slot = state.obs.clone();
    let _ = tauri::async_runtime::spawn_blocking(move || slot.dismiss()).await;
    Ok(())
}

#[tauri::command]
pub async fn screen_obs_rival() -> bool {
    tauri::async_runtime::spawn_blocking(obs::rival_running)
        .await
        .unwrap_or(false)
}

#[tauri::command]
pub fn screen_stop(app: AppHandle, state: State<'_, ScreenState>) {
    stop(&state);
    state.obs.release();
    stream::reset(&app);
}

#[tauri::command]
pub fn screen_watched(state: State<'_, ScreenState>, watched: bool) {
    if let Ok(guard) = state.session.lock()
        && let Some(current) = guard.as_ref()
    {
        current.watched.store(watched, Ordering::Release);
    }
}

pub fn reset(app: &AppHandle) {
    if let Some(state) = app.try_state::<ScreenState>() {
        stop(&state);
        state.obs.release();
    }
    stream::reset(app);
}

fn stop(state: &State<'_, ScreenState>) {
    state.generation.fetch_add(1, Ordering::SeqCst);
    let session = state.session.lock().ok().and_then(|mut guard| guard.take());
    if let Some(session) = session {
        halt(session);
    }
}

fn halt(session: Session) {
    drop(session.audio);
    drop(session.obs);
    session.desktop.pause();
}
