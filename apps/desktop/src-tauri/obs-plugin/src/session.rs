use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use crate::base::Base;
use crate::frame::Canvas;
use crate::game::Game;
use crate::obs::{self, Api};
use crate::pipe::Pipe;
use crate::private::Private;

const IDLE: Duration = Duration::from_millis(20);
const MAX_FPS: u32 = 240;
const SETTLE: Duration = Duration::from_millis(1000);
const GRACE: Duration = Duration::from_millis(1500);

struct Capture {
    api: &'static Api,
    origin: Base,
    base: Option<Private>,
    canvas: Canvas,
    fixed: Option<(u32, u32)>,
    interval: Duration,
    next: Instant,
    shown_at: Option<Instant>,
    hidden_at: Option<Instant>,
}

impl Capture {
    fn parse<'a>(api: &'static Api, mut parts: impl Iterator<Item = &'a str>) -> Option<Self> {
        let fps = parts.next()?.parse::<u32>().ok()?.clamp(1, MAX_FPS);
        let kind = parts.next()?;
        let source = parts.next()?;
        let origin = Base::parse(kind, source)?;
        let base = origin.open(api)?;
        let width = parts.next()?.parse::<u32>().ok()?;
        let height = parts.next()?.parse::<u32>().ok()?;
        Some(Self {
            api,
            origin,
            base: Some(base),
            canvas: Canvas::new(api),
            fixed: (width > 0 && height > 0).then_some((width, height)),
            interval: Duration::from_secs_f64(1.0 / f64::from(fps)),
            next: Instant::now(),
            shown_at: None,
            hidden_at: None,
        })
    }

    fn step(&mut self, game: &mut Game, pipe: &Pipe) -> windows::core::Result<()> {
        let canvas = &mut self.canvas;
        let fixed = self.fixed;
        let now = Instant::now();
        if game.contested() {
            pipe.send("conflict")?;
        }
        let drawn = game.draw(|source| canvas.draw(source, fixed));
        let created = match drawn {
            Some(created) => {
                self.hidden_at = None;
                let since = *self.shown_at.get_or_insert(now);
                if now.duration_since(since) >= SETTLE {
                    self.base = None;
                }
                created
            }
            None => {
                self.shown_at = None;
                let lost = *self.hidden_at.get_or_insert(now);
                if self.base.is_none() && now.duration_since(lost) < GRACE {
                    false
                } else {
                    if self.base.is_none() {
                        self.base = self.origin.open(self.api);
                    }
                    self.base
                        .as_ref()
                        .is_some_and(|base| canvas.draw(base.source(), fixed))
                }
            }
        };
        if created && let Some(shared) = &self.canvas.shared {
            pipe.send(&format!(
                "texture\t{}\t{}\t{}\t{}",
                shared.handle, shared.size.0, shared.size.1, shared.adapter
            ))?;
        }
        Ok(())
    }

    fn wait(&mut self) {
        self.next += self.interval;
        let now = Instant::now();
        match self.next.checked_duration_since(now) {
            Some(remaining) => std::thread::sleep(remaining),
            None => self.next = now,
        }
    }
}

fn obey(api: &'static Api, message: &str, capture: &mut Option<Capture>, game: &mut Game) {
    let mut parts = message.split('\t');
    match parts.next() {
        Some("start") => {
            drop(capture.take());
            *capture = Capture::parse(api, parts);
            obs::log(if capture.is_some() {
                "capture started"
            } else {
                "capture could not start"
            });
        }
        Some("game") => {
            let executable = parts.next().filter(|name| !name.is_empty());
            game.want(executable.map(str::to_owned));
        }
        _ => {}
    }
}

pub fn serve(api: &'static Api, pipe: &Pipe, stop: &AtomicBool) {
    let mut capture: Option<Capture> = None;
    let mut game = Game::new(api);
    while !stop.load(Ordering::Acquire) {
        match pipe.receive() {
            Ok(Some(message)) => {
                obey(api, &message, &mut capture, &mut game);
                continue;
            }
            Ok(None) => {}
            Err(_) => return,
        }
        match capture.as_mut() {
            Some(capture) => {
                if capture.step(&mut game, pipe).is_err() {
                    return;
                }
                capture.wait();
            }
            None => std::thread::sleep(IDLE),
        }
    }
}
