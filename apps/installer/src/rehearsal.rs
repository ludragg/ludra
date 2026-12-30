use crate::Step;
use crate::failure::Failure;
use std::thread::sleep;
use std::time::Duration;
use tauri::ipc::Channel;

const VARIABLE: &str = "LUDRA_SETUP_PREVIEW";

pub fn outcome() -> Option<String> {
    std::env::var(VARIABLE).ok()
}

pub async fn install(progress: Channel<Step>, outcome: String) -> Result<(), Failure> {
    tauri::async_runtime::spawn_blocking(move || {
        let total = 20_237_516;
        for step in 0..=60u64 {
            let _ = progress.send(Step::Downloading {
                received: total * step / 60,
                total,
            });
            sleep(Duration::from_millis(80));
        }
        let _ = progress.send(Step::Installing);
        sleep(Duration::from_millis(2500));
        match failure(&outcome) {
            Some(failure) if failure != Failure::Launch => Err(failure),
            _ => Ok(()),
        }
    })
    .await
    .map_err(|_| Failure::Install)?
}

pub async fn update(outcome: String) -> Result<(), Failure> {
    tauri::async_runtime::spawn_blocking(move || {
        sleep(Duration::from_millis(3500));
        match failure(&outcome) {
            Some(failure) if failure != Failure::Launch => Err(failure),
            _ => Ok(()),
        }
    })
    .await
    .map_err(|_| Failure::Update)?
}

pub async fn uninstall(progress: Channel<Step>, outcome: String) -> Result<(), Failure> {
    tauri::async_runtime::spawn_blocking(move || {
        for step in [Step::Closing, Step::Removing, Step::Wiping] {
            let _ = progress.send(step);
            sleep(Duration::from_millis(1500));
        }
        match failure(&outcome) {
            Some(failure) => Err(failure),
            None => Ok(()),
        }
    })
    .await
    .map_err(|_| Failure::Uninstall)?
}

pub fn launch(outcome: &str) -> Result<(), Failure> {
    match failure(outcome) {
        Some(Failure::Launch) => Err(Failure::Launch),
        _ => Ok(()),
    }
}

fn failure(outcome: &str) -> Option<Failure> {
    match outcome {
        "offline" => Some(Failure::Offline),
        "server" => Some(Failure::Server),
        "interrupted" => Some(Failure::Interrupted),
        "disk" => Some(Failure::Disk),
        "verify" => Some(Failure::Verify),
        "install" => Some(Failure::Install),
        "update" => Some(Failure::Update),
        "launch" => Some(Failure::Launch),
        "missing" => Some(Failure::Missing),
        "uninstall" => Some(Failure::Uninstall),
        _ => None,
    }
}
