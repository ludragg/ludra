use std::os::windows::io::AsRawHandle;
use std::path::{Path, PathBuf};
use std::process::{Child, Command};
use std::sync::OnceLock;
use std::{fs, io};

use windows::Win32::Foundation::HANDLE;
use windows::Win32::System::JobObjects::{
    AssignProcessToJobObject, CreateJobObjectW, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
    JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JobObjectExtendedLimitInformation,
    SetInformationJobObject,
};
use windows::core::PCWSTR;

static JOB: OnceLock<Option<usize>> = OnceLock::new();

const PLUGIN: &str = r"obs-plugins\64bit\ludra-capture.dll";
const EXECUTABLE: &str = "obs64.exe";
const ARGUMENTS: [&str; 5] = [
    "--portable",
    "--multi",
    "--minimize-to-tray",
    "--disable-updater",
    "--disable-missing-files-check",
];
const SETTINGS: &str = "[General]
FirstRun=true

[Basic]
Profile=Ludra
ProfileDir=Ludra
SceneCollection=Ludra
SceneCollectionFile=Ludra

[BasicWindow]
SysTrayEnabled=true
SysTrayWhenStarted=true
PreviewEnabled=false
";
const MIN_FPS: u32 = 30;
const MAX_FPS: u32 = 120;

fn profile_settings(fps: u32) -> String {
    format!(
        "[General]
Name=Ludra

[Video]
BaseCX=128
BaseCY=72
OutputCX=128
OutputCY=72
FPSType=1
FPSInt={}

[Audio]
SampleRate=48000
ChannelSetup=Mono
",
        fps.clamp(MIN_FPS, MAX_FPS)
    )
}

#[cfg(debug_assertions)]
fn root() -> Option<PathBuf> {
    Some(Path::new(env!("CARGO_MANIFEST_DIR")).join("obs-runtime"))
}

#[cfg(not(debug_assertions))]
fn root() -> Option<PathBuf> {
    Some(std::env::current_exe().ok()?.parent()?.join("obs"))
}

fn binary(root: &Path) -> PathBuf {
    root.join("bin").join("64bit")
}

fn job() -> Option<usize> {
    let job = unsafe { CreateJobObjectW(None, PCWSTR::null()) }.ok()?;
    let mut limits = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
    limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
    unsafe {
        SetInformationJobObject(
            job,
            JobObjectExtendedLimitInformation,
            (&raw const limits).cast(),
            size_of_val(&limits) as u32,
        )
    }
    .ok()?;
    Some(job.0 as usize)
}

fn tie(process: &Child) {
    if let Some(job) = *JOB.get_or_init(job) {
        let _ = unsafe {
            AssignProcessToJobObject(HANDLE(job as *mut _), HANDLE(process.as_raw_handle()))
        };
    }
}

fn prepare(root: &Path, fps: u32) -> io::Result<()> {
    let config = root.join(r"config\obs-studio");
    let _ = fs::remove_dir_all(config.join(".sentinel"));
    let _ = fs::remove_dir_all(config.join("logs"));
    let profile = config.join(r"basic\profiles\Ludra");
    fs::create_dir_all(&profile)?;
    fs::write(config.join("user.ini"), SETTINGS)?;
    fs::write(profile.join("basic.ini"), profile_settings(fps))
}

pub fn launch(fps: u32) -> Result<Child, &'static str> {
    let root = root()
        .filter(|root| binary(root).join(EXECUTABLE).is_file() && root.join(PLUGIN).is_file())
        .ok_or("missing")?;
    prepare(&root, fps).map_err(|_| "install")?;
    let folder = binary(&root);
    let process = Command::new(folder.join(EXECUTABLE))
        .current_dir(&folder)
        .args(ARGUMENTS)
        .env("LUDRA_OBS_OWNER", std::process::id().to_string())
        .spawn()
        .map_err(|_| "launch")?;
    tie(&process);
    Ok(process)
}
