use crate::obs::Api;
use crate::private::{Private, Settings};

const WINDOWS_GRAPHICS_CAPTURE: i64 = 2;
const MATCH_TITLE: i64 = 1;

pub enum Base {
    Screen(String),
    Window(String),
}

impl Base {
    pub fn parse(kind: &str, source: &str) -> Option<Self> {
        match kind {
            "screen" => Some(Self::Screen(source.to_owned())),
            "window" => Some(Self::Window(source.to_owned())),
            _ => None,
        }
    }

    pub fn open(&self, api: &'static Api) -> Option<Private> {
        match self {
            Self::Screen(monitor) => {
                let settings = Settings::new(api)
                    .text(c"monitor_id", monitor)
                    .number(c"method", WINDOWS_GRAPHICS_CAPTURE)
                    .flag(c"capture_cursor", true)
                    .flag(c"force_sdr", true);
                Private::new(c"monitor_capture", settings)
            }
            Self::Window(selector) => {
                let settings = Settings::new(api)
                    .text(c"window", selector)
                    .number(c"priority", MATCH_TITLE)
                    .number(c"method", WINDOWS_GRAPHICS_CAPTURE)
                    .flag(c"cursor", true)
                    .flag(c"client_area", false)
                    .flag(c"force_sdr", true);
                Private::new(c"window_capture", settings)
            }
        }
    }
}
