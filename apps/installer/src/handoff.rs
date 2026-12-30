use crate::failure::Failure;
use serde::Serialize;
use std::path::PathBuf;
use std::sync::Mutex;
use std::thread::sleep;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, WebviewWindow};

const WAIT: Duration = Duration::from_secs(90);
const POLL: Duration = Duration::from_millis(100);

#[derive(Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Mode {
    Install,
    Update,
    Uninstall,
}

#[derive(Clone, Serialize)]
pub struct Request {
    pub mode: Mode,
    pub local: bool,
    pub language: Option<String>,
    pub alert: bool,
    #[serde(skip)]
    installer: Option<PathBuf>,
    #[serde(skip)]
    center: Option<(i32, i32)>,
}

impl Request {
    pub fn parse(arguments: impl IntoIterator<Item = String>) -> Self {
        let mut request = Self {
            mode: Mode::Install,
            local: false,
            language: None,
            alert: false,
            installer: None,
            center: None,
        };
        let mut arguments = arguments.into_iter();
        while let Some(argument) = arguments.next() {
            match argument.as_str() {
                "--uninstall" => request.mode = Mode::Uninstall,
                "--updating" => request.mode = Mode::Update,
                "--update" => {
                    request.mode = Mode::Update;
                    request.installer = arguments.next().and_then(installer);
                }
                "--alert" => request.alert = true,
                "--lang" => request.language = arguments.next(),
                "--at" => request.center = arguments.next().and_then(|value| point(&value)),
                _ => {}
            }
        }
        request.local = request.installer.is_some();
        request
    }

    pub fn place(&self, window: &WebviewWindow) {
        if let (Some((x, y)), Ok(size)) = (self.center, window.outer_size()) {
            let _ = window.set_position(PhysicalPosition::new(
                x - size.width as i32 / 2,
                y - size.height as i32 / 2,
            ));
        }
    }
}

fn installer(value: String) -> Option<PathBuf> {
    Some(PathBuf::from(value)).filter(|path| path.is_absolute() && path.is_file())
}

fn point(value: &str) -> Option<(i32, i32)> {
    let (x, y) = value.split_once(',')?;
    Some((x.parse().ok()?, y.parse().ok()?))
}

pub struct Handoff {
    pub request: Request,
    installer: Mutex<Option<PathBuf>>,
}

impl Handoff {
    pub fn new(request: Request) -> Self {
        Self {
            installer: Mutex::new(request.installer.clone()),
            request,
        }
    }

    pub fn installer(&self) -> Option<PathBuf> {
        self.installer.lock().ok()?.clone()
    }

    pub fn wait(&self) -> Result<PathBuf, Failure> {
        let started = Instant::now();
        while started.elapsed() < WAIT {
            if let Some(installer) = self.installer() {
                return Ok(installer);
            }
            sleep(POLL);
        }
        Err(Failure::Update)
    }
}

pub fn receive(app: &AppHandle, arguments: Vec<String>) {
    let request = Request::parse(arguments.into_iter().skip(1));
    if request.mode != Mode::Update {
        return;
    }
    let handoff = app.state::<Handoff>();
    if let (Some(installer), Ok(mut current)) = (request.installer, handoff.installer.lock()) {
        *current = Some(installer);
    }
    let _ = app.emit("update", ());
}
