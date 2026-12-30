use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

use tauri::Emitter;
use windows::Win32::Foundation::HWND;
use windows::Win32::UI::WindowsAndMessaging::{IsIconic, IsWindow};

use super::frames::{self, Frames};
use super::link::{Link, Message, Texture};
use super::{Slot, Target};
use crate::screen::capture::{Capture, Flags};
use crate::screen::desktop::Desktop;

const FAILED_EVENT: &str = "screen-obs-failed";
const ENDED_EVENT: &str = "screen-ended";
const STARTING: Duration = Duration::from_secs(75);
const LAUNCHES: u32 = 2;
const RETRY: Duration = Duration::from_millis(250);
const IDLE: Duration = Duration::from_millis(20);
const SILENT: Duration = Duration::from_secs(3);
const ATTEMPTS: u32 = 3;
const LOST: u32 = 5;
const LOOK: Duration = Duration::from_millis(100);

pub struct Feed {
    stop: Arc<AtomicBool>,
    thread: Option<JoinHandle<()>>,
}

impl Feed {
    pub fn start(
        slot: Slot,
        target: Target,
        desktop: Arc<Desktop>,
        flags: Flags,
        fps: u32,
    ) -> Option<Self> {
        let stop = Arc::new(AtomicBool::new(false));
        let stopped = stop.clone();
        let ticket = slot.claim();
        slot.enter();
        let entered = slot.clone();
        let thread = thread::Builder::new()
            .name("screen-obs".to_owned())
            .spawn(move || {
                let turn = Turn {
                    slot: &slot,
                    ticket,
                    stop: &stopped,
                };
                let result = run(&turn, target, &flags, fps);
                slot.leave();
                if !turn.live() {
                    return;
                }
                if let Err(code) = result {
                    slot.release();
                    let _ = flags.app.emit(FAILED_EVENT, code);
                }
                if closed(target) || desktop.resume().is_err() {
                    let _ = flags.app.emit(ENDED_EVENT, ());
                }
            });
        let Ok(thread) = thread else {
            entered.leave();
            return None;
        };
        Some(Self {
            stop,
            thread: Some(thread),
        })
    }
}

struct Turn<'a> {
    slot: &'a Slot,
    ticket: u64,
    stop: &'a AtomicBool,
}

impl Turn<'_> {
    fn live(&self) -> bool {
        !self.stop.load(Ordering::Acquire) && self.slot.holds(self.ticket)
    }
}

impl Drop for Feed {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Release);
        if let Some(thread) = self.thread.take() {
            let _ = thread.join();
        }
    }
}

fn connect(turn: &Turn, fps: u32) -> Result<Arc<Link>, &'static str> {
    let slot = turn.slot;
    if let Some(link) = slot.get() {
        return Ok(link);
    }
    let opened = open(turn, fps);
    if opened.is_err() && turn.live() {
        slot.kill();
    }
    opened
}

fn open(turn: &Turn, fps: u32) -> Result<Arc<Link>, &'static str> {
    let slot = turn.slot;
    let mut since = Instant::now();
    let mut launches = u32::from(slot.running());
    while turn.live() {
        if !slot.running() {
            if launches == LAUNCHES {
                return Err("blocked");
            }
            slot.launch(fps)?;
            launches += 1;
            since = Instant::now();
        }
        if let Some(link) = slot.id().and_then(Link::open) {
            let link = Arc::new(link);
            slot.set(link.clone());
            return Ok(link);
        }
        if since.elapsed() >= STARTING {
            if launches >= LAUNCHES {
                return Err("blocked");
            }
            slot.kill();
        }
        thread::sleep(RETRY);
    }
    Err("stopped")
}

fn closed(target: Target) -> bool {
    match target {
        Target::Window(window) => !unsafe { IsWindow(Some(HWND(window as *mut _))) }.as_bool(),
        Target::Screen(_) => false,
    }
}

fn minimized(target: Target) -> bool {
    match target {
        Target::Window(window) => unsafe { IsIconic(HWND(window as *mut _)) }.as_bool(),
        Target::Screen(_) => false,
    }
}

fn beside_encoder(
    flags: &Flags,
    handle: usize,
    size: (u32, u32),
) -> windows::core::Result<(Frames, Capture)> {
    let handoff = flags
        .handoff
        .as_ref()
        .ok_or_else(windows::core::Error::empty)?;
    let (device, context) = handoff
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .device();
    let frames = Frames::open(&device, &context, handle, size)?;
    let capture = Capture::new(flags.clone(), device, context).unpaced();
    Ok((frames, capture))
}

fn run(turn: &Turn, target: Target, flags: &Flags, fps: u32) -> Result<(), &'static str> {
    let slot = turn.slot;
    let Some(start) = target.start(fps) else {
        slot.idle();
        return Ok(());
    };
    let mut link = connect(turn, fps)?;
    if !turn.live() {
        return Ok(());
    }
    link.drain();
    if link.send(&start).is_err() {
        slot.clear();
        link = connect(turn, fps)?;
        link.send(&start).map_err(|_| "closed")?;
    }

    let mut source: Option<(Frames, Capture)> = None;
    let mut game: Option<String> = None;
    let mut looked: Option<Instant> = None;
    let mut alive = Instant::now();
    let mut arrived = false;
    let mut silences = 0;
    let mut failures = 0;

    while turn.live() {
        if looked.is_none_or(|looked| looked.elapsed() >= LOOK) {
            looked = Some(Instant::now());
            if closed(target) {
                return Ok(());
            }
            if minimized(target) {
                alive = Instant::now();
            } else if alive.elapsed() > SILENT {
                silences += 1;
                if silences == if arrived { LOST } else { ATTEMPTS } {
                    return Err("closed");
                }
                let restart = target.start(fps).ok_or("closed")?;
                link.send(&restart).map_err(|_| "closed")?;
                source = None;
                game = None;
                alive = Instant::now();
            }
            let front = target.game();
            if front != game {
                let command = format!("game\t{}", front.as_deref().unwrap_or_default());
                link.send(&command).map_err(|_| "closed")?;
                game = front;
                alive = Instant::now();
            }
        }
        let mut latest = None;
        while let Some(message) = link.receive().map_err(|_| "closed")? {
            match message {
                Message::Texture(texture) => latest = Some(texture),
                Message::Conflict => {
                    let _ = flags.app.emit(FAILED_EVENT, "conflict");
                }
            }
        }
        if let Some(Texture {
            handle,
            size,
            adapter,
        }) = latest
        {
            drop(source.take());
            let opened = beside_encoder(flags, handle, size).or_else(|_| {
                frames::device(adapter).and_then(|(device, context)| {
                    let frames = Frames::open(&device, &context, handle, size)?;
                    let capture = Capture::new(flags.clone(), device, context).unpaced();
                    Ok((frames, capture))
                })
            });
            match opened {
                Ok(opened) => {
                    source = Some(opened);
                    failures = 0;
                }
                Err(_) => {
                    failures += 1;
                    if failures == ATTEMPTS {
                        return Err("graphics");
                    }
                }
            }
        }

        match source.as_mut() {
            Some((frames, capture)) => {
                capture.deliver(false);
                if capture.resting() {
                    alive = Instant::now();
                    thread::sleep(IDLE);
                } else if let Some(texture) = frames.read() {
                    alive = Instant::now();
                    arrived = true;
                    silences = 0;
                    if let Some(turn) = capture.turn()
                        && capture.process(texture, frames.size, &turn).is_some()
                    {
                        return Err("graphics");
                    }
                }
            }
            None => thread::sleep(IDLE),
        }
    }
    Ok(())
}
