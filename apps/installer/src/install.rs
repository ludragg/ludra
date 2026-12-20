use crate::failure::Failure;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::{env, fs};

const UNINSTALL_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Uninstall\Ludra";

pub fn run(installer: &Path) -> Result<(), Failure> {
    let status = Command::new(installer)
        .arg("/S")
        .status()
        .map_err(|_| Failure::Install);
    let _ = fs::remove_file(installer);
    if status?.success() && installed().is_some() {
        Ok(())
    } else {
        Err(Failure::Install)
    }
}

pub fn launch() -> Result<(), Failure> {
    let program = installed().ok_or(Failure::Launch)?;
    Command::new(program)
        .spawn()
        .map(drop)
        .map_err(|_| Failure::Launch)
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
