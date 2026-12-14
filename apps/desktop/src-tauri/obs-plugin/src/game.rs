use crate::obs::{Api, Calldata, Source};
use crate::private::{Private, Settings};

const HOOK_RATE_FAST: i64 = 2;

pub struct Game {
    api: &'static Api,
    wanted: Option<String>,
    capture: Option<Private>,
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

impl Game {
    pub fn new(api: &'static Api) -> Self {
        Self {
            api,
            wanted: None,
            capture: None,
        }
    }

    pub fn want(&mut self, executable: Option<String>) {
        let current = self
            .capture
            .as_ref()
            .and_then(|capture| hooked(self.api, capture.source()));
        let keep = current.is_some_and(|current| {
            executable
                .as_ref()
                .is_none_or(|wanted| current.eq_ignore_ascii_case(wanted))
        });
        if !keep {
            self.capture = None;
        }
        self.wanted = executable;
        if self.wanted.is_some() && self.capture.is_none() {
            self.capture = create(self.api);
        }
    }

    pub fn draw<T>(&mut self, action: impl FnOnce(*mut Source) -> T) -> Option<T> {
        let wanted = self.wanted.as_deref()?;
        let source = self.capture.as_ref()?.source();
        let shows = hooked(self.api, source)
            .is_some_and(|executable| executable.eq_ignore_ascii_case(wanted))
            && unsafe { (self.api.obs_source_get_width)(source) > 0 };
        shows.then(|| action(source))
    }
}
