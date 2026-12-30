use windows::Win32::Foundation::{CloseHandle, HWND, LPARAM, RECT};
use windows::Win32::Graphics::Gdi::{
    DEVMODEW, DISPLAY_DEVICEW, ENUM_REGISTRY_SETTINGS, EnumDisplayDevicesW, EnumDisplaySettingsW,
    GetMonitorInfoW, HMONITOR, MONITOR_DEFAULTTONULL, MONITORINFOEXW, MonitorFromWindow,
};
use windows::Win32::System::Threading::{
    OpenProcess, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION, QueryFullProcessImageNameW,
};
use windows::Win32::UI::WindowsAndMessaging::{
    EDD_GET_DEVICE_INTERFACE_NAME, EnumWindows, GetClassNameW, GetForegroundWindow, GetShellWindow,
    GetWindowRect, GetWindowTextW, GetWindowThreadProcessId, IsWindowVisible,
};
use windows::core::{BOOL, PCWSTR, PWSTR};

#[derive(Clone, Copy)]
pub enum Target {
    Screen([u16; 32]),
    Window(isize),
}

#[derive(PartialEq)]
struct Identity {
    title: String,
    class: String,
    executable: String,
}

struct Twins {
    wanted: Identity,
    found: u32,
}

fn text(units: &[u16]) -> String {
    let length = units
        .iter()
        .position(|&unit| unit == 0)
        .unwrap_or(units.len());
    String::from_utf16_lossy(&units[..length])
        .chars()
        .map(|character| {
            if character.is_control() {
                ' '
            } else {
                character
            }
        })
        .collect()
}

fn executable(window: HWND) -> Option<String> {
    let mut process = 0;
    unsafe { GetWindowThreadProcessId(window, Some(&mut process)) };
    let opened = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, process) }.ok()?;
    let mut path = [0u16; 1024];
    let mut length = path.len() as u32;
    let queried = unsafe {
        QueryFullProcessImageNameW(
            opened,
            PROCESS_NAME_WIN32,
            PWSTR(path.as_mut_ptr()),
            &mut length,
        )
    };
    let _ = unsafe { CloseHandle(opened) };
    queried.ok()?;
    let path = String::from_utf16_lossy(&path[..length as usize]);
    path.rsplit('\\').next().map(str::to_owned)
}

fn identity(window: HWND) -> Option<Identity> {
    let mut title = [0u16; 512];
    let mut class = [0u16; 256];
    unsafe {
        GetWindowTextW(window, &mut title);
        GetClassNameW(window, &mut class);
    }
    Some(Identity {
        title: text(&title),
        class: text(&class),
        executable: executable(window)?,
    })
}

unsafe extern "system" fn count(window: HWND, data: LPARAM) -> BOOL {
    let twins = unsafe { &mut *(data.0 as *mut Twins) };
    if unsafe { IsWindowVisible(window) }.as_bool()
        && identity(window).is_some_and(|found| found == twins.wanted)
    {
        twins.found += 1;
    }
    true.into()
}

fn describe(monitor: HMONITOR) -> Option<MONITORINFOEXW> {
    let mut info = MONITORINFOEXW::default();
    info.monitorInfo.cbSize = size_of::<MONITORINFOEXW>() as u32;
    unsafe { GetMonitorInfoW(monitor, &mut info.monitorInfo) }
        .as_bool()
        .then_some(info)
}

fn monitor_of(window: HWND) -> Option<MONITORINFOEXW> {
    describe(unsafe { MonitorFromWindow(window, MONITOR_DEFAULTTONULL) })
}

fn covers(window: HWND, info: &MONITORINFOEXW) -> bool {
    let mut bounds = RECT::default();
    let measured = unsafe { GetWindowRect(window, &mut bounds) }.is_ok();
    let screen = info.monitorInfo.rcMonitor;
    measured
        && bounds.left <= screen.left
        && bounds.top <= screen.top
        && bounds.right >= screen.right
        && bounds.bottom >= screen.bottom
}

fn interface_name(device: &[u16; 32]) -> Option<String> {
    let mut found = DISPLAY_DEVICEW {
        cb: size_of::<DISPLAY_DEVICEW>() as u32,
        ..Default::default()
    };
    unsafe {
        EnumDisplayDevicesW(
            PCWSTR(device.as_ptr()),
            0,
            &mut found,
            EDD_GET_DEVICE_INTERFACE_NAME,
        )
    }
    .as_bool()
    .then(|| text(&found.DeviceID))
}

fn encode(part: &str) -> String {
    part.replace('#', "#22").replace(':', "#3A")
}

impl Target {
    pub fn screen(monitor: isize) -> Self {
        let name = describe(HMONITOR(monitor as *mut _)).map(|info| info.szDevice);
        Self::Screen(name.unwrap_or([0; 32]))
    }

    pub fn start(&self, fps: u32) -> Option<String> {
        match *self {
            Self::Screen(device) => {
                let monitor = interface_name(&device)?;
                let (width, height) = desktop_size(&device)?;
                Some(format!(
                    "start\t{fps}\tscreen\t{monitor}\t{width}\t{height}"
                ))
            }
            Self::Window(window) => {
                let mut twins = Twins {
                    wanted: identity(HWND(window as *mut _))?,
                    found: 0,
                };
                let _ = unsafe { EnumWindows(Some(count), LPARAM(&raw mut twins as isize)) };
                if twins.found > 1 {
                    return None;
                }
                let Identity {
                    title,
                    class,
                    executable,
                } = twins.wanted;
                let selector = [encode(&title), encode(&class), encode(&executable)].join(":");
                Some(format!("start\t{fps}\twindow\t{selector}\t0\t0"))
            }
        }
    }

    pub fn game(&self) -> Option<String> {
        let front = unsafe { GetForegroundWindow() };
        if front.is_invalid() || front == unsafe { GetShellWindow() } {
            return None;
        }
        let info = monitor_of(front)?;
        let shared = match *self {
            Self::Screen(device) => info.szDevice == device,
            Self::Window(window) => front.0 as isize == window,
        };
        let mut process = 0;
        unsafe { GetWindowThreadProcessId(front, Some(&mut process)) };
        if !shared || process == std::process::id() || !covers(front, &info) {
            return None;
        }
        thread_local! {
            static LAST: std::cell::RefCell<Option<(isize, u32, Option<String>)>> =
                const { std::cell::RefCell::new(None) };
        }
        let window = front.0 as isize;
        LAST.with_borrow_mut(|last| {
            if let Some((known, owner, name)) = last
                && *known == window
                && *owner == process
            {
                return name.clone();
            }
            let name = executable(front);
            *last = Some((window, process, name.clone()));
            name
        })
    }
}

fn desktop_size(device: &[u16; 32]) -> Option<(u32, u32)> {
    let mut mode = DEVMODEW {
        dmSize: size_of::<DEVMODEW>() as u16,
        ..Default::default()
    };
    unsafe { EnumDisplaySettingsW(PCWSTR(device.as_ptr()), ENUM_REGISTRY_SETTINGS, &mut mode) }
        .as_bool()
        .then_some((mode.dmPelsWidth, mode.dmPelsHeight))
}
