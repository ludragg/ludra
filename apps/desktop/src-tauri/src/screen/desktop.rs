use std::sync::{Arc, Mutex};
use std::time::Duration;

use windows_capture::capture::{CaptureControl, GraphicsCaptureApiHandler};
use windows_capture::graphics_capture_api::GraphicsCaptureApi;
use windows_capture::monitor::Monitor;
use windows_capture::settings::{
    ColorFormat, CursorCaptureSettings, DirtyRegionSettings, DrawBorderSettings,
    MinimumUpdateIntervalSettings, SecondaryWindowSettings, Settings,
};
use windows_capture::window::Window;

use super::capture::{Capture, Flags};
use super::sources::Target;

#[derive(Clone, Copy)]
enum Item {
    Monitor(usize),
    Window(usize),
}

pub struct Desktop {
    item: Item,
    flags: Flags,
    control: Mutex<Option<CaptureControl<Capture, String>>>,
}

impl Desktop {
    pub fn new(target: Target, flags: Flags) -> Arc<Self> {
        let item = match target {
            Target::Monitor(monitor) => Item::Monitor(monitor.as_raw_hmonitor() as usize),
            Target::Window(window) => Item::Window(window.as_raw_hwnd() as usize),
        };
        Arc::new(Self {
            item,
            flags,
            control: Mutex::new(None),
        })
    }

    pub fn resume(&self) -> Result<(), String> {
        let mut control = self.control.lock().map_err(|error| error.to_string())?;
        if control.is_none() {
            let flags = self.flags.clone();
            let started = match self.item {
                Item::Monitor(handle) => Capture::start_free_threaded(settings(
                    Monitor::from_raw_hmonitor(handle as *mut _),
                    flags,
                )),
                Item::Window(handle) => Capture::start_free_threaded(settings(
                    Window::from_raw_hwnd(handle as *mut _),
                    flags,
                )),
            };
            *control = Some(started.map_err(|error| error.to_string())?);
        }
        Ok(())
    }

    pub fn pause(&self) {
        let control = self
            .control
            .lock()
            .ok()
            .and_then(|mut control| control.take());
        if let Some(control) = control {
            let _ = control.stop();
        }
    }
}

fn settings<T: TryInto<windows_capture::settings::GraphicsCaptureItemType>>(
    item: T,
    flags: Flags,
) -> Settings<Flags, T> {
    let cursor = if GraphicsCaptureApi::is_cursor_settings_supported().unwrap_or(false) {
        CursorCaptureSettings::WithCursor
    } else {
        CursorCaptureSettings::Default
    };
    let border = if GraphicsCaptureApi::is_border_settings_supported().unwrap_or(false) {
        DrawBorderSettings::WithoutBorder
    } else {
        DrawBorderSettings::Default
    };
    let interval = if GraphicsCaptureApi::is_minimum_update_interval_supported().unwrap_or(false) {
        MinimumUpdateIntervalSettings::Custom(Duration::from_millis(1))
    } else {
        MinimumUpdateIntervalSettings::Default
    };
    Settings::new(
        item,
        cursor,
        border,
        SecondaryWindowSettings::Default,
        interval,
        DirtyRegionSettings::Default,
        ColorFormat::Bgra8,
        flags,
    )
}
