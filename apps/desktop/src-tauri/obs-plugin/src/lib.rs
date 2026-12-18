mod base;
mod frame;
mod game;
mod host;
mod obs;
mod owner;
mod pipe;
mod private;
mod session;

use std::ffi::{c_int, c_void};
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use pipe::Pipe;

const CLOSING: Duration = Duration::from_secs(10);

static STOP: AtomicBool = AtomicBool::new(false);
static WORKERS: Mutex<Vec<JoinHandle<()>>> = Mutex::new(Vec::new());

fn run(api: &'static obs::Api, owner: u32) {
    let name = Pipe::name(owner);
    while !STOP.load(Ordering::Acquire) {
        let Ok(pipe) = Pipe::listen(&name) else {
            return;
        };
        if !pipe.accept() || STOP.load(Ordering::Acquire) || pipe.client() != Some(owner) {
            continue;
        }
        host::hide_tray();
        session::serve(api, &pipe, &STOP);
        if !STOP.load(Ordering::Acquire) && host::close() {
            let asked = Instant::now();
            while !STOP.load(Ordering::Acquire) && asked.elapsed() < CLOSING {
                std::thread::sleep(Duration::from_millis(100));
            }
        }
    }
}

fn start() {
    let (Some(api), Some(owner)) = (obs::api(), owner::id()) else {
        return;
    };
    if let Ok(mut workers) = WORKERS.lock()
        && workers.is_empty()
    {
        STOP.store(false, Ordering::Release);
        workers.push(std::thread::spawn(move || run(api, owner)));
        workers.push(std::thread::spawn(move || owner::watch(owner, &STOP)));
    }
}

fn stop() {
    let workers = WORKERS
        .lock()
        .map(|mut workers| std::mem::take(&mut *workers))
        .unwrap_or_default();
    let Some(owner) = owner::id() else {
        return;
    };
    STOP.store(true, Ordering::Release);
    let name = Pipe::name(owner);
    for worker in workers {
        while !worker.is_finished() {
            Pipe::wake(&name);
            std::thread::sleep(Duration::from_millis(10));
        }
        let _ = worker.join();
    }
}

unsafe extern "C" fn on_event(event: c_int, _: *mut c_void) {
    match event {
        obs::FRONTEND_EXIT => stop(),
        obs::FRONTEND_LOADED => {
            host::hide_tray();
            start();
        }
        _ => {}
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn obs_module_set_pointer(_: *mut c_void) {}

#[unsafe(no_mangle)]
pub extern "C" fn obs_module_ver() -> u32 {
    30 << 24
}

#[unsafe(no_mangle)]
pub extern "C" fn obs_module_load() -> bool {
    if obs::api().is_none() {
        return false;
    }
    obs::on_frontend_event(on_event);
    true
}

#[unsafe(no_mangle)]
pub extern "C" fn obs_module_unload() {
    stop();
}
