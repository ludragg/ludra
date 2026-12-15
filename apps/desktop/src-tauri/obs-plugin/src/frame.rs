use std::ffi::c_void;

use windows::Win32::Graphics::Direct3D11::{
    D3D11_BIND_RENDER_TARGET, D3D11_BIND_SHADER_RESOURCE, D3D11_RESOURCE_MISC_SHARED_KEYEDMUTEX,
    D3D11_TEXTURE2D_DESC, D3D11_USAGE_DEFAULT, ID3D11Device, ID3D11DeviceContext, ID3D11Texture2D,
};
use windows::Win32::Graphics::Dxgi::Common::{DXGI_FORMAT_B8G8R8A8_UNORM, DXGI_SAMPLE_DESC};
use windows::Win32::Graphics::Dxgi::{IDXGIDevice, IDXGIKeyedMutex, IDXGIResource};
use windows::core::Interface;

use crate::obs::{self, Api, Source, TextureRender};

const FREE: u64 = 0;
const READY: u64 = 1;
const TAKE_WAIT_MS: u32 = 4;
const SMALLEST_SIDE: u32 = 128;

pub struct Shared {
    pub handle: usize,
    pub size: (u32, u32),
    pub adapter: i64,
    texture: ID3D11Texture2D,
    lock: IDXGIKeyedMutex,
}

impl Shared {
    fn new(device: &ID3D11Device, size: (u32, u32)) -> windows::core::Result<Self> {
        let description = D3D11_TEXTURE2D_DESC {
            Width: size.0,
            Height: size.1,
            MipLevels: 1,
            ArraySize: 1,
            Format: DXGI_FORMAT_B8G8R8A8_UNORM,
            SampleDesc: DXGI_SAMPLE_DESC {
                Count: 1,
                Quality: 0,
            },
            Usage: D3D11_USAGE_DEFAULT,
            BindFlags: (D3D11_BIND_SHADER_RESOURCE.0 | D3D11_BIND_RENDER_TARGET.0) as u32,
            CPUAccessFlags: 0,
            MiscFlags: D3D11_RESOURCE_MISC_SHARED_KEYEDMUTEX.0 as u32,
        };
        let mut texture = None;
        unsafe { device.CreateTexture2D(&description, None, Some(&mut texture))? };
        let texture = texture.ok_or_else(windows::core::Error::empty)?;
        let handle = unsafe { texture.cast::<IDXGIResource>()?.GetSharedHandle()? };
        let adapter = unsafe { device.cast::<IDXGIDevice>()?.GetAdapter()?.GetDesc()? };
        Ok(Self {
            handle: handle.0 as usize,
            size,
            adapter: (i64::from(adapter.AdapterLuid.HighPart) << 32)
                | i64::from(adapter.AdapterLuid.LowPart),
            lock: texture.cast()?,
            texture,
        })
    }

    fn take(&self) -> bool {
        let result = unsafe {
            (Interface::vtable(&self.lock).AcquireSync)(
                Interface::as_raw(&self.lock),
                FREE,
                TAKE_WAIT_MS,
            )
        };
        result.0 == 0
    }

    fn publish(&self, context: &ID3D11DeviceContext, rendered: &ID3D11Texture2D) {
        unsafe {
            context.CopyResource(&self.texture, rendered);
            let _ = self.lock.ReleaseSync(READY);
        }
    }
}

pub struct Canvas {
    api: &'static Api,
    render: *mut TextureRender,
    pub shared: Option<Shared>,
}

impl Canvas {
    pub fn new(api: &'static Api) -> Self {
        Self {
            api,
            render: std::ptr::null_mut(),
            shared: None,
        }
    }

    pub fn size_of(&self, source: *mut Source) -> Option<(u32, u32)> {
        let size = unsafe {
            (
                (self.api.obs_source_get_width)(source),
                (self.api.obs_source_get_height)(source),
            )
        };
        (size.0 >= SMALLEST_SIDE && size.1 >= SMALLEST_SIDE).then_some(size)
    }

    pub fn draw(&mut self, source: *mut Source, size: Option<(u32, u32)>) -> bool {
        let api = self.api;
        unsafe {
            (api.obs_enter_graphics)();
            let created = self.draw_locked(source, size);
            (api.obs_leave_graphics)();
            created
        }
    }

    unsafe fn draw_locked(&mut self, source: *mut Source, size: Option<(u32, u32)>) -> bool {
        let api = self.api;
        unsafe {
            if (api.gs_get_device_type)() != obs::DEVICE_D3D11 {
                return false;
            }
            let Some(content) = self.size_of(source) else {
                return false;
            };
            let (width, height) = size.unwrap_or(content);
            let size = (width & !1, height & !1);
            let raw: *mut c_void = (api.gs_get_device_obj)();
            let Some(device) = ID3D11Device::from_raw_borrowed(&raw) else {
                return false;
            };
            let mut created = false;
            if self
                .shared
                .as_ref()
                .is_none_or(|shared| shared.size != size)
            {
                self.shared = Shared::new(device, size).ok();
                created = self.shared.is_some();
            }
            let Some(shared) = &self.shared else {
                return false;
            };
            if !shared.take() {
                return created;
            }
            if self.render.is_null() {
                self.render = (api.gs_texrender_create)(obs::FORMAT_BGRA, obs::ZSTENCIL_NONE);
            }
            (api.gs_texrender_reset)(self.render);
            if !(api.gs_texrender_begin)(self.render, size.0, size.1) {
                let _ = shared.lock.ReleaseSync(FREE);
                return created;
            }
            (api.gs_clear)(obs::CLEAR_COLOR, &obs::Color([0.0; 4]), 0.0, 0);
            let (wide, tall) = (content.0 as f32, content.1 as f32);
            let scale = (size.0 as f32 / wide).min(size.1 as f32 / tall);
            let bars = (
                (size.0 as f32 / scale - wide) / 2.0,
                (size.1 as f32 / scale - tall) / 2.0,
            );
            (api.gs_ortho)(
                -bars.0,
                wide + bars.0,
                -bars.1,
                tall + bars.1,
                -100.0,
                100.0,
            );
            (api.gs_blend_state_push)();
            (api.gs_blend_function)(obs::BLEND_ONE, obs::BLEND_ZERO);
            (api.obs_source_video_render)(source);
            (api.gs_blend_state_pop)();
            (api.gs_texrender_end)(self.render);
            let raw: *mut c_void =
                (api.gs_texture_get_obj)((api.gs_texrender_get_texture)(self.render));
            match (
                ID3D11Texture2D::from_raw_borrowed(&raw),
                device.GetImmediateContext(),
            ) {
                (Some(rendered), Ok(context)) => shared.publish(&context, rendered),
                _ => {
                    let _ = shared.lock.ReleaseSync(FREE);
                }
            }
            (api.gs_flush)();
            created
        }
    }
}

impl Drop for Canvas {
    fn drop(&mut self) {
        unsafe {
            (self.api.obs_enter_graphics)();
            self.shared = None;
            if !self.render.is_null() {
                (self.api.gs_texrender_destroy)(self.render);
            }
            (self.api.obs_leave_graphics)();
        }
    }
}
