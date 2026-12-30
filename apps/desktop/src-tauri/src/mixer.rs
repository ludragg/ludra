use std::collections::HashMap;
use std::time::Duration;

use tauri::AppHandle;
use windows::Win32::Foundation::CloseHandle;
use windows::Win32::Media::Audio::{
    DEVICE_STATE_ACTIVE, IAudioSessionControl2, IAudioSessionManager2, IMMDevice,
    IMMDeviceEnumerator, MMDeviceEnumerator, eAll,
};
use windows::Win32::System::Com::{
    CLSCTX_ALL, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx, CoTaskMemFree,
};
use windows::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, PROCESSENTRY32W, Process32FirstW, Process32NextW, TH32CS_SNAPPROCESS,
};
use windows::core::{HSTRING, Interface, Result};

const INTERVAL: Duration = Duration::from_secs(2);
const QUIET_INTERVAL: Duration = Duration::from_secs(10);
const ICON_RESOURCE: i32 = -32512;
const WEBVIEW_PROCESS: &str = "msedgewebview2.exe";
const MAX_DEPTH: usize = 8;

struct Label {
    name: String,
    icon: String,
}

struct Process {
    parent: u32,
    webview: bool,
}

pub fn start(app: &AppHandle) {
    let Ok(executable) = std::env::current_exe() else {
        return;
    };
    let label = Label {
        name: app.package_info().name.clone(),
        icon: format!("{},{ICON_RESOURCE}", executable.display()),
    };
    let _ = std::thread::Builder::new()
        .name("volume-mixer".to_owned())
        .spawn(move || watch(&label));
}

fn watch(label: &Label) {
    if unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) }.is_err() {
        return;
    }
    let Ok(devices) = (unsafe {
        CoCreateInstance::<_, IMMDeviceEnumerator>(&MMDeviceEnumerator, None, CLSCTX_ALL)
    }) else {
        return;
    };
    let mut owned = HashMap::new();
    let mut wait = INTERVAL;
    loop {
        let next = pass(&devices, label, &owned);
        wait = if next == owned {
            (wait * 2).min(QUIET_INTERVAL)
        } else {
            INTERVAL
        };
        owned = next;
        std::thread::sleep(wait);
    }
}

fn pass(
    devices: &IMMDeviceEnumerator,
    label: &Label,
    known: &HashMap<u32, bool>,
) -> HashMap<u32, bool> {
    let mut seen = HashMap::new();
    let mut processes = None;
    for session in sessions(devices) {
        let Ok(pid) = (unsafe { session.GetProcessId() }) else {
            continue;
        };
        let ours = *seen.entry(pid).or_insert_with(|| {
            known.get(&pid).copied().unwrap_or_else(|| {
                belongs(
                    pid,
                    std::process::id(),
                    processes.get_or_insert_with(snapshot),
                )
            })
        });
        if ours && display_name(&session).as_deref() != Some(label.name.as_str()) {
            let _ = rename(&session, label);
        }
    }
    seen
}

fn sessions(devices: &IMMDeviceEnumerator) -> Vec<IAudioSessionControl2> {
    let Ok(endpoints) = (unsafe { devices.EnumAudioEndpoints(eAll, DEVICE_STATE_ACTIVE) }) else {
        return Vec::new();
    };
    let count = unsafe { endpoints.GetCount() }.unwrap_or(0);
    (0..count)
        .filter_map(|index| unsafe { endpoints.Item(index) }.ok())
        .filter_map(|device| device_sessions(&device).ok())
        .flatten()
        .collect()
}

fn device_sessions(device: &IMMDevice) -> Result<Vec<IAudioSessionControl2>> {
    let manager: IAudioSessionManager2 = unsafe { device.Activate(CLSCTX_ALL, None) }?;
    let list = unsafe { manager.GetSessionEnumerator() }?;
    let count = unsafe { list.GetCount() }?;
    Ok((0..count)
        .filter_map(|index| unsafe { list.GetSession(index) }.ok())
        .filter_map(|session| session.cast().ok())
        .collect())
}

fn display_name(session: &IAudioSessionControl2) -> Option<String> {
    let text = unsafe { session.GetDisplayName() }.ok()?;
    let name = unsafe { text.to_string() }.ok();
    unsafe { CoTaskMemFree(Some(text.0.cast())) };
    name
}

fn rename(session: &IAudioSessionControl2, label: &Label) -> Result<()> {
    unsafe {
        session.SetDisplayName(&HSTRING::from(&label.name), std::ptr::null())?;
        session.SetIconPath(&HSTRING::from(&label.icon), std::ptr::null())
    }
}

fn snapshot() -> HashMap<u32, Process> {
    let mut processes = HashMap::new();
    let Ok(handle) = (unsafe { CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) }) else {
        return processes;
    };
    let mut entry = PROCESSENTRY32W {
        dwSize: size_of::<PROCESSENTRY32W>() as u32,
        ..Default::default()
    };
    let mut found = unsafe { Process32FirstW(handle, &mut entry) }.is_ok();
    while found {
        let length = entry
            .szExeFile
            .iter()
            .position(|&unit| unit == 0)
            .unwrap_or(entry.szExeFile.len());
        let image = String::from_utf16_lossy(&entry.szExeFile[..length]);
        processes.insert(
            entry.th32ProcessID,
            Process {
                parent: entry.th32ParentProcessID,
                webview: image.eq_ignore_ascii_case(WEBVIEW_PROCESS),
            },
        );
        found = unsafe { Process32NextW(handle, &mut entry) }.is_ok();
    }
    let _ = unsafe { CloseHandle(handle) };
    processes
}

fn belongs(pid: u32, owner: u32, processes: &HashMap<u32, Process>) -> bool {
    let mut current = pid;
    for _ in 0..MAX_DEPTH {
        match processes.get(&current) {
            Some(process) if process.webview && process.parent == owner => return true,
            Some(process) if process.webview => current = process.parent,
            _ => return false,
        }
    }
    false
}
