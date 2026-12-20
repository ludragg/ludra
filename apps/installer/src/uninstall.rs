use crate::failure::Failure;
use crate::install;
use std::collections::HashMap;
use std::os::windows::process::CommandExt;
use std::path::{Component, Path, PathBuf};
use std::process::Command;
use std::time::Duration;
use std::{env, fs};

const FLAG: &str = "--uninstall";
const NO_WINDOW: u32 = 0x0800_0000;
const APP_FOLDER: &str = "Ludra";
const DATA_FOLDER: &str = "data";
const LEGACY_FOLDER: &str = "app.ludra.desktop";
const FOLDER_FILE: &str = "download-folder.txt";
const SAVED_FILES: &str = "downloaded-files.json";
const SESSION: &str = "app.ludra.desktop/session";
const DOCUMENTS_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Explorer\Shell Folders";
const STOP_LUDRA: &str = "Get-Process | Where-Object { $_.Id -ne [int]$env:LUDRA_KEEP -and $_.Path -and $_.Path.StartsWith($env:LUDRA_FOLDER, [StringComparison]::OrdinalIgnoreCase) } | Stop-Process -Force";

pub enum Stage {
    Closing,
    Removing,
    Wiping,
}

pub fn requested() -> bool {
    env::args().any(|argument| argument == FLAG)
}

pub fn relaunch_outside() -> bool {
    let (Ok(current), Some(folder)) = (env::current_exe(), install::folder()) else {
        return false;
    };
    if !inside(&current, &folder) {
        return false;
    }
    let copy = env::temp_dir()
        .join("ludra-setup")
        .join("ludra-uninstall.exe");
    let copied = copy
        .parent()
        .is_some_and(|parent| fs::create_dir_all(parent).is_ok())
        && fs::copy(&current, &copy).is_ok();
    copied && Command::new(&copy).arg(FLAG).spawn().is_ok()
}

pub fn run(wipe: bool, report: impl Fn(Stage)) -> Result<(), Failure> {
    let folder = install::folder().ok_or(Failure::Missing)?;
    let leftovers = wipe.then(|| Leftovers::find(&folder));
    report(Stage::Closing);
    close(&folder);
    report(Stage::Removing);
    remove(&folder)?;
    if let Some(leftovers) = leftovers {
        report(Stage::Wiping);
        leftovers.delete();
    }
    Ok(())
}

fn close(folder: &Path) {
    let mut prefix = folder.as_os_str().to_owned();
    prefix.push("\\");
    let _ = Command::new("powershell")
        .args(["-NoProfile", "-NonInteractive", "-Command", STOP_LUDRA])
        .env("LUDRA_FOLDER", prefix)
        .env("LUDRA_KEEP", std::process::id().to_string())
        .creation_flags(NO_WINDOW)
        .status();
    std::thread::sleep(Duration::from_millis(800));
}

fn remove(folder: &Path) -> Result<(), Failure> {
    let uninstaller = folder.join("uninstall.exe");
    if !uninstaller.is_file() {
        return Err(Failure::Uninstall);
    }
    let status = Command::new(&uninstaller)
        .raw_arg(format!("/S _?={}", folder.display()))
        .creation_flags(NO_WINDOW)
        .status()
        .map_err(|_| Failure::Uninstall)?;
    if !status.success() || folder.join("ludra.exe").exists() {
        return Err(Failure::Uninstall);
    }
    let _ = fs::remove_file(uninstaller);
    let _ = fs::remove_dir(folder);
    Ok(())
}

struct Leftovers {
    install: PathBuf,
    folders: Vec<PathBuf>,
    files: Vec<PathBuf>,
}

impl Leftovers {
    fn find(install: &Path) -> Self {
        let local = known("LOCALAPPDATA");
        let home = local.as_ref().map(|local| local.join(APP_FOLDER));
        let data = home.as_ref().map(|home| home.join(DATA_FOLDER));
        let documents = documents().map(|documents| documents.join(APP_FOLDER));
        let custom = data
            .as_ref()
            .and_then(|data| fs::read_to_string(data.join(FOLDER_FILE)).ok())
            .map(|text| PathBuf::from(text.trim()))
            .filter(|path| {
                path.is_absolute()
                    && !documents
                        .as_ref()
                        .is_some_and(|documents| same(documents, path))
            });
        let files = match (&custom, &data) {
            (Some(custom), Some(data)) => saved(&data.join(SAVED_FILES))
                .into_iter()
                .filter(|path| inside(path, custom))
                .collect(),
            _ => Vec::new(),
        };
        let mut folders: Vec<PathBuf> = [
            documents,
            data,
            local.map(|local| local.join(LEGACY_FOLDER)),
            known("APPDATA").map(|roaming| roaming.join(LEGACY_FOLDER)),
        ]
        .into_iter()
        .flatten()
        .collect();
        if home.as_deref().is_some_and(|home| same(home, install)) {
            folders.extend(home);
        }
        Self {
            install: install.to_path_buf(),
            folders,
            files,
        }
    }

    fn delete(self) {
        for file in &self.files {
            let _ = fs::remove_file(file);
        }
        for folder in &self.folders {
            erase(folder);
        }
        let _ = fs::remove_dir(&self.install);
        if let Some(home) = known("LOCALAPPDATA").map(|local| local.join(APP_FOLDER)) {
            let _ = fs::remove_dir(home);
        }
        let _ = Command::new("cmdkey")
            .arg(format!("/delete:{SESSION}"))
            .creation_flags(NO_WINDOW)
            .status();
    }
}

fn erase(folder: &Path) {
    for _ in 0..20 {
        if !folder.exists() || fs::remove_dir_all(folder).is_ok() {
            return;
        }
        std::thread::sleep(Duration::from_millis(300));
    }
}

fn saved(location: &Path) -> Vec<PathBuf> {
    fs::read_to_string(location)
        .ok()
        .and_then(|text| serde_json::from_str::<HashMap<String, PathBuf>>(&text).ok())
        .map(|map| map.into_values().filter(|path| path.is_file()).collect())
        .unwrap_or_default()
}

fn documents() -> Option<PathBuf> {
    windows_registry::CURRENT_USER
        .open(DOCUMENTS_KEY)
        .and_then(|key| key.get_string("Personal"))
        .ok()
        .map(PathBuf::from)
        .filter(|path| path.is_absolute())
        .or_else(|| known("USERPROFILE").map(|profile| profile.join("Documents")))
}

fn known(variable: &str) -> Option<PathBuf> {
    env::var_os(variable)
        .map(PathBuf::from)
        .filter(|path| path.is_absolute())
}

fn inside(path: &Path, folder: &Path) -> bool {
    if path
        .components()
        .any(|part| matches!(part, Component::ParentDir | Component::CurDir))
    {
        return false;
    }
    let path = path.to_string_lossy().to_lowercase();
    let mut folder = folder.to_string_lossy().to_lowercase();
    if !folder.ends_with('\\') {
        folder.push('\\');
    }
    path.starts_with(&folder)
}

fn same(a: &Path, b: &Path) -> bool {
    a.to_string_lossy().trim_end_matches('\\').to_lowercase()
        == b.to_string_lossy().trim_end_matches('\\').to_lowercase()
}
