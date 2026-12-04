use crate::encoder::Mode;

const FLOOR_BITRATE: f64 = 1_500_000.0;
const FLOOR_SHARE: f64 = 0.35;
const START_SHARE: f64 = 0.7;
const MAXIMUM_BITRATE: u32 = 40_000_000;
const HEADROOM: f64 = 0.9;

#[derive(Clone, Copy)]
pub struct Quality {
    pub height: u32,
    pub fps: u32,
    pub mode: Mode,
}

impl Quality {
    pub fn ceiling(self) -> u32 {
        let base: f64 = match self.height {
            0..=720 => 4_000_000.0,
            721..=1080 => 9_000_000.0,
            _ => 16_000_000.0,
        };
        let motion = match self.fps {
            0..=30 => 1.0,
            31..=60 => 1.5,
            _ => 2.0,
        };
        let effort = match self.mode {
            Mode::Performance => 0.67,
            Mode::Balanced => 1.0,
            Mode::Quality => 1.55,
            Mode::Extreme => 2.2,
        };
        ((base * motion * effort) as u32).min(MAXIMUM_BITRATE)
    }

    fn floor(self) -> u32 {
        let ceiling = f64::from(self.ceiling());
        (ceiling * FLOOR_SHARE).max(FLOOR_BITRATE).min(ceiling) as u32
    }

    pub fn limits(self) -> (u32, u32, u32) {
        let estimate = |bitrate: f64| (bitrate / HEADROOM) as u32;
        let ceiling = f64::from(self.ceiling());
        (
            estimate(ceiling * START_SHARE),
            estimate(f64::from(self.floor())),
            estimate(ceiling),
        )
    }

    pub fn initial(self) -> u32 {
        self.bitrate_for(self.limits().0)
    }

    pub fn bitrate_for(self, estimate: u32) -> u32 {
        ((f64::from(estimate) * HEADROOM) as u32).clamp(self.floor(), self.ceiling())
    }
}
