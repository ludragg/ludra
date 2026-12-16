use std::fs;
use std::path::PathBuf;

use crate::storage;

const FILE: &str = "preferences.json";
const LIMIT: usize = 256 * 1024;

fn path() -> Option<PathBuf> {
    let folder = std::env::var_os("WEBVIEW2_USER_DATA_FOLDER")
        .filter(|_| cfg!(debug_assertions))
        .map(PathBuf::from)
        .or_else(|| storage::directory().map(PathBuf::from))?;
    Some(folder.join(FILE))
}

fn valid(text: &str) -> bool {
    text.len() <= LIMIT
        && serde_json::from_str::<serde_json::Value>(text).is_ok_and(|value| value.is_object())
}

pub fn script() -> String {
    let saved = path()
        .and_then(|path| fs::read_to_string(path).ok())
        .filter(|text| valid(text))
        .unwrap_or_else(|| "null".to_owned());
    format!("window.__LUDRA_PREFERENCES__ = {saved};")
}

#[tauri::command]
pub fn save_preferences(values: String) -> Result<(), String> {
    if !valid(&values) {
        return Err("invalid preferences".into());
    }
    let path = path().ok_or("data folder unavailable")?;
    let temporary = path.with_extension("json.tmp");
    fs::write(&temporary, values.as_bytes()).map_err(|error| error.to_string())?;
    fs::rename(&temporary, &path).map_err(|error| error.to_string())
}
