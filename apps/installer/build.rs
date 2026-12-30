use std::env;
use std::fs;

const DEFAULT_SERVER: &str = "wss://api.ludra.online/ws";

fn main() {
    println!("cargo:rerun-if-changed=../desktop/src-tauri/tauri.conf.json");
    println!("cargo:rerun-if-env-changed=LUDRA_SERVER");

    let config = fs::read_to_string("../desktop/src-tauri/tauri.conf.json")
        .expect("desktop tauri.conf.json");
    let config: serde_json::Value = serde_json::from_str(&config).expect("valid tauri.conf.json");
    let key = config["plugins"]["updater"]["pubkey"]
        .as_str()
        .expect("updater pubkey in tauri.conf.json");
    println!("cargo:rustc-env=LUDRA_UPDATER_PUBKEY={key}");

    let server = env::var("LUDRA_SERVER")
        .ok()
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| DEFAULT_SERVER.into());
    let web = server
        .replacen("wss://", "https://", 1)
        .replacen("ws://", "http://", 1);
    let web = web.trim_end_matches("/ws");
    println!("cargo:rustc-env=LUDRA_UPDATE_URL={web}/update");

    tauri_build::build()
}
