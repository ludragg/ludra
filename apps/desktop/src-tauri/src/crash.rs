use std::process::Command;
use std::sync::OnceLock;
use std::sync::atomic::{AtomicIsize, Ordering};
use std::time::{Duration, Instant};

use windows::Win32::Foundation::{CloseHandle, HWND};
use windows::Win32::System::Threading::{OpenProcess, PROCESS_SYNCHRONIZE, WaitForSingleObject};
use windows::Win32::UI::WindowsAndMessaging::IsWindowVisible;

const AFTER_FLAG: &str = "--after";
const STEADY: Duration = Duration::from_secs(30);
const PREVIOUS_EXIT_MS: u32 = 10_000;

static STARTED: OnceLock<Instant> = OnceLock::new();
static WINDOW: AtomicIsize = AtomicIsize::new(0);

pub fn wait_for_previous() {
    let mut arguments = std::env::args();
    let Some(pid) = arguments
        .by_ref()
        .skip_while(|argument| argument != AFTER_FLAG)
        .nth(1)
        .and_then(|pid| pid.parse::<u32>().ok())
    else {
        return;
    };
    if let Ok(process) = unsafe { OpenProcess(PROCESS_SYNCHRONIZE, false, pid) } {
        unsafe {
            WaitForSingleObject(process, PREVIOUS_EXIT_MS);
            let _ = CloseHandle(process);
        }
    }
}

pub fn install() {
    STARTED.get_or_init(Instant::now);
    if cfg!(debug_assertions) {
        return;
    }
    let previous = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        previous(info);
        relaunch();
    }));
}

pub fn watch_window(window: isize) {
    WINDOW.store(window, Ordering::Release);
}

fn relaunch() {
    if STARTED
        .get()
        .is_none_or(|started| started.elapsed() < STEADY)
    {
        return;
    }
    let window = WINDOW.load(Ordering::Acquire);
    let hidden = window != 0 && !unsafe { IsWindowVisible(HWND(window as *mut _)) }.as_bool();
    crate::webview::mark_hidden(hidden);
    let Ok(executable) = std::env::current_exe() else {
        return;
    };
    let mut kept = Vec::new();
    let mut arguments = std::env::args().skip(1);
    while let Some(argument) = arguments.next() {
        if argument == AFTER_FLAG {
            arguments.next();
        } else {
            kept.push(argument);
        }
    }
    let _ = Command::new(executable)
        .args(kept)
        .arg(AFTER_FLAG)
        .arg(std::process::id().to_string())
        .spawn();
}
