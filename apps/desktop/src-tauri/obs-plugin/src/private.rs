use std::ffi::{CStr, CString};

use crate::obs::{Api, Data, Source};

pub struct Private {
    api: &'static Api,
    source: *mut Source,
}

pub struct Settings {
    api: &'static Api,
    data: *mut Data,
}

impl Settings {
    pub fn new(api: &'static Api) -> Self {
        Self {
            api,
            data: unsafe { (api.obs_data_create)() },
        }
    }

    pub fn text(self, name: &CStr, value: &str) -> Self {
        if let Ok(value) = CString::new(value) {
            unsafe { (self.api.obs_data_set_string)(self.data, name.as_ptr(), value.as_ptr()) };
        }
        self
    }

    pub fn number(self, name: &CStr, value: i64) -> Self {
        unsafe { (self.api.obs_data_set_int)(self.data, name.as_ptr(), value) };
        self
    }

    pub fn flag(self, name: &CStr, value: bool) -> Self {
        unsafe { (self.api.obs_data_set_bool)(self.data, name.as_ptr(), value) };
        self
    }
}

impl Drop for Settings {
    fn drop(&mut self) {
        unsafe { (self.api.obs_data_release)(self.data) };
    }
}

impl Private {
    pub fn new(kind: &CStr, settings: Settings) -> Option<Self> {
        let api = settings.api;
        let source = unsafe {
            (api.obs_source_create_private)(kind.as_ptr(), c"Ludra".as_ptr(), settings.data)
        };
        if source.is_null() {
            return None;
        }
        unsafe { (api.obs_source_inc_showing)(source) };
        Some(Self { api, source })
    }

    pub fn source(&self) -> *mut Source {
        self.source
    }
}

impl Drop for Private {
    fn drop(&mut self) {
        unsafe {
            (self.api.obs_source_dec_showing)(self.source);
            (self.api.obs_source_release)(self.source);
        }
    }
}
