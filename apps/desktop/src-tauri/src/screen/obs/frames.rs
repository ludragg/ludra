use windows::Win32::Foundation::{HANDLE, HMODULE, LUID};
use windows::Win32::Graphics::Direct3D::{D3D_DRIVER_TYPE_UNKNOWN, D3D_FEATURE_LEVEL_11_0};
use windows::Win32::Graphics::Direct3D11::{
    D3D11_BIND_RENDER_TARGET, D3D11_BIND_SHADER_RESOURCE, D3D11_CREATE_DEVICE_BGRA_SUPPORT,
    D3D11_CREATE_DEVICE_VIDEO_SUPPORT, D3D11_SDK_VERSION, D3D11_TEXTURE2D_DESC, D3D11CreateDevice,
    ID3D11Device, ID3D11DeviceContext, ID3D11Multithread, ID3D11Texture2D,
};
use windows::Win32::Graphics::Dxgi::{
    CreateDXGIFactory1, IDXGIAdapter, IDXGIDevice, IDXGIFactory4, IDXGIKeyedMutex,
};
use windows::core::{Error, Interface, Result};

use crate::encoder::GPU_PRIORITY;

const FREE: u64 = 0;
const READY: u64 = 1;
const WAIT_MS: u32 = 10;

pub struct Frames {
    pub size: (u32, u32),
    context: ID3D11DeviceContext,
    shared: ID3D11Texture2D,
    lock: IDXGIKeyedMutex,
    copy: ID3D11Texture2D,
}

pub fn device(adapter: i64) -> Result<(ID3D11Device, ID3D11DeviceContext)> {
    let luid = LUID {
        LowPart: adapter as u32,
        HighPart: (adapter >> 32) as i32,
    };
    let factory: IDXGIFactory4 = unsafe { CreateDXGIFactory1()? };
    let adapter: IDXGIAdapter = unsafe { factory.EnumAdapterByLuid(luid)? };
    let mut device = None;
    let mut context = None;
    unsafe {
        D3D11CreateDevice(
            &adapter,
            D3D_DRIVER_TYPE_UNKNOWN,
            HMODULE::default(),
            D3D11_CREATE_DEVICE_BGRA_SUPPORT | D3D11_CREATE_DEVICE_VIDEO_SUPPORT,
            Some(&[D3D_FEATURE_LEVEL_11_0]),
            D3D11_SDK_VERSION,
            Some(&mut device),
            None,
            Some(&mut context),
        )?;
    }
    let device: ID3D11Device = device.ok_or_else(Error::empty)?;
    if let Ok(protection) = device.cast::<ID3D11Multithread>() {
        let _ = unsafe { protection.SetMultithreadProtected(true) };
    }
    if let Ok(graphics) = device.cast::<IDXGIDevice>() {
        let _ = unsafe { graphics.SetGPUThreadPriority(GPU_PRIORITY) };
    }
    Ok((device, context.ok_or_else(Error::empty)?))
}

impl Frames {
    pub fn open(
        device: &ID3D11Device,
        context: &ID3D11DeviceContext,
        handle: usize,
        size: (u32, u32),
    ) -> Result<Self> {
        let mut shared: Option<ID3D11Texture2D> = None;
        unsafe { device.OpenSharedResource(HANDLE(handle as *mut _), &mut shared)? };
        let shared = shared.ok_or_else(Error::empty)?;
        let mut layout = D3D11_TEXTURE2D_DESC::default();
        unsafe { shared.GetDesc(&mut layout) };
        layout.MiscFlags = 0;
        layout.BindFlags = (D3D11_BIND_SHADER_RESOURCE.0 | D3D11_BIND_RENDER_TARGET.0) as u32;
        let mut copy = None;
        unsafe { device.CreateTexture2D(&layout, None, Some(&mut copy))? };
        Ok(Self {
            size,
            context: context.clone(),
            lock: shared.cast()?,
            shared,
            copy: copy.ok_or_else(Error::empty)?,
        })
    }

    pub fn read(&self) -> Option<&ID3D11Texture2D> {
        let taken = unsafe {
            (Interface::vtable(&self.lock).AcquireSync)(
                Interface::as_raw(&self.lock),
                READY,
                WAIT_MS,
            )
        };
        if taken.0 != 0 {
            return None;
        }
        unsafe {
            self.context.CopyResource(&self.copy, &self.shared);
            let _ = self.lock.ReleaseSync(FREE);
        }
        Some(&self.copy)
    }
}
