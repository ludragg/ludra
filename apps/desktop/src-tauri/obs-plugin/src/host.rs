use std::sync::atomic::{AtomicBool, Ordering};

use windows::Win32::Foundation::{HWND, LPARAM, WPARAM};
use windows::Win32::UI::Shell::{NIM_DELETE, NOTIFYICONDATAW, Shell_NotifyIconW};
use windows::Win32::UI::WindowsAndMessaging::{
    EnumWindows, GetClassNameW, GetWindowThreadProcessId, InternalGetWindowText, PostMessageW,
    WM_CLOSE,
};
use windows::core::BOOL;

const TRAY_WINDOW: &str = "TrayIconMessageWindow";

static ASKED: AtomicBool = AtomicBool::new(false);

unsafe extern "system" fn collect(window: HWND, data: LPARAM) -> BOOL {
    let mut process = 0;
    unsafe { GetWindowThreadProcessId(window, Some(&mut process)) };
    if process == std::process::id() {
        unsafe { &mut *(data.0 as *mut Vec<HWND>) }.push(window);
    }
    true.into()
}

fn own_windows() -> Vec<HWND> {
    let mut found: Vec<HWND> = Vec::new();
    let _ = unsafe { EnumWindows(Some(collect), LPARAM(&raw mut found as isize)) };
    found
}

fn is_main(window: HWND) -> bool {
    let mut title = [0u16; 6];
    let length = unsafe { InternalGetWindowText(window, &mut title) } as usize;
    String::from_utf16_lossy(&title[..length])
        .strip_prefix("OBS ")
        .is_some_and(|version| version.starts_with(|first: char| first.is_ascii_digit()))
}

pub fn hide_tray() {
    for window in own_windows() {
        let mut class = [0u16; 128];
        let length = unsafe { GetClassNameW(window, &mut class) } as usize;
        if !String::from_utf16_lossy(&class[..length]).contains(TRAY_WINDOW) {
            continue;
        }
        let icon = NOTIFYICONDATAW {
            cbSize: size_of::<NOTIFYICONDATAW>() as u32,
            hWnd: window,
            ..Default::default()
        };
        let _ = unsafe { Shell_NotifyIconW(NIM_DELETE, &icon) };
    }
}

pub fn close() -> bool {
    if ASKED.swap(true, Ordering::AcqRel) {
        return false;
    }
    let asked = own_windows()
        .into_iter()
        .find(|&window| is_main(window))
        .is_some_and(|window| {
            unsafe { PostMessageW(Some(window), WM_CLOSE, WPARAM(0), LPARAM(0)) }.is_ok()
        });
    ASKED.store(asked, Ordering::Release);
    asked
}
