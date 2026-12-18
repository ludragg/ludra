use windows::Win32::Foundation::{
    CloseHandle, ERROR_PIPE_CONNECTED, GENERIC_READ, GENERIC_WRITE, HANDLE, HLOCAL,
    INVALID_HANDLE_VALUE, LocalFree,
};
use windows::Win32::Security::Authorization::{
    ConvertSidToStringSidW, ConvertStringSecurityDescriptorToSecurityDescriptorW, SDDL_REVISION_1,
};
use windows::Win32::Security::{
    GetTokenInformation, PSECURITY_DESCRIPTOR, SECURITY_ATTRIBUTES, TOKEN_QUERY, TOKEN_USER,
    TokenUser,
};
use windows::Win32::Storage::FileSystem::{
    CreateFileW, FILE_FLAG_FIRST_PIPE_INSTANCE, FILE_SHARE_MODE, OPEN_EXISTING, PIPE_ACCESS_DUPLEX,
    ReadFile, WriteFile,
};
use windows::Win32::System::Pipes::{
    ConnectNamedPipe, CreateNamedPipeW, DisconnectNamedPipe, GetNamedPipeClientProcessId,
    PIPE_READMODE_MESSAGE, PIPE_REJECT_REMOTE_CLIENTS, PIPE_TYPE_MESSAGE, PIPE_WAIT, PeekNamedPipe,
};
use windows::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};
use windows::core::{HSTRING, PWSTR};

const BUFFER: u32 = 4096;

pub struct Pipe(HANDLE);

unsafe fn current_user() -> windows::core::Result<String> {
    unsafe {
        let mut token = HANDLE::default();
        OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token)?;
        let mut buffer = [0u64; 32];
        let mut length = 0;
        let queried = GetTokenInformation(
            token,
            TokenUser,
            Some(buffer.as_mut_ptr().cast()),
            size_of_val(&buffer) as u32,
            &mut length,
        );
        let _ = CloseHandle(token);
        queried?;
        let user = &*buffer.as_ptr().cast::<TOKEN_USER>();
        let mut text = PWSTR::null();
        ConvertSidToStringSidW(user.User.Sid, &mut text)?;
        let owned = text.to_string().unwrap_or_default();
        LocalFree(Some(HLOCAL(text.0.cast())));
        Ok(owned)
    }
}

impl Pipe {
    pub fn name(owner: u32) -> HSTRING {
        HSTRING::from(format!(r"\\.\pipe\ludra-obs-capture-{owner}"))
    }

    pub fn listen(name: &HSTRING) -> windows::core::Result<Self> {
        unsafe {
            let rule = HSTRING::from(format!("D:P(A;;GA;;;{})", current_user()?));
            let mut descriptor = PSECURITY_DESCRIPTOR::default();
            ConvertStringSecurityDescriptorToSecurityDescriptorW(
                &rule,
                SDDL_REVISION_1,
                &mut descriptor,
                None,
            )?;
            let attributes = SECURITY_ATTRIBUTES {
                nLength: size_of::<SECURITY_ATTRIBUTES>() as u32,
                lpSecurityDescriptor: descriptor.0,
                bInheritHandle: false.into(),
            };
            let handle = CreateNamedPipeW(
                name,
                PIPE_ACCESS_DUPLEX | FILE_FLAG_FIRST_PIPE_INSTANCE,
                PIPE_TYPE_MESSAGE | PIPE_READMODE_MESSAGE | PIPE_WAIT | PIPE_REJECT_REMOTE_CLIENTS,
                1,
                BUFFER,
                BUFFER,
                0,
                Some(&attributes),
            );
            LocalFree(Some(HLOCAL(descriptor.0)));
            if handle == INVALID_HANDLE_VALUE {
                return Err(windows::core::Error::from_thread());
            }
            Ok(Self(handle))
        }
    }

    pub fn accept(&self) -> bool {
        match unsafe { ConnectNamedPipe(self.0, None) } {
            Ok(()) => true,
            Err(error) => error.code() == ERROR_PIPE_CONNECTED.to_hresult(),
        }
    }

    pub fn client(&self) -> Option<u32> {
        let mut process = 0;
        unsafe { GetNamedPipeClientProcessId(self.0, &mut process) }.ok()?;
        Some(process)
    }

    pub fn wake(name: &HSTRING) {
        let opened = unsafe {
            CreateFileW(
                name,
                (GENERIC_READ | GENERIC_WRITE).0,
                FILE_SHARE_MODE(0),
                None,
                OPEN_EXISTING,
                Default::default(),
                None,
            )
        };
        if let Ok(handle) = opened {
            let _ = unsafe { CloseHandle(handle) };
        }
    }

    pub fn receive(&self) -> windows::core::Result<Option<String>> {
        let mut available = 0;
        unsafe { PeekNamedPipe(self.0, None, 0, None, Some(&mut available), None)? };
        if available == 0 {
            return Ok(None);
        }
        let mut buffer = [0u8; BUFFER as usize];
        let mut read = 0;
        unsafe { ReadFile(self.0, Some(&mut buffer), Some(&mut read), None)? };
        Ok(Some(
            String::from_utf8_lossy(&buffer[..read as usize]).into_owned(),
        ))
    }

    pub fn send(&self, message: &str) -> windows::core::Result<()> {
        unsafe { WriteFile(self.0, Some(message.as_bytes()), None, None) }
    }
}

impl Drop for Pipe {
    fn drop(&mut self) {
        unsafe {
            let _ = DisconnectNamedPipe(self.0);
            let _ = CloseHandle(self.0);
        }
    }
}
