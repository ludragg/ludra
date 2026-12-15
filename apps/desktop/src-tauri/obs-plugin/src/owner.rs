use std::sync::atomic::{AtomicBool, Ordering};

use windows::Win32::Foundation::{CloseHandle, WAIT_TIMEOUT};
use windows::Win32::System::Threading::{OpenProcess, PROCESS_SYNCHRONIZE, WaitForSingleObject};

use crate::host;

const LOOK_MS: u32 = 200;

pub fn id() -> Option<u32> {
    std::env::var("LUDRA_OBS_OWNER").ok()?.parse().ok()
}

pub fn watch(owner: u32, stop: &AtomicBool) {
    if let Ok(process) = unsafe { OpenProcess(PROCESS_SYNCHRONIZE, false, owner) } {
        while !stop.load(Ordering::Acquire)
            && unsafe { WaitForSingleObject(process, LOOK_MS) } == WAIT_TIMEOUT
        {}
        let _ = unsafe { CloseHandle(process) };
    }
    if !stop.load(Ordering::Acquire) {
        host::close();
    }
}
