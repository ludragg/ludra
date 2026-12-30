use std::time::{Duration, Instant};

use crate::obs::{self, Api, Calldata, Source};
use crate::private::{Private, Settings};
use crate::rival;

const HOOK_RATE_FAST: i64 = 2;
const REHOOK: Duration = Duration::from_secs(8);

pub struct Game {
    api: &'static Api,
    wanted: Option<String>,
    capture: Option<Private>,
    opened: Instant,
    warned: bool,
}

fn hooked(api: &Api, source: *mut Source) -> Option<String> {
    let mut data: Calldata = unsafe { std::mem::zeroed() };
    let mut found = false;
    let mut executable = None;
    unsafe {
        let handler = (api.obs_source_get_proc_handler)(source);
        if !handler.is_null()
            && (api.proc_handler_call)(handler, c"get_hooked".as_ptr(), &mut data)
            && (api.calldata_get_data)(
                &data,
                c"hooked".as_ptr(),
                (&raw mut found).cast(),
                size_of::<bool>(),
            )
            && found
        {
            let mut value = std::ptr::null();
            (api.calldata_get_string)(&data, c"executable".as_ptr(), &mut value);
            executable = Some(api.text(value));
        }
        let stack = *(&raw const data).cast::<*mut std::ffi::c_void>();
        if !stack.is_null() {
            (api.bfree)(stack);
        }
    }
    executable
}

fn create(api: &'static Api) -> Option<Private> {
    let settings = Settings::new(api)
        .text(c"capture_mode", "any_fullscreen")
        .number(c"hook_rate", HOOK_RATE_FAST)
        .flag(c"capture_cursor", true)
        .flag(c"anti_cheat_hook", true)
        .flag(c"capture_overlays", false);
    Private::new(c"game_capture", settings)
}

fn same(left: &str, right: &str) -> bool {
    left.eq_ignore_ascii_case(right)
}

impl Game {
    pub fn new(api: &'static Api) -> Self {
        Self {
            api,
            wanted: None,
            capture: None,
            opened: Instant::now(),
            warned: false,
        }
    }

    fn open(&mut self) {
        self.capture = None;
        self.capture = create(self.api);
        self.opened = Instant::now();
    }

    fn current(&self) -> Option<String> {
        hooked(self.api, self.capture.as_ref()?.source())
    }

    pub fn want(&mut self, executable: Option<String>) {
        if let Some(wanted) = &executable {
            let elsewhere = self
                .current()
                .is_some_and(|current| !same(&current, wanted));
            if elsewhere || self.capture.is_none() {
                self.open();
            }
        }
        obs::log(&format!(
            "game in front: {}",
            executable.as_deref().unwrap_or("none")
        ));
        self.wanted = executable;
    }

    pub fn contested(&mut self) -> bool {
        let stuck = self.wanted.is_some() && self.opened.elapsed() >= REHOOK;
        if !stuck || self.warned || self.current().is_some() || !rival::running() {
            return false;
        }
        self.warned = true;
        obs::log("another OBS is running and may own the game hook");
        true
    }

    pub fn draw<T>(&mut self, action: impl FnOnce(*mut Source) -> T) -> Option<T> {
        let wanted = self.wanted.as_deref()?;
        let source = self.capture.as_ref()?.source();
        let current = self.current();
        if current
            .as_deref()
            .is_some_and(|current| same(current, wanted))
        {
            let sized = unsafe { (self.api.obs_source_get_width)(source) > 0 };
            return sized.then(|| action(source));
        }
        if self.opened.elapsed() >= REHOOK {
            obs::log(&format!(
                "{wanted} not hooked after {} s (hooked: {}), retrying",
                REHOOK.as_secs(),
                current.as_deref().unwrap_or("none")
            ));
            self.open();
        }
        None
    }
}
