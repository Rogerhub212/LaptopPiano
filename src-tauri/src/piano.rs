//! Fallback additive piano synthesizer used when no SoundFont is available.
//!
//! Supports velocity sensitivity and sustain pedal (CC 64).

use std::f32::consts::TAU;

const HARMONICS: usize = 7;
const MAX_VOICES: usize = 32;
/// String stiffness: makes upper harmonics slightly sharp, like a real piano.
const INHARMONICITY: f32 = 0.0004;

struct Voice {
    pitch: u8,
    phase: [f32; HARMONICS],
    inc: [f32; HARMONICS],
    gain: [f32; HARMONICS],
    decay: [f32; HARMONICS],
    attack: f32,
    attack_step: f32,
    velocity_gain: f32,
    /// Key was released while sustain pedal was held down.
    sustained: bool,
    released: bool,
    release_mul: f32,
    level: f32,
    age: u64,
}

impl Voice {
    fn new(pitch: u8, velocity: u8, sr: f32, age: u64) -> Voice {
        let f = 440.0 * 2f32.powf((f32::from(pitch) - 69.0) / 12.0);
        let tau = (2.8 * (261.6 / f).powf(0.55)).clamp(0.5, 7.0);
        let vel = (f32::from(velocity.clamp(1, 127)) / 127.0).powf(1.3);
        let mut v = Voice {
            pitch,
            phase: [0.0; HARMONICS],
            inc: [0.0; HARMONICS],
            gain: [0.0; HARMONICS],
            decay: [0.0; HARMONICS],
            attack: 0.0,
            attack_step: 1.0 / (0.003 * sr),
            velocity_gain: vel,
            sustained: false,
            released: false,
            release_mul: (-1.0 / (0.09 * sr)).exp(),
            level: 1.0,
            age,
        };
        for k in 0..HARMONICS {
            let n = (k + 1) as f32;
            let fk = f * n * (1.0 + INHARMONICITY * n * n).sqrt();
            if fk > sr * 0.45 {
                continue;
            }
            v.inc[k] = TAU * fk / sr;
            let brightness = (440.0 / f).clamp(0.4, 2.0);
            v.gain[k] = 1.0 / n.powf(1.6 - 0.25 * brightness);
            let tau_k = tau / n.powf(0.9);
            v.decay[k] = (-1.0 / (tau_k * sr)).exp();
            v.phase[k] = (n * 1.7 + f32::from(pitch) * 0.3) % TAU;
        }
        v
    }

    #[inline]
    fn sample(&mut self) -> f32 {
        let mut s = 0.0;
        for k in 0..HARMONICS {
            if self.inc[k] == 0.0 {
                continue;
            }
            s += self.gain[k] * self.phase[k].sin();
            self.phase[k] += self.inc[k];
            if self.phase[k] > TAU {
                self.phase[k] -= TAU;
            }
            self.gain[k] *= self.decay[k];
        }
        if self.attack < 1.0 {
            self.attack = (self.attack + self.attack_step).min(1.0);
        }
        if self.released {
            self.level *= self.release_mul;
        }
        s * self.attack * self.level * self.velocity_gain
    }

    fn finished(&self) -> bool {
        self.level < 1e-4 || self.gain.iter().all(|g| *g < 1e-4)
    }
}

pub struct Piano {
    sr: f32,
    voices: Vec<Voice>,
    counter: u64,
    pedal_down: bool,
    master_volume: f32,
}

impl Piano {
    pub fn new(sample_rate: f32) -> Piano {
        Piano {
            sr: sample_rate,
            voices: Vec::with_capacity(MAX_VOICES),
            counter: 0,
            pedal_down: false,
            master_volume: 1.0,
        }
    }

    pub fn set_master_volume(&mut self, vol: f32) {
        self.master_volume = vol.clamp(0.0, 2.0);
    }

    pub fn note_on(&mut self, pitch: u8, velocity: u8) {
        for v in self.voices.iter_mut().filter(|v| v.pitch == pitch) {
            v.released = true;
            v.sustained = false;
        }
        if self.voices.len() >= MAX_VOICES {
            if let Some(i) = self
                .voices
                .iter()
                .enumerate()
                .min_by_key(|(_, v)| v.age)
                .map(|(i, _)| i)
            {
                self.voices.swap_remove(i);
            }
        }
        self.counter += 1;
        self.voices
            .push(Voice::new(pitch, velocity, self.sr, self.counter));
    }

    pub fn note_off(&mut self, pitch: u8) {
        for v in self.voices.iter_mut().filter(|v| v.pitch == pitch) {
            if self.pedal_down {
                v.sustained = true;
            } else {
                v.released = true;
            }
        }
    }

    pub fn set_pedal(&mut self, down: bool) {
        self.pedal_down = down;
        if !down {
            for v in &mut self.voices {
                if v.sustained {
                    v.released = true;
                    v.sustained = false;
                }
            }
        }
    }

    pub fn all_off(&mut self) {
        self.pedal_down = false;
        for v in &mut self.voices {
            v.sustained = false;
            v.released = true;
        }
    }

    pub fn next_sample(&mut self) -> f32 {
        let mut s = 0.0;
        for v in &mut self.voices {
            s += v.sample();
        }
        self.voices.retain(|v| !v.finished());
        (s * 0.25 * self.master_volume).tanh()
    }
}
