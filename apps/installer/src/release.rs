use crate::failure::Failure;
use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use minisign_verify::{PublicKey, Signature};
use serde_json::Value;
use std::path::PathBuf;
use std::sync::OnceLock;
use std::time::{Duration, Instant};
use std::{env, fs};

const UPDATE_URL: &str = env!("LUDRA_UPDATE_URL");
const PUBLIC_KEY: &str = env!("LUDRA_UPDATER_PUBKEY");
const PLATFORMS: [&str; 2] = ["windows-x86_64-nsis", "windows-x86_64"];
const AGENT: &str = concat!("LudraSetup/", env!("CARGO_PKG_VERSION"));
const MAX_SIZE: u64 = 512 * 1024 * 1024;
const REPORT_EVERY: Duration = Duration::from_millis(100);

pub struct Release {
    url: String,
    signature: String,
}

fn client() -> Result<&'static reqwest::Client, Failure> {
    static CLIENT: OnceLock<Option<reqwest::Client>> = OnceLock::new();
    CLIENT
        .get_or_init(|| {
            if rustls::crypto::CryptoProvider::get_default().is_none() {
                let _ = rustls::crypto::ring::default_provider().install_default();
            }
            reqwest::Client::builder()
                .connect_timeout(Duration::from_secs(15))
                .read_timeout(Duration::from_secs(30))
                .user_agent(AGENT)
                .build()
                .ok()
        })
        .as_ref()
        .ok_or(Failure::Server)
}

pub async fn latest() -> Result<Release, Failure> {
    let response = client()?.get(UPDATE_URL).send().await?;
    if !response.status().is_success() {
        return Err(Failure::Server);
    }
    let manifest: Value =
        serde_json::from_slice(&response.bytes().await?).map_err(|_| Failure::Server)?;
    PLATFORMS
        .iter()
        .map(|name| &manifest["platforms"][name])
        .find_map(|platform| {
            let url = platform["url"].as_str()?;
            let signature = platform["signature"].as_str()?;
            url.starts_with("https://").then(|| Release {
                url: url.into(),
                signature: signature.into(),
            })
        })
        .ok_or(Failure::Server)
}

pub async fn download(
    release: &Release,
    mut progress: impl FnMut(u64, u64),
) -> Result<PathBuf, Failure> {
    let mut response = client()?.get(&release.url).send().await?;
    if !response.status().is_success() {
        return Err(Failure::Server);
    }
    let total = response.content_length().unwrap_or(0);
    if total > MAX_SIZE {
        return Err(Failure::Server);
    }
    let mut bytes = Vec::with_capacity(total as usize);
    let mut reported = Instant::now();
    progress(0, total);
    while let Some(chunk) = response.chunk().await.map_err(|_| Failure::Interrupted)? {
        bytes.extend_from_slice(&chunk);
        if bytes.len() as u64 > MAX_SIZE {
            return Err(Failure::Server);
        }
        if reported.elapsed() >= REPORT_EVERY {
            reported = Instant::now();
            progress(bytes.len() as u64, total);
        }
    }
    if total > 0 && bytes.len() as u64 != total {
        return Err(Failure::Interrupted);
    }
    progress(bytes.len() as u64, total.max(bytes.len() as u64));
    verify(&bytes, &release.signature)?;

    let folder = env::temp_dir().join("ludra-setup");
    fs::create_dir_all(&folder).map_err(|_| Failure::Disk)?;
    let path = folder.join("ludra-installer.exe");
    fs::write(&path, &bytes).map_err(|_| Failure::Disk)?;
    Ok(path)
}

fn verify(bytes: &[u8], signature: &str) -> Result<(), Failure> {
    let key = PublicKey::decode(&decode(PUBLIC_KEY)?).map_err(|_| Failure::Verify)?;
    let signature = Signature::decode(&decode(signature)?).map_err(|_| Failure::Verify)?;
    key.verify(bytes, &signature, true)
        .map_err(|_| Failure::Verify)
}

fn decode(value: &str) -> Result<String, Failure> {
    let bytes = STANDARD.decode(value.trim()).map_err(|_| Failure::Verify)?;
    String::from_utf8(bytes).map_err(|_| Failure::Verify)
}
