use std::collections::VecDeque;
use std::sync::Arc;
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::{Duration, Instant};

use rtc::interceptor::{BandwidthEstimator, EstimatorStats, Gcc, PacketReport};

use super::quality::Limits;

const SENT_WINDOW: Duration = Duration::from_secs(1);
const DELAY_WINDOW: Duration = Duration::from_secs(10);
const STARVED_BELOW: f64 = 0.6;
const CALM: Duration = Duration::from_secs(3);
const RESTORED_SHARE: f64 = 0.5;
const CLEAN_LOSS: f64 = 0.02;
const HEAVY_LOSS: f64 = 0.1;
const QUEUED: f64 = 0.08;
const BACKOFF: f64 = 0.85;
const STRAIN_LOSS: f64 = 0.05;
const STRAIN_QUEUE: f64 = 0.25;
const STRAIN_SAMPLE: usize = 20;
const STRAIN_FOR: Duration = Duration::from_secs(3);
const RESCUED_LOSS: f64 = 0.02;
const RESCUED_QUEUE: f64 = 0.1;
const RESCUED_FOR: Duration = Duration::from_millis(500);
const RESCUED_REST: Duration = Duration::from_secs(1);
const RESCUE_CALM: Duration = Duration::from_secs(10);
const TRIAL_SHARE: f64 = 0.5;
const TRIAL_SETTLE: Duration = Duration::from_millis(500);
const TRIAL_FOR: Duration = Duration::from_millis(2500);
const TRIAL_REST: Duration = Duration::from_secs(10);
const NATURAL_LOSS: f64 = 0.1;
const NATURAL_SPREAD: f64 = 1.5;

#[derive(Clone, Copy)]
struct Episode {
    latest: Instant,
    from: f64,
    starved: bool,
    packets: usize,
    lost: usize,
}

struct Trial {
    since: Instant,
    from: f64,
    loss: f64,
    packets: usize,
    lost: usize,
}

struct Packet {
    departure: Instant,
    size: usize,
    arrived: bool,
}

pub struct Estimator {
    inner: Gcc,
    floor: f64,
    rescue: f64,
    minimum: f64,
    maximum: f64,
    strained: Option<Instant>,
    calm: Option<Instant>,
    epoch: Option<Instant>,
    packets: VecDeque<Packet>,
    delays: VecDeque<(Instant, f64)>,
    episode: Option<Episode>,
    cut: Option<Instant>,
    trial: Option<Trial>,
    tried: Option<Instant>,
    natural: f64,
    target: Arc<AtomicU32>,
}

impl Estimator {
    pub fn new(limits: Limits, target: Arc<AtomicU32>) -> Self {
        target.store(limits.initial, Ordering::Relaxed);
        let floor = limits.floor.into();
        let maximum = limits.maximum.into();
        Self {
            inner: Gcc::new(limits.initial.into(), floor, maximum),
            floor,
            rescue: limits.rescue.into(),
            minimum: floor,
            maximum,
            strained: None,
            calm: None,
            epoch: None,
            packets: VecDeque::new(),
            delays: VecDeque::new(),
            episode: None,
            cut: None,
            trial: None,
            tried: None,
            natural: 0.0,
            target,
        }
    }

    fn remember(&mut self, reports: &[PacketReport]) {
        let epoch = *self.epoch.get_or_insert_with(|| {
            reports
                .first()
                .map_or_else(Instant::now, |report| report.departure)
        });
        for report in reports {
            self.packets.push_back(Packet {
                departure: report.departure,
                size: report.size,
                arrived: report.arrived,
            });
            if let Some(arrival) = report.arrival {
                let sent = report.departure.saturating_duration_since(epoch);
                let delay = arrival.as_secs_f64() - sent.as_secs_f64();
                while self.delays.back().is_some_and(|&(_, kept)| kept >= delay) {
                    self.delays.pop_back();
                }
                self.delays.push_back((report.departure, delay));
            }
        }
        let Some(newest) = self.packets.back().map(|packet| packet.departure) else {
            return;
        };
        while self
            .packets
            .front()
            .is_some_and(|packet| newest.duration_since(packet.departure) > SENT_WINDOW)
        {
            self.packets.pop_front();
        }
        while self.delays.len() > 1
            && self
                .delays
                .front()
                .is_some_and(|&(at, _)| newest.duration_since(at) > DELAY_WINDOW)
        {
            self.delays.pop_front();
        }
    }

    fn rate(&self, arrived_only: bool) -> f64 {
        let bytes: usize = self
            .packets
            .iter()
            .filter(|packet| packet.arrived || !arrived_only)
            .map(|packet| packet.size)
            .sum();
        bytes as f64 * 8.0 / SENT_WINDOW.as_secs_f64()
    }

    fn queue(&self, reports: &[PacketReport]) -> Option<f64> {
        let (Some(epoch), Some(&(_, base))) = (self.epoch, self.delays.front()) else {
            return None;
        };
        reports.iter().rev().find_map(|report| {
            let arrival = report.arrival?;
            let sent = report.departure.saturating_duration_since(epoch);
            Some(arrival.as_secs_f64() - sent.as_secs_f64() - base)
        })
    }

    fn queued(&self, reports: &[PacketReport]) -> bool {
        self.queue(reports).is_some_and(|delay| delay > QUEUED)
    }

    fn rescued(&self) -> bool {
        self.minimum < self.floor
    }

    fn loss(&self) -> f64 {
        if self.packets.len() < STRAIN_SAMPLE {
            return 0.0;
        }
        let lost = self.packets.iter().filter(|packet| !packet.arrived).count();
        lost as f64 / self.packets.len() as f64
    }

    fn lossy(&self) -> bool {
        let limit = if self.rescued() {
            RESCUED_LOSS
        } else {
            STRAIN_LOSS
        };
        let natural = if self.natural > 0.0 {
            self.natural * NATURAL_SPREAD + CLEAN_LOSS
        } else {
            0.0
        };
        self.loss() > natural.max(limit)
    }

    fn overloaded(&self, reports: &[PacketReport]) -> bool {
        let limit = if self.rescued() {
            RESCUED_QUEUE
        } else {
            STRAIN_QUEUE
        };
        self.lossy() || self.queue(reports).is_some_and(|delay| delay > limit)
    }

    fn try_less(&mut self, now: Instant) {
        self.trial = Some(Trial {
            since: now,
            from: self.current(),
            loss: self.loss(),
            packets: 0,
            lost: 0,
        });
        self.tried = Some(now);
        self.minimum = self.rescue;
        self.restart(now, TRIAL_SHARE);
    }

    fn judge(&mut self, now: Instant, reports: &[PacketReport]) -> bool {
        let Some(mut trial) = self.trial.take() else {
            return false;
        };
        for report in reports {
            if report.departure.saturating_duration_since(trial.since) >= TRIAL_SETTLE {
                trial.packets += 1;
                trial.lost += usize::from(!report.arrived);
            }
        }
        if now.duration_since(trial.since) < TRIAL_FOR || trial.packets < STRAIN_SAMPLE {
            self.trial = Some(trial);
            return true;
        }
        let loss = trial.lost as f64 / trial.packets as f64;
        self.natural = loss.min(NATURAL_LOSS);
        self.strained = None;
        self.calm = None;
        if loss < trial.loss * TRIAL_SHARE || self.queued(reports) {
            return true;
        }
        self.minimum = self.floor;
        self.inner = Gcc::new(trial.from, self.minimum, self.maximum);
        self.packets.clear();
        true
    }

    fn restart(&mut self, now: Instant, share: f64) {
        let bitrate = (self.rate(true) * share).min(self.current());
        self.inner = Gcc::new(bitrate, self.minimum, self.maximum);
        self.cut = Some(now);
        self.episode = None;
    }

    fn guard(&mut self, now: Instant, reports: &[PacketReport]) -> bool {
        if self.judge(now, reports) {
            return true;
        }
        if self.overloaded(reports) {
            self.calm = None;
            let (wait, rest) = if self.rescued() {
                (RESCUED_FOR, RESCUED_REST)
            } else {
                (STRAIN_FOR, STRAIN_FOR)
            };
            let since = *self.strained.get_or_insert(now);
            let rested = self.cut.is_none_or(|cut| now.duration_since(cut) >= rest);
            if now.duration_since(since) < wait || !rested {
                return false;
            }
            let untried = self
                .tried
                .is_none_or(|tried| now.duration_since(tried) >= TRIAL_REST);
            if untried && self.lossy() {
                self.try_less(now);
                return true;
            }
            self.minimum = self.rescue;
            self.restart(now, BACKOFF);
            return true;
        }
        self.strained = None;
        if !self.rescued() {
            return false;
        }
        let calm = *self.calm.get_or_insert(now);
        if now.duration_since(calm) < RESCUE_CALM || self.current() < self.floor {
            return false;
        }
        self.minimum = self.floor;
        self.calm = None;
        self.inner = Gcc::new(self.current(), self.minimum, self.maximum);
        true
    }

    fn back_off(&mut self, now: Instant, reports: &[PacketReport]) -> bool {
        let lost = reports.iter().filter(|report| !report.arrived).count();
        let congested = lost as f64 > reports.len() as f64 * CLEAN_LOSS && self.queued(reports);
        let rested = self.cut.is_none_or(|cut| now.duration_since(cut) >= CALM);
        if !congested || !rested {
            return false;
        }
        self.restart(now, BACKOFF);
        true
    }

    fn recover(&mut self, now: Instant, previous: f64, reports: &[PacketReport]) {
        let lost = reports.iter().filter(|report| !report.arrived).count();
        let recent = self
            .episode
            .filter(|episode| now.duration_since(episode.latest) < CALM);
        if self.inner.delay_based_bitrate() < previous {
            let episode = recent.unwrap_or_else(|| Episode {
                latest: now,
                from: previous,
                starved: self.rate(false) < previous * STARVED_BELOW,
                packets: 0,
                lost: 0,
            });
            self.episode = Some(Episode {
                latest: now,
                packets: episode.packets + reports.len(),
                lost: episode.lost + lost,
                ..episode
            });
            return;
        }
        if let Some(episode) = self.episode.as_mut() {
            episode.packets += reports.len();
            episode.lost += lost;
        }
        if recent.is_some() {
            return;
        }
        let Some(episode) = self.episode.take() else {
            return;
        };
        if episode.lost as f64 > episode.packets as f64 * CLEAN_LOSS {
            return;
        }
        let current = self.inner.delay_based_bitrate();
        let bitrate = if episode.starved && !self.rescued() {
            current.max(episode.from * RESTORED_SHARE)
        } else {
            current
        };
        self.inner = Gcc::new(bitrate, self.minimum, self.maximum);
    }

    fn current(&self) -> f64 {
        let lossy = self
            .inner
            .stats()
            .packet_loss
            .is_some_and(|loss| loss > HEAVY_LOSS);
        if lossy || (self.rescued() && self.natural < CLEAN_LOSS) {
            self.inner.target_bitrate()
        } else {
            self.inner.delay_based_bitrate()
        }
    }

    fn publish(&self) {
        self.target.store(self.current() as u32, Ordering::Relaxed);
    }
}

impl BandwidthEstimator for Estimator {
    fn on_reports(&mut self, now: Instant, reports: &[PacketReport]) {
        self.remember(reports);
        let previous = self.inner.delay_based_bitrate();
        self.inner.on_reports(now, reports);
        if !self.guard(now, reports) && !self.back_off(now, reports) {
            self.recover(now, previous, reports);
        }
        self.publish();
    }

    fn target_bitrate(&self) -> f64 {
        self.current()
    }

    fn handle_timeout(&mut self, now: Instant) {
        self.inner.handle_timeout(now);
        self.publish();
    }

    fn poll_timeout(&self) -> Option<Instant> {
        self.inner.poll_timeout()
    }

    fn stats(&self) -> EstimatorStats {
        self.inner.stats()
    }
}
