mod engine;
mod feed;
mod frames;
mod link;
mod rival;
mod target;

use std::process::Child;
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

pub use feed::Feed;
pub use rival::running as rival_running;
pub use target::Target;

use link::Link;

const UNUSED: Duration = Duration::from_secs(180);
const LINGER: Duration = Duration::from_secs(10);

#[derive(Clone, Default)]
pub struct Slot {
    link: Arc<Mutex<Option<Arc<Link>>>>,
    engine: Arc<Mutex<Option<Child>>>,
    feeds: Arc<AtomicUsize>,
    prepared: Arc<AtomicUsize>,
    turn: Arc<AtomicU64>,
}

impl Slot {
    fn get(&self) -> Option<Arc<Link>> {
        self.link.lock().ok().and_then(|link| link.clone())
    }

    fn running(&self) -> bool {
        self.engine.lock().is_ok_and(|mut engine| {
            engine
                .as_mut()
                .is_some_and(|process| matches!(process.try_wait(), Ok(None)))
        })
    }

    fn id(&self) -> Option<u32> {
        self.engine
            .lock()
            .ok()
            .and_then(|engine| engine.as_ref().map(Child::id))
    }

    fn kill(&self) {
        if let Ok(mut engine) = self.engine.lock()
            && let Some(mut process) = engine.take()
        {
            let _ = process.kill();
            let _ = process.wait();
        }
    }

    fn launch(&self, fps: u32) -> Result<(), &'static str> {
        let mut engine = self.engine.lock().map_err(|_| "blocked")?;
        if engine
            .as_mut()
            .is_some_and(|process| matches!(process.try_wait(), Ok(None)))
        {
            return Ok(());
        }
        *engine = Some(engine::launch(fps)?);
        Ok(())
    }

    pub fn prepare(&self, fps: u32) {
        if self.get().is_some() || self.feeds.load(Ordering::Acquire) > 0 {
            return;
        }
        if !self.running() && self.launch(fps).is_err() {
            return;
        }
        self.expire(UNUSED);
    }

    pub fn dismiss(&self) {
        if self.get().is_none() && self.feeds.load(Ordering::Acquire) == 0 && self.running() {
            self.expire(LINGER);
        }
    }

    pub fn release(&self) {
        self.claim();
        self.idle();
    }

    fn idle(&self) {
        self.clear();
        if self.running() {
            self.expire(LINGER);
        }
    }

    fn expire(&self, after: Duration) {
        let round = self.prepared.fetch_add(1, Ordering::AcqRel) + 1;
        let slot = self.clone();
        let _ = std::thread::Builder::new()
            .name("screen-obs-idle".to_owned())
            .spawn(move || {
                std::thread::sleep(after);
                if slot.prepared.load(Ordering::Acquire) == round
                    && slot.feeds.load(Ordering::Acquire) == 0
                    && slot.get().is_none()
                {
                    slot.kill();
                }
            });
    }

    fn claim(&self) -> u64 {
        self.turn.fetch_add(1, Ordering::AcqRel) + 1
    }

    fn holds(&self, ticket: u64) -> bool {
        self.turn.load(Ordering::Acquire) == ticket
    }

    fn enter(&self) {
        self.feeds.fetch_add(1, Ordering::AcqRel);
    }

    fn leave(&self) {
        self.feeds.fetch_sub(1, Ordering::AcqRel);
    }

    fn set(&self, link: Arc<Link>) {
        if let Ok(mut slot) = self.link.lock() {
            *slot = Some(link);
        }
    }

    pub fn clear(&self) {
        if let Ok(mut slot) = self.link.lock() {
            *slot = None;
        }
    }
}
