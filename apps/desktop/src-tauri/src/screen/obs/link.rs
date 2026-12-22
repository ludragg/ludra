use windows::Win32::Foundation::{CloseHandle, GENERIC_READ, GENERIC_WRITE, HANDLE};
use windows::Win32::Storage::FileSystem::{
    CreateFileW, FILE_SHARE_MODE, OPEN_EXISTING, ReadFile, SECURITY_IDENTIFICATION,
    SECURITY_SQOS_PRESENT, WriteFile,
};
use windows::Win32::System::Pipes::{
    GetNamedPipeServerProcessId, PIPE_READMODE_MESSAGE, PeekNamedPipe, SetNamedPipeHandleState,
};
use windows::core::{HSTRING, Result};

pub struct Texture {
    pub handle: usize,
    pub size: (u32, u32),
    pub adapter: i64,
}

pub enum Message {
    Texture(Texture),
    Conflict,
}

pub struct Link(HANDLE);

unsafe impl Send for Link {}
unsafe impl Sync for Link {}

fn parse(text: &str) -> Option<Message> {
    let mut parts = text.split('\t');
    match parts.next()? {
        "conflict" => Some(Message::Conflict),
        "texture" => Some(Message::Texture(Texture {
            handle: parts.next()?.parse().ok()?,
            size: (parts.next()?.parse().ok()?, parts.next()?.parse().ok()?),
            adapter: parts.next()?.parse().ok()?,
        })),
        _ => None,
    }
}

impl Link {
    pub fn open(server: u32) -> Option<Self> {
        let handle = unsafe {
            CreateFileW(
                &HSTRING::from(format!(
                    r"\\.\pipe\ludra-obs-capture-{}",
                    std::process::id()
                )),
                (GENERIC_READ | GENERIC_WRITE).0,
                FILE_SHARE_MODE(0),
                None,
                OPEN_EXISTING,
                SECURITY_SQOS_PRESENT | SECURITY_IDENTIFICATION,
                None,
            )
        }
        .ok()?;
        let link = Self(handle);
        let mut owner = 0;
        unsafe { GetNamedPipeServerProcessId(link.0, &mut owner) }.ok()?;
        if owner != server {
            return None;
        }
        let mode = PIPE_READMODE_MESSAGE;
        unsafe { SetNamedPipeHandleState(link.0, Some(&mode), None, None) }.ok()?;
        Some(link)
    }

    pub fn send(&self, command: &str) -> Result<()> {
        unsafe { WriteFile(self.0, Some(command.as_bytes()), None, None) }
    }

    pub fn drain(&self) {
        let mut buffer = [0u8; 4096];
        loop {
            let mut available = 0;
            let peeked =
                unsafe { PeekNamedPipe(self.0, None, 0, None, Some(&mut available), None) };
            if peeked.is_err() || available == 0 {
                return;
            }
            let mut read = 0;
            if unsafe { ReadFile(self.0, Some(&mut buffer), Some(&mut read), None) }.is_err() {
                return;
            }
        }
    }

    pub fn receive(&self) -> Result<Option<Message>> {
        let mut available = 0;
        unsafe { PeekNamedPipe(self.0, None, 0, None, Some(&mut available), None)? };
        if available == 0 {
            return Ok(None);
        }
        let mut buffer = [0u8; 4096];
        let mut read = 0;
        unsafe { ReadFile(self.0, Some(&mut buffer), Some(&mut read), None)? };
        Ok(parse(&String::from_utf8_lossy(&buffer[..read as usize])))
    }
}

impl Drop for Link {
    fn drop(&mut self) {
        let _ = unsafe { CloseHandle(self.0) };
    }
}
