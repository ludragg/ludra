use std::ffi::{CStr, CString, c_char, c_int, c_void};
use std::sync::OnceLock;

use windows::Win32::System::LibraryLoader::{GetModuleHandleW, GetProcAddress};
use windows::core::{PCSTR, w};

pub type Data = c_void;
pub type Source = c_void;
pub type ProcHandler = c_void;
pub type TextureRender = c_void;
pub type Texture = c_void;

pub const FORMAT_BGRA: c_int = 5;
pub const ZSTENCIL_NONE: c_int = 0;
pub const CLEAR_COLOR: u32 = 1;
pub const BLEND_ZERO: c_int = 0;
pub const BLEND_ONE: c_int = 1;
pub const DEVICE_D3D11: c_int = 2;
pub const FRONTEND_EXIT: c_int = 17;
pub const FRONTEND_LOADED: c_int = 26;
const LOG_INFO: c_int = 300;

#[repr(C)]
pub struct Calldata {
    stack: *mut c_void,
    size: usize,
    capacity: usize,
    fixed: bool,
}

#[repr(C, align(16))]
pub struct Color(pub [f32; 4]);

pub type FrontendEvent = unsafe extern "C" fn(c_int, *mut c_void);

macro_rules! api {
    ($($name:ident: fn($($argument:ty),*) $(-> $result:ty)?;)*) => {
        pub struct Api {
            $(pub $name: unsafe extern "C" fn($($argument),*) $(-> $result)?,)*
        }

        fn load() -> Option<Api> {
            let module = unsafe { GetModuleHandleW(w!("obs.dll")) }.ok()?;
            let find = |name: &str| unsafe { GetProcAddress(module, PCSTR(name.as_ptr())) };
            Some(Api {
                $($name: unsafe {
                    std::mem::transmute::<
                        unsafe extern "system" fn() -> isize,
                        unsafe extern "C" fn($($argument),*) $(-> $result)?,
                    >(find(concat!(stringify!($name), "\0"))?)
                },)*
            })
        }
    };
}

api! {
    bfree: fn(*mut c_void);
    obs_data_create: fn() -> *mut Data;
    obs_data_release: fn(*mut Data);
    obs_data_set_string: fn(*mut Data, *const c_char, *const c_char);
    obs_data_set_int: fn(*mut Data, *const c_char, i64);
    obs_data_set_bool: fn(*mut Data, *const c_char, bool);
    obs_source_create_private: fn(*const c_char, *const c_char, *mut Data) -> *mut Source;
    obs_source_release: fn(*mut Source);
    obs_source_inc_showing: fn(*mut Source);
    obs_source_dec_showing: fn(*mut Source);
    obs_source_get_width: fn(*mut Source) -> u32;
    obs_source_get_height: fn(*mut Source) -> u32;
    obs_source_video_render: fn(*mut Source);
    obs_source_get_proc_handler: fn(*mut Source) -> *mut ProcHandler;
    obs_enter_graphics: fn();
    obs_leave_graphics: fn();
    proc_handler_call: fn(*mut ProcHandler, *const c_char, *mut Calldata) -> bool;
    calldata_get_data: fn(*const Calldata, *const c_char, *mut c_void, usize) -> bool;
    calldata_get_string: fn(*const Calldata, *const c_char, *mut *const c_char) -> bool;
    gs_get_device_type: fn() -> c_int;
    gs_get_device_obj: fn() -> *mut c_void;
    gs_texture_get_obj: fn(*mut Texture) -> *mut c_void;
    gs_texrender_create: fn(c_int, c_int) -> *mut TextureRender;
    gs_texrender_destroy: fn(*mut TextureRender);
    gs_texrender_reset: fn(*mut TextureRender);
    gs_texrender_begin: fn(*mut TextureRender, u32, u32) -> bool;
    gs_texrender_end: fn(*mut TextureRender);
    gs_texrender_get_texture: fn(*const TextureRender) -> *mut Texture;
    gs_ortho: fn(f32, f32, f32, f32, f32, f32);
    gs_clear: fn(u32, *const Color, f32, u8);
    gs_blend_state_push: fn();
    gs_blend_state_pop: fn();
    gs_blend_function: fn(c_int, c_int);
    gs_flush: fn();
}

static API: OnceLock<Option<Api>> = OnceLock::new();

type Blog = unsafe extern "C" fn(c_int, *const c_char, ...);

static BLOG: OnceLock<Option<Blog>> = OnceLock::new();

fn blog() -> Option<Blog> {
    *BLOG.get_or_init(|| {
        let module = unsafe { GetModuleHandleW(w!("obs.dll")) }.ok()?;
        let found = unsafe { GetProcAddress(module, PCSTR(c"blog".as_ptr().cast())) }?;
        Some(unsafe { std::mem::transmute::<unsafe extern "system" fn() -> isize, Blog>(found) })
    })
}

pub fn log(message: &str) {
    let (Some(blog), Ok(message)) = (blog(), CString::new(message)) else {
        return;
    };
    unsafe { blog(LOG_INFO, c"[ludra-capture] %s".as_ptr(), message.as_ptr()) };
}

pub fn api() -> Option<&'static Api> {
    API.get_or_init(load).as_ref()
}

impl Api {
    pub fn text(&self, pointer: *const c_char) -> String {
        if pointer.is_null() {
            return String::new();
        }
        unsafe { CStr::from_ptr(pointer) }
            .to_string_lossy()
            .into_owned()
    }
}

pub fn on_frontend_event(callback: FrontendEvent) {
    let Ok(module) = (unsafe { GetModuleHandleW(w!("obs-frontend-api.dll")) }) else {
        return;
    };
    let name = c"obs_frontend_add_event_callback";
    let Some(found) = (unsafe { GetProcAddress(module, PCSTR(name.as_ptr().cast())) }) else {
        return;
    };
    let add = unsafe {
        std::mem::transmute::<
            unsafe extern "system" fn() -> isize,
            unsafe extern "C" fn(FrontendEvent, *mut c_void),
        >(found)
    };
    unsafe { add(callback, std::ptr::null_mut()) };
}
