mod engine;
mod feed;
mod frames;
mod link;
mod target;

use std::process::Child;
use std::sync::{Arc, Mutex};

pub use feed::Feed;
pub use target::Target;

use link::Link;

#[derive(Clone, Default)]
pub struct Slot {
    link: Arc<Mutex<Option<Arc<Link>>>>,
    engine: Arc<Mutex<Option<Child>>>,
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

    fn launch(&self) -> Result<(), &'static str> {
        let process = engine::launch()?;
        if let Ok(mut engine) = self.engine.lock() {
            *engine = Some(process);
        }
        Ok(())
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
