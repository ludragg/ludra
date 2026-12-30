use crate::failure::Failure;
use crate::release::Installer;
use std::env;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::thread::sleep;
use std::time::{Duration, Instant};
use windows_sys::Win32::Foundation::{HWND, LPARAM};
use windows_sys::Win32::UI::WindowsAndMessaging::{
    EnumWindows, GetWindowThreadProcessId, IsWindowVisible,
};
use windows_sys::core::BOOL;

const UNINSTALL_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Uninstall\Ludra";

const OPENING: Duration = Duration::from_secs(20);

pub fn run(installer: Installer) -> Result<(), Failure> {
    let outcome = silently(installer.path(), &["/S"]);
    drop(installer);
    outcome
}

pub fn silently(installer: &Path, arguments: &[&str]) -> Result<(), Failure> {
    let status = Command::new(installer)
        .args(arguments)
        .status()
        .map_err(|_| Failure::Install)?;
    if status.success() && installed().is_some() {
        Ok(())
    } else {
        Err(Failure::Install)
    }
}

pub fn launch() -> Result<(), Failure> {
    let program = installed().ok_or(Failure::Launch)?;
    let mut ludra = Command::new(program).spawn().map_err(|_| Failure::Launch)?;
    let started = Instant::now();
    while started.elapsed() < OPENING {
        if shown(ludra.id()) || !matches!(ludra.try_wait(), Ok(None)) {
            break;
        }
        sleep(Duration::from_millis(100));
    }
    Ok(())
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
    unsafe { EnumWindows(Some(inspect), &raw mut search as LPARAM) };
    search.found
}

unsafe extern "system" fn inspect(window: HWND, search: LPARAM) -> BOOL {
    let search = unsafe { &mut *(search as *mut Search) };
    let mut owner = 0;
    unsafe { GetWindowThreadProcessId(window, &mut owner) };
    search.found = owner == search.process && unsafe { IsWindowVisible(window) } != 0;
    BOOL::from(!search.found)
}

fn installed() -> Option<PathBuf> {
    registered().filter(|path| path.is_file()).or_else(|| {
        let folder = PathBuf::from(env::var_os("LOCALAPPDATA")?);
        Some(folder.join("Ludra").join("ludra.exe")).filter(|path| path.is_file())
    })
}

pub fn folder() -> Option<PathBuf> {
    let key = windows_registry::CURRENT_USER.open(UNINSTALL_KEY).ok()?;
    let folder = key.get_string("InstallLocation").ok()?;
    Some(PathBuf::from(folder.trim_matches('"'))).filter(|path| path.is_absolute())
}

fn registered() -> Option<PathBuf> {
    let key = windows_registry::CURRENT_USER.open(UNINSTALL_KEY).ok()?;
    let binary = key
        .get_string("MainBinaryName")
        .unwrap_or_else(|_| "ludra.exe".into());
    Some(folder()?.join(binary))
}
