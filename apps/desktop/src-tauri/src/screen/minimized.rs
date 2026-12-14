use std::collections::BTreeMap;
use std::sync::{Mutex, PoisonError};

use windows::Win32::Foundation::{HWND, RECT, SIZE};
use windows::Win32::Graphics::Dwm::{
    DWM_THUMBNAIL_PROPERTIES, DWM_TNP_OPACITY, DWM_TNP_RECTDESTINATION, DWM_TNP_VISIBLE, DwmFlush,
    DwmQueryThumbnailSourceSize, DwmRegisterThumbnail, DwmUnregisterThumbnail,
    DwmUpdateThumbnailProperties,
};
use windows::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DestroyWindow, DispatchMessageW, GetForegroundWindow, GetWindowPlacement,
    GetWindowThreadProcessId, MSG, PM_REMOVE, PeekMessageW, SW_SHOWNOACTIVATE, SWP_NOACTIVATE,
    SWP_NOMOVE, SWP_NOZORDER, SetWindowPos, ShowWindow, WINDOWPLACEMENT, WS_EX_NOACTIVATE,
    WS_EX_TOOLWINDOW, WS_POPUP,
};
use windows::core::w;

use super::capture::fit;
use super::sources::{THUMBNAIL_HEIGHT, THUMBNAIL_WIDTH, window_thumbnail};

const OFF_SCREEN: i32 = -32000;
const COMPOSITIONS: u32 = 2;
const ICON_ONLY: SIZE = SIZE { cx: 200, cy: 108 };

static KEPT: Mutex<BTreeMap<usize, Option<String>>> = Mutex::new(BTreeMap::new());

struct Host(HWND);

impl Host {
    fn new() -> Option<Self> {
        let window = unsafe {
            CreateWindowExW(
                WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE,
                w!("Static"),
                None,
                WS_POPUP,
                OFF_SCREEN,
                OFF_SCREEN,
                THUMBNAIL_WIDTH,
                THUMBNAIL_HEIGHT,
                None,
                None,
                None,
                None,
            )
        }
        .ok()?;
        let _ = unsafe { ShowWindow(window, SW_SHOWNOACTIVATE) };
        Some(Self(window))
    }

    fn show(&self, thumbnail: isize, window: HWND) -> Option<String> {
        let source = unsafe { DwmQueryThumbnailSourceSize(thumbnail) }.ok()?;
        if source.cx <= 0 || source.cy <= 0 || icon_only(source, window) {
            return None;
        }
        let (width, height) = fit(
            source.cx as u32,
            source.cy as u32,
            THUMBNAIL_WIDTH as u32,
            THUMBNAIL_HEIGHT as u32,
        );
        let properties = DWM_THUMBNAIL_PROPERTIES {
            dwFlags: DWM_TNP_RECTDESTINATION | DWM_TNP_OPACITY | DWM_TNP_VISIBLE,
            rcDestination: RECT {
                left: 0,
                top: 0,
                right: width as i32,
                bottom: height as i32,
            },
            opacity: u8::MAX,
            fVisible: true.into(),
            ..Default::default()
        };
        unsafe {
            SetWindowPos(
                self.0,
                None,
                0,
                0,
                width as i32,
                height as i32,
                SWP_NOMOVE | SWP_NOACTIVATE | SWP_NOZORDER,
            )
            .ok()?;
            DwmUpdateThumbnailProperties(thumbnail, &properties).ok()?;
            for _ in 0..COMPOSITIONS {
                DwmFlush().ok()?;
            }
        }
        window_thumbnail(self.0)
    }
}

impl Drop for Host {
    fn drop(&mut self) {
        let mut message = MSG::default();
        unsafe {
            while PeekMessageW(&mut message, None, 0, 0, PM_REMOVE).as_bool() {
                DispatchMessageW(&message);
            }
            let _ = DestroyWindow(self.0);
        }
    }
}

fn icon_only(source: SIZE, window: HWND) -> bool {
    if source == ICON_ONLY {
        return true;
    }
    let mut placement = WINDOWPLACEMENT {
        length: size_of::<WINDOWPLACEMENT>() as u32,
        ..Default::default()
    };
    let measured = unsafe { GetWindowPlacement(window, &mut placement) }.is_ok();
    let normal = placement.rcNormalPosition;
    measured
        && source.cx * 2 < normal.right - normal.left
        && source.cy * 2 < normal.bottom - normal.top
}

fn draw(window: HWND) -> Option<String> {
    let host = Host::new()?;
    let thumbnail = unsafe { DwmRegisterThumbnail(host.0, window) }.ok()?;
    let drawn = host.show(thumbnail, window);
    let _ = unsafe { DwmUnregisterThumbnail(thumbnail) };
    drawn
}

fn in_front() -> bool {
    let mut process = 0;
    unsafe { GetWindowThreadProcessId(GetForegroundWindow(), Some(&mut process)) };
    process == std::process::id()
}

pub fn previews(windows: &[HWND]) -> BTreeMap<usize, Option<String>> {
    let mut kept = KEPT.lock().unwrap_or_else(PoisonError::into_inner);
    kept.retain(|key, _| windows.iter().any(|window| window.0 as usize == *key));
    if in_front() {
        for window in windows {
            let key = window.0 as usize;
            kept.entry(key).or_insert_with(|| draw(*window));
        }
    }
    kept.clone()
}
