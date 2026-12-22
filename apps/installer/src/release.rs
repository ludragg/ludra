use crate::failure::Failure;
use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use minisign_verify::{PublicKey, Signature};
use serde_json::Value;
use std::fs::{self, File, OpenOptions};
use std::io::{Read, Write};
use std::os::windows::fs::OpenOptionsExt;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use std::{env, process};

const UPDATE_URL: &str = env!("LUDRA_UPDATE_URL");
const PUBLIC_KEY: &str = env!("LUDRA_UPDATER_PUBKEY");
const PLATFORMS: [&str; 2] = ["windows-x86_64-nsis", "windows-x86_64"];
const AGENT: &str = concat!("LudraSetup/", env!("CARGO_PKG_VERSION"));
const MAX_SIZE: u64 = 512 * 1024 * 1024;
const MAX_MANIFEST: usize = 256 * 1024;
const FILE_SHARE_READ: u32 = 1;
const REPORT_EVERY: Duration = Duration::from_millis(100);

pub struct Release {
    url: String,
    signature: String,
}

pub struct Installer {
    path: PathBuf,
    folder: PathBuf,
    lock: Option<File>,
}

impl Installer {
    pub fn path(&self) -> &Path {
        &self.path
    }
}

impl Drop for Installer {
    fn drop(&mut self) {
        self.lock.take();
        let _ = fs::remove_file(&self.path);
        let _ = fs::remove_dir(&self.folder);
    }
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
    let mut response = client()?.get(UPDATE_URL).send().await?;
    if !response.status().is_success() {
        return Err(Failure::Server);
    }
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| Failure::Server)? {
        body.extend_from_slice(&chunk);
        if body.len() > MAX_MANIFEST {
            return Err(Failure::Server);
        }
    }
    let manifest: Value = serde_json::from_slice(&body).map_err(|_| Failure::Server)?;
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
) -> Result<Installer, Failure> {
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
    store(&bytes, &release.signature)
}

fn store(bytes: &[u8], signature: &str) -> Result<Installer, Failure> {
    let base = env::temp_dir().join("ludra-setup");
    fs::create_dir_all(&base).map_err(|_| Failure::Disk)?;
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|elapsed| elapsed.as_nanos())
        .unwrap_or_default();
    let folder = base.join(format!("install-{}-{stamp}", process::id()));
    fs::create_dir(&folder).map_err(|_| Failure::Disk)?;
    let mut installer = Installer {
        path: folder.join("ludra-installer.exe"),
        folder,
        lock: None,
    };
    let mut file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&installer.path)
        .map_err(|_| Failure::Disk)?;
    file.write_all(bytes).map_err(|_| Failure::Disk)?;
    drop(file);

    let mut lock = OpenOptions::new()
        .read(true)
        .share_mode(FILE_SHARE_READ)
        .open(&installer.path)
        .map_err(|_| Failure::Disk)?;
    let mut written = Vec::with_capacity(bytes.len());
    lock.read_to_end(&mut written).map_err(|_| Failure::Disk)?;
    verify(&written, signature)?;
    installer.lock = Some(lock);
    Ok(installer)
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
