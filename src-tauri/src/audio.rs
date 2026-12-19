//! Concert Grand Piano Audio Engine for LaptopPiano Studio.
//!
//! Features:
//! - Dual-SoundFont architecture on a low-latency `cpal` output stream:
//!   1. Dedicated 5-velocity-layer 44.1 kHz Yamaha Disklavier Pro Concert Grand Piano
//!      (`assets/grand_piano.sf2`, unlooped natural acoustic decay, zero chorus/muddy internal reverb).
//!   2. Curated 25-instrument General MIDI Band + Drum Kit (`assets/band.sf2`) for full-band accompaniment.
//!   3. User-dropped `piano.sf2` / `LAPTOPPIANO_SF2` override, plus additive `Piano` fallback.
//! - Expressive Touch & Humanization engine for laptop keyboards (inter-onset phrasing + subtle
//!   organic micro-dynamics + register balance so every note breathes across all 5 velocity layers).
//! - Register-aware Natural Release Tail (自然尾音): bass rings warmer/longer, treble decays crisply.
//! - True Stereo Studio Concert Hall Reverb (22 ms pre-delay + 8 parallel Freeverb combs + 4 allpass
//!   diffusers per channel) preserving natural left-to-right soundboard imaging and crisp hammer attacks.
//! - Clean gain staging with DC blocker and transparent soft-knee limiter.
//! - Zero-latency woody metronome click synthesized directly inside the audio callback.

use std::f32::consts::TAU;
use std::path::PathBuf;
use std::sync::mpsc::{channel, Receiver, Sender};
use std::sync::{Arc, Mutex, OnceLock};

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{BufferSize, FromSample, SampleFormat, SizedSample, StreamConfig, SupportedBufferSize};
use serde::{Deserialize, Serialize};

use crate::piano::Piano;

pub mod tiers;

/// Frames per audio buffer we request for low latency (~5.3 ms at 48 kHz).
const TARGET_BUFFER: u32 = 256;
const MIDI_KEYS: usize = 16 * 128;

/// Base master gain for the dedicated Concert Grand Piano SoundFont (clean headroom for dynamics).
const PIANO_BASE_VOLUME: f32 = 1.25;
const C5_BANK: &str = "LaptopPiano C5 Bright v1";
const C5_VOLUME: f32 = PIANO_BASE_VOLUME * 1.24 / 0.604_471_3;
const ULTRA_BANK: &str = "LaptopPiano Steinway D v2";
const ULTRA_VOLUME: f32 = 64.0;

/// Base master gain for the accompaniment band SoundFont.
const BAND_BASE_VOLUME: f32 = 1.20;

/// 5-velocity-layer 44.1 kHz Yamaha Disklavier Pro Concert Grand Piano SoundFont.
static EMBEDDED_GRAND_PIANO: &[u8] = include_bytes!("../../assets/grand_piano.sf2");

/// Curated 25-instrument band + drum kit SoundFont for non-piano accompaniment tracks.
const EMBEDDED_BAND: &[u8] = include_bytes!("../../assets/band.sf2");

/// Map any GM program (0..=127) to the closest curated preset included in `assets/band.sf2`.
fn nearest_band_program(program: u8) -> i32 {
    match program {
        0..=3 => 0,    // Acoustic Grand Piano
        4..=7 => 4,    // Electric Piano
        8..=15 => 0,   // Chromatic Perc -> Grand Piano
        16..=23 => 16, // Organ
        24 => 24,      // Nylon Guitar
        25..=26 => 25, // Steel Guitar
        27..=28 => 27, // Clean Electric Guitar
        29 => 29,      // Overdriven Guitar
        30..=31 => 30, // Distortion Guitar
        32 => 32,      // Acoustic Bass
        33 => 33,      // Finger Bass
        34..=39 => 34, // Pick / Synth Bass
        40..=41 => 40, // Violin
        42..=45 => 42, // Cello
        46..=47 => 46, // Orchestral Harp
        48 => 48,      // String Ensemble 1
        49..=51 => 49, // String Ensemble 2
        52..=55 => 52, // Choir Aahs
        56..=63 => 56, // Trumpet / Brass
        64..=71 => 65, // Alto Sax / Reed
        72..=79 => 73, // Flute / Pipe
        80 => 80,      // Synth Lead Square
        81..=87 => 81, // Synth Lead Saw
        88 => 88,      // New Age Pad
        _ => 89,       // Warm Pad
    }
}

/// Smooth soft-knee studio limiter: transparent below 0.82, gentle saturation above (zero harsh clipping).
#[inline]
fn soft_limit(x: f32) -> f32 {
    let ax = x.abs();
    if ax <= 0.82 {
        x
    } else {
        let excess = (ax - 0.82) / 0.18;
        let shaped = 0.82 + 0.16 * excess.tanh();
        shaped.copysign(x)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AudioSettings {
    /// Reverb send depth in `0.0..=1.0` (mapped to true stereo concert hall reverb).
    pub reverb: f32,
    /// Natural release tail in milliseconds for player notes when sustain pedal is up.
    pub natural_tail_ms: u32,
    /// Master output volume multiplier (typically `0.0..=1.5`, default `0.95`).
    pub master_volume: f32,
    /// Accompaniment velocity/volume ratio (typically `0.0..=1.0`, default `0.68`).
    pub accomp_volume: f32,
    /// Accompaniment timbre mode: `"band"` (original MIDI instruments + drums) or `"piano"` (solo grand piano).
    #[serde(default = "default_accomp_mode")]
    pub accomp_mode: String,
}

fn default_accomp_mode() -> String {
    "band".to_string()
}

impl Default for AudioSettings {
    fn default() -> Self {
        AudioSettings {
            reverb: 0.36,
            natural_tail_ms: 420,
            master_volume: 0.95,
            accomp_volume: 0.68,
            accomp_mode: "band".to_string(),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MetronomeAccent {
    Strong,
    Medium,
    Weak,
}

impl MetronomeAccent {
    pub fn from_ipc(accent: bool, accent_level: Option<&str>) -> Self {
        match accent_level.map(|s| s.trim().to_ascii_lowercase()).as_deref() {
            Some("strong") => MetronomeAccent::Strong,
            Some("medium") => MetronomeAccent::Medium,
            Some("weak") => MetronomeAccent::Weak,
            _ if accent => MetronomeAccent::Strong,
            _ => MetronomeAccent::Weak,
        }
    }
}

#[derive(Debug, Clone)]
pub enum Msg {
    NoteOn {
        pitch: u8,
        velocity: u8,
        is_accomp: bool,
        channel: u8,
        program: u8,
        is_drum: bool,
    },
    NoteOff {
        pitch: u8,
        is_accomp: bool,
        channel: u8,
        is_drum: bool,
    },
    Pedal(bool),
    AllOff,
    Metronome {
        accent: MetronomeAccent,
    },
    UpdateSettings(AudioSettings),
}

// `cpal::Stream` on Windows (WASAPI) is not `Send` in cpal's type system,
// so we keep the stream alive on a dedicated background thread and expose a `Send + Sync` handle.
pub struct AudioHandle {
    tx: Sender<Msg>,
    pub tiers: tiers::Tiers,
    status_rx: Mutex<Receiver<String>>,
    status: OnceLock<String>,
}

impl AudioHandle {
    pub fn start(emit: impl Fn(tiers::PianoTierState) + Send + Sync + 'static) -> Self {
        let (status_tx, status_rx) = channel();
        let (msg_tx, msg_rx) = channel();
        let (tiers, loader) = tiers::Tiers::new(emit);

        std::thread::Builder::new()
            .name("laptoppiano-audio".into())
            .spawn(move || {
                let result = build_stream(true, msg_rx).or_else(|(rx, _)| build_stream(false, rx));
                match result {
                    Ok((_stream, status, swaps, rate)) => {
                        let _ = status_tx.send(status);
                        loader.run(rate, swaps);
                    }
                    Err((_, e)) => {
                        loader.failed(&e);
                        let _ = status_tx.send(format!("没有声音输出：{e}"));
                    }
                }
            })
            .expect("failed to spawn audio thread");

        AudioHandle {
            tx: msg_tx,
            tiers,
            status_rx: Mutex::new(status_rx),
            status: OnceLock::new(),
        }
    }

    pub fn status(&self) -> String {
        let device = self
            .status
            .get_or_init(|| {
                self.status_rx
                    .lock()
                    .unwrap()
                    .recv()
                    .unwrap_or_else(|_| "音频初始化失败".to_string())
            })
            .clone();
        if device.starts_with("没有声音输出") || device == "音频初始化失败" {
            return device;
        }
        format!("音色：{} · {device}", self.tiers.snapshot().display_name())
    }

    pub fn send(&self, msg: Msg) {
        let _ = self.tx.send(msg);
    }
}

/// Expressive Touch & Humanization processor for laptop keyboard input.
/// Gives live notes organic velocity shading across the 5 recorded piano hammer layers.
struct TouchHumanizer {
    rng_state: u32,
    sample_clock: u64,
    last_player_sample: u64,
}

impl TouchHumanizer {
    fn new() -> Self {
        TouchHumanizer {
            rng_state: 0x5EED_CAFE,
            sample_clock: 0,
            last_player_sample: 0,
        }
    }

    #[inline]
    fn advance(&mut self, frames: u32) {
        self.sample_clock = self.sample_clock.wrapping_add(u64::from(frames));
    }

    /// Fast xorshift32 returning a value in `[-1.0, 1.0]`.
    #[inline]
    fn next_bipolar(&mut self) -> f32 {
        let mut x = self.rng_state;
        x ^= x << 13;
        x ^= x >> 17;
        x ^= x << 5;
        self.rng_state = x;
        ((x >> 8) as f32 / ((1u32 << 24) as f32)) * 2.0 - 1.0
    }

    /// Shape a player note's velocity based on phrasing speed, register, and subtle human micro-touch.
    fn shape_player_velocity(&mut self, pitch: u8, raw_vel: u8, sample_rate: u32) -> i32 {
        let elapsed_samples = self.sample_clock.saturating_sub(self.last_player_sample);
        let ioi_ms = (elapsed_samples as f32) * 1000.0 / (sample_rate.max(1) as f32);

        // Only update phrase clock for distinct keystrokes (ignore simultaneous chord / Smart Harmony hits).
        let phrase_scale = if self.last_player_sample == 0 {
            1.02
        } else if ioi_ms < 28.0 {
            // Simultaneous chord tone or Smart Harmony voice: keep its intended voicing cleanly.
            1.0
        } else if ioi_ms < 140.0 {
            // Fast melodic runs: slightly lighter & pearly like nimble fingers.
            0.89 + (ioi_ms - 28.0) / 112.0 * 0.08
        } else if ioi_ms > 380.0 {
            // Deliberate landing after a breath/pause: fuller, singing attack.
            1.05
        } else {
            1.0
        };

        if ioi_ms >= 28.0 || self.last_player_sample == 0 {
            self.last_player_sample = self.sample_clock;
        }

        // Gentle register balance across the 88 keys:
        // - Deep bass slightly controlled so wound strings stay rich rather than boomy
        // - Singing mid-treble (C4..C6) natural and clear
        // - Extreme upper treble gently tamed so it sparkles without harshness
        let register_scale = if pitch < 45 {
            0.93 + (f32::from(pitch.saturating_sub(21)) / 24.0) * 0.07
        } else if pitch > 86 {
            1.0 - (f32::from(pitch - 86) / 22.0) * 0.10
        } else {
            1.0
        };

        // Subtle organic micro-variation (±4.5 velocity) so repeated keys never sound identical.
        let jitter = self.next_bipolar() * 4.5;
        let shaped = f32::from(raw_vel) * phrase_scale * register_scale + jitter;
        (shaped.round() as i32).clamp(18, 126)
    }
}

/// Crisp woody metronome click synthesized inline in the audio callback.
struct ClickVoice {
    phase1: f32,
    phase2: f32,
    inc1: f32,
    inc2: f32,
    env: f32,
    decay: f32,
    amp: f32,
    remaining: u32,
}

impl ClickVoice {
    fn new(sample_rate: u32, accent: MetronomeAccent) -> Self {
        let sr = sample_rate as f32;
        let (f1, f2, tau, amp, dur_ms) = match accent {
            MetronomeAccent::Strong => (1420.0, 2860.0, 0.011, 0.36, 55.0),
            MetronomeAccent::Medium => (1180.0, 2380.0, 0.010, 0.30, 50.0),
            MetronomeAccent::Weak => (960.0, 1940.0, 0.009, 0.25, 45.0),
        };
        ClickVoice {
            phase1: 0.0,
            phase2: 0.0,
            inc1: TAU * f1 / sr,
            inc2: TAU * f2 / sr,
            env: 1.0,
            decay: (-1.0 / (tau * sr)).exp(),
            amp,
            remaining: ((dur_ms / 1000.0) * sr) as u32,
        }
    }

    #[inline]
    fn next_sample(&mut self) -> f32 {
        if self.remaining == 0 {
            return 0.0;
        }
        self.remaining -= 1;
        let s = (self.phase1.sin() * 0.72 + self.phase2.sin() * 0.28) * self.env * self.amp;
        self.phase1 += self.inc1;
        if self.phase1 > TAU {
            self.phase1 -= TAU;
        }
        self.phase2 += self.inc2;
        if self.phase2 > TAU {
            self.phase2 -= TAU;
        }
        self.env *= self.decay;
        s
    }

    fn finished(&self) -> bool {
        self.remaining == 0 || self.env < 1e-4
    }
}

enum SynthBackend {
    DualSoundFont {
        piano_synth: Box<rustysynth::Synthesizer>,
        band_synth: Option<Box<rustysynth::Synthesizer>>,
    },
    Builtin(Piano),
}

/// Simple stereo pre-delay ring buffer (22 ms) so dry hammer transients arrive crisp & clear
/// before the concert hall reflections bloom.
struct StereoPreDelay {
    buf_l: Vec<f32>,
    buf_r: Vec<f32>,
    idx: usize,
}

impl StereoPreDelay {
    fn new(sample_rate: u32, ms: f32) -> Self {
        let len = (((sample_rate as f32) * ms / 1000.0).round() as usize).max(16);
        StereoPreDelay {
            buf_l: vec![0.0; len],
            buf_r: vec![0.0; len],
            idx: 0,
        }
    }

    #[inline]
    fn process(&mut self, in_l: f32, in_r: f32) -> (f32, f32) {
        let out_l = self.buf_l[self.idx];
        let out_r = self.buf_r[self.idx];
        self.buf_l[self.idx] = in_l;
        self.buf_r[self.idx] = in_r;
        self.idx += 1;
        if self.idx >= self.buf_l.len() {
            self.idx = 0;
        }
        (out_l, out_r)
    }
}

/// Damped comb filter with denormal protection.
struct CombFilter {
    buf: Vec<f32>,
    idx: usize,
    filter_store: f32,
    feedback: f32,
    damp1: f32,
    damp2: f32,
}

impl CombFilter {
    fn new(len: usize, feedback: f32, damp: f32) -> Self {
        CombFilter {
            buf: vec![0.0; len.max(16)],
            idx: 0,
            filter_store: 0.0,
            feedback,
            damp1: damp,
            damp2: 1.0 - damp,
        }
    }

    #[inline]
    fn process(&mut self, input: f32) -> f32 {
        let out = self.buf[self.idx];
        let mut store = out * self.damp2 + self.filter_store * self.damp1;
        if store.abs() < 1e-20 {
            store = 0.0;
        }
        self.filter_store = store;
        self.buf[self.idx] = input + store * self.feedback;
        self.idx += 1;
        if self.idx >= self.buf.len() {
            self.idx = 0;
        }
        out
    }
}

struct AllpassFilter {
    buf: Vec<f32>,
    idx: usize,
}

impl AllpassFilter {
    fn new(len: usize) -> Self {
        AllpassFilter {
            buf: vec![0.0; len.max(16)],
            idx: 0,
        }
    }

    #[inline]
    fn process(&mut self, input: f32) -> f32 {
        let buf_out = self.buf[self.idx];
        let out = -input + buf_out;
        let next = input + buf_out * 0.5;
        self.buf[self.idx] = if next.abs() < 1e-20 { 0.0 } else { next };
        self.idx += 1;
        if self.idx >= self.buf.len() {
            self.idx = 0;
        }
        out
    }
}

/// True Stereo Studio Concert Hall Reverb (Freeverb 8-comb + 4-allpass per channel + 22 ms pre-delay).
/// Preserves left-to-right soundboard stereo image and crisp hammer attacks with warm air damping.
struct HallReverb {
    pre_delay: StereoPreDelay,
    combs_l: [CombFilter; 8],
    combs_r: [CombFilter; 8],
    allpass_l: [AllpassFilter; 4],
    allpass_r: [AllpassFilter; 4],
}

impl HallReverb {
    fn new(sample_rate: u32) -> Self {
        let scale = sample_rate as f32 / 44100.0;
        let s = |n: usize| ((n as f32) * scale).round() as usize;
        // Jezar Freeverb prime-ish lengths tuned for warm wood concert hall (no metallic ringing).
        let fb = 0.815;
        let damp = 0.44;
        let comb_lens = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617];
        let ap_lens = [556, 441, 341, 225];
        HallReverb {
            pre_delay: StereoPreDelay::new(sample_rate, 22.0),
            combs_l: comb_lens.map(|n| CombFilter::new(s(n), fb, damp)),
            combs_r: comb_lens.map(|n| CombFilter::new(s(n + 23), fb, damp)),
            allpass_l: ap_lens.map(|n| AllpassFilter::new(s(n))),
            allpass_r: ap_lens.map(|n| AllpassFilter::new(s(n + 23))),
        }
    }

    #[inline]
    fn process_stereo(&mut self, in_l: f32, in_r: f32, wet: f32) -> (f32, f32) {
        if wet <= 0.001 {
            return (in_l, in_r);
        }
        let (pd_l, pd_r) = self.pre_delay.process(in_l, in_r);
        // Gentle stereo cross-feed (78% same side, 22% opposite side) preserves wide grand piano staging.
        let tank_l = (pd_l * 0.78 + pd_r * 0.22) * 0.095;
        let tank_r = (pd_r * 0.78 + pd_l * 0.22) * 0.095;

        let mut out_l = 0.0;
        let mut out_r = 0.0;
        for c in &mut self.combs_l {
            out_l += c.process(tank_l);
        }
        for c in &mut self.combs_r {
            out_r += c.process(tank_r);
        }
        for ap in &mut self.allpass_l {
            out_l = ap.process(out_l);
        }
        for ap in &mut self.allpass_r {
            out_r = ap.process(out_r);
        }

        let wet_mix = wet * 0.34;
        // Slight dry trim at high wet levels so output loudness stays balanced across reverb slider range.
        let dry_mix = 1.0 - wet * 0.12;
        (in_l * dry_mix + out_l * wet_mix, in_r * dry_mix + out_r * wet_mix)
    }
}

/// Stereo DC blocker: removes DC offset and sub-20 Hz rumble, leaves the audible band flat.
/// Deliberately adds no low-mid boost; the piano samples are already dark on their own.
struct SoundboardPolish {
    dc_x_l: f32,
    dc_y_l: f32,
    dc_x_r: f32,
    dc_y_r: f32,
    dc_r: f32,
}

impl SoundboardPolish {
    fn new(sample_rate: u32) -> Self {
        let sr = sample_rate.max(8000) as f32;
        // 18 Hz DC blocker pole
        let dc_r = 1.0 - (TAU * 18.0 / sr).min(0.05);
        SoundboardPolish {
            dc_x_l: 0.0,
            dc_y_l: 0.0,
            dc_x_r: 0.0,
            dc_y_r: 0.0,
            dc_r,
        }
    }

    #[inline]
    fn process(&mut self, in_l: f32, in_r: f32) -> (f32, f32) {
        let y_l = in_l - self.dc_x_l + self.dc_r * self.dc_y_l;
        self.dc_x_l = in_l;
        self.dc_y_l = if y_l.abs() < 1e-20 { 0.0 } else { y_l };

        let y_r = in_r - self.dc_x_r + self.dc_r * self.dc_y_r;
        self.dc_x_r = in_r;
        self.dc_y_r = if y_r.abs() < 1e-20 { 0.0 } else { y_r };

        (self.dc_y_l, self.dc_y_r)
    }
}

/// Which synthesizer owns a given deferred `note_off` event.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum TargetSynth {
    Piano,
    Band,
}

struct Engine {
    swaps: Option<Receiver<tiers::Swap>>,
    fading: Option<tiers::Fade>,
    backend: SynthBackend,
    sample_rate: u32,
    settings: AudioSettings,
    pedal_down: bool,
    /// Current GM program loaded on each MIDI channel 0..16 of `band_synth`.
    band_programs: [i32; 16],
    /// FIFO for overlapping accompaniment notes: original channel, pitch, target and program.
    active_accomp: Vec<(u8, u8, TargetSynth, i32)>,
    /// Pending deferred `note_off` events for Natural Release Tail: `(target, channel, pitch, frames_left)`.
    deferred_offs: Vec<(TargetSynth, i32, u8, u32)>,
    /// Expressive touch humanizer for live laptop keyboard notes.
    humanizer: TouchHumanizer,
    /// Active metronome click voices mixed directly into output.
    clicks: Vec<ClickVoice>,
    /// True stereo concert-hall reverb tail.
    hall_reverb: HallReverb,
    /// DC blocker.
    polish: SoundboardPolish,
}

impl Engine {
    fn new(backend: SynthBackend, sample_rate: u32) -> Self {
        let settings = AudioSettings::default();
        let mut engine = Engine {
            swaps: None,
            fading: None,
            backend,
            sample_rate,
            settings: settings.clone(),
            pedal_down: false,
            band_programs: [-1; 16],
            active_accomp: Vec::with_capacity(MIDI_KEYS),
            deferred_offs: Vec::with_capacity(2 * MIDI_KEYS),
            humanizer: TouchHumanizer::new(),
            clicks: Vec::with_capacity(4),
            hall_reverb: HallReverb::new(sample_rate),
            polish: SoundboardPolish::new(sample_rate),
        };
        engine.apply_settings(settings);
        engine
    }

    fn apply_settings(&mut self, settings: AudioSettings) {
        let mode_changed = self.settings.accomp_mode != settings.accomp_mode;
        let master = settings.master_volume.clamp(0.0, 2.0);
        self.settings = settings;
        match &mut self.backend {
            SynthBackend::DualSoundFont {
                piano_synth,
                band_synth,
            } => {
                let volume = piano_volume(piano_synth.get_sound_font().get_info().get_bank_name());
                piano_synth.set_master_volume(volume * master);
                if let Some(band) = band_synth {
                    band.set_master_volume(BAND_BASE_VOLUME * master);
                    // Keep band internal reverb/chorus subtle since master HallReverb handles room ambience.
                    for ch in 0..16i32 {
                        band.process_midi_message(ch, 0xB0, 91, 0);
                        band.process_midi_message(ch, 0xB0, 93, if ch == 9 { 0 } else { 8 });
                    }
                }
                if mode_changed {
                    self.band_programs = [-1; 16];
                }
            }
            SynthBackend::Builtin(piano) => {
                piano.set_master_volume(master);
            }
        }
    }

    fn resolve_accomp_channel(channel: u8, is_drum: bool) -> i32 {
        if is_drum || channel == 9 {
            9
        } else {
            let ch = i32::from(channel % 16);
            if ch == 0 {
                1
            } else {
                ch
            }
        }
    }

    /// Acoustic strings decay naturally longer in the bass and crisper in the treble.
    fn register_tail_ms(&self, base_tail_ms: u32, pitch: u8) -> u32 {
        if base_tail_ms == 0 {
            return 0;
        }
        let reg = (f32::from(pitch.clamp(21, 108) - 21)) / 87.0;
        let factor = 1.35 * (1.0 - reg) + 0.62 * reg;
        ((base_tail_ms as f32) * factor).round().max(40.0) as u32
    }

    fn raw_note_off(&mut self, target: TargetSynth, channel: i32, pitch: u8) {
        match &mut self.backend {
            SynthBackend::DualSoundFont {
                piano_synth,
                band_synth,
            } => match target {
                TargetSynth::Piano => piano_synth.note_off(channel, i32::from(pitch)),
                TargetSynth::Band => {
                    if let Some(band) = band_synth {
                        band.note_off(channel, i32::from(pitch));
                    } else {
                        piano_synth.note_off(channel, i32::from(pitch));
                    }
                }
            },
            SynthBackend::Builtin(piano) => piano.note_off(pitch),
        }
    }

    fn handle(&mut self, msg: Msg) {
        match msg {
            Msg::NoteOn { pitch: 128.., .. } | Msg::NoteOff { pitch: 128.., .. } => return,
            Msg::NoteOn {
                pitch,
                velocity,
                is_accomp,
                channel,
                program,
                is_drum,
            } => {
                let base_vel = velocity.clamp(1, 127);
                let is_band_mode = self.settings.accomp_mode != "piano";
                if is_accomp {
                    if (is_drum || channel == 9) && !is_band_mode {
                        return;
                    }
                    let ch = Self::resolve_accomp_channel(channel, is_drum);
                    let target_prog = if is_band_mode && ch != 9 {
                        nearest_band_program(program)
                    } else {
                        0
                    };
                    // Route acoustic piano accompaniment (program 0) to the dedicated Concert Grand Piano SF2!
                    let use_piano_synth = ch != 9 && (!is_band_mode || target_prog == 0);
                    let target = if use_piano_synth {
                        TargetSynth::Piano
                    } else {
                        TargetSynth::Band
                    };
                    if ch != 9 {
                        // Bound overlapping strikes even on a malformed stream with no releases.
                        if self.active_accomp.len() == MIDI_KEYS {
                            return;
                        }
                        self.active_accomp.push((channel, pitch, target, target_prog));
                    }
                    self.deferred_offs
                        .retain(|&(t, c, p, _)| (t, c, p) != (target, ch, pitch));

                    let vol_scale = if ch == 9 {
                        (self.settings.accomp_volume * 0.82).clamp(0.0, 1.2)
                    } else {
                        self.settings.accomp_volume.clamp(0.0, 1.5)
                    };
                    let scaled = ((f32::from(base_vel) * vol_scale).round() as i32).clamp(1, 127);

                    match &mut self.backend {
                        SynthBackend::DualSoundFont {
                            piano_synth,
                            band_synth,
                            ..
                        } => {
                            if use_piano_synth || band_synth.is_none() {
                                strike_piano(piano_synth, ch, pitch, scaled);
                            } else if let Some(band) = band_synth {
                                if ch != 9 && self.band_programs[ch as usize] != target_prog {
                                    band.process_midi_message(ch, 0xC0, target_prog, 0);
                                    self.band_programs[ch as usize] = target_prog;
                                }
                                band.note_on(ch, i32::from(pitch), scaled);
                            }
                        }
                        SynthBackend::Builtin(piano) => {
                            if ch != 9 {
                                piano.note_on(pitch, scaled as u8);
                            }
                        }
                    }
                } else {
                    self.deferred_offs
                        .retain(|(t, ch, p, _)| !(*t == TargetSynth::Piano && *ch == 0 && *p == pitch));
                    let expressive_vel = self
                        .humanizer
                        .shape_player_velocity(pitch, base_vel, self.sample_rate);
                    match &mut self.backend {
                        SynthBackend::DualSoundFont { piano_synth, .. } => {
                            strike_piano(piano_synth, 0, pitch, expressive_vel);
                        }
                        SynthBackend::Builtin(piano) => {
                            piano.note_on(pitch, expressive_vel as u8);
                        }
                    }
                }
            }
            Msg::NoteOff {
                pitch,
                is_accomp,
                channel,
                is_drum,
            } => {
                if is_accomp {
                    let ch = Self::resolve_accomp_channel(channel, is_drum);
                    if ch == 9 {
                        self.raw_note_off(TargetSynth::Band, 9, pitch);
                        return;
                    }
                    let Some(idx) = self
                        .active_accomp
                        .iter()
                        .position(|&(c, p, _, _)| (c, p) == (channel, pitch))
                    else {
                        return;
                    };
                    let (_, _, target, prog) = self.active_accomp.remove(idx);
                    // RustySynth releases every voice for a channel/key, including a newer strike.
                    if self
                        .active_accomp
                        .iter()
                        .any(|&(c, p, t, _)| t == target && p == pitch && Self::resolve_accomp_channel(c, false) == ch)
                    {
                        return;
                    }
                    let is_sustained_inst =
                        target == TargetSynth::Band && matches!(prog, 16 | 40 | 42 | 48 | 49 | 52 | 56 | 65 | 73 | 88 | 89);
                    let tail_ms = if is_sustained_inst {
                        140
                    } else {
                        self.register_tail_ms(self.settings.natural_tail_ms.min(480), pitch)
                    };
                    if !self.pedal_down && tail_ms > 0 {
                        let delay_frames = ((u64::from(tail_ms) * u64::from(self.sample_rate)) / 1000).max(1) as u32;
                        self.deferred_offs
                            .retain(|&(t, c, p, _)| (t, c, p) != (target, ch, pitch));
                        self.deferred_offs.push((target, ch, pitch, delay_frames));
                    } else {
                        self.deferred_offs
                            .retain(|&(t, c, p, _)| (t, c, p) != (target, ch, pitch));
                        self.raw_note_off(target, ch, pitch);
                    }
                } else {
                    let tail_ms = self.register_tail_ms(self.settings.natural_tail_ms, pitch);
                    if !self.pedal_down && tail_ms > 0 {
                        let delay_frames = ((u64::from(tail_ms) * u64::from(self.sample_rate)) / 1000).max(1) as u32;
                        self.deferred_offs
                            .retain(|(t, c, p, _)| !(*t == TargetSynth::Piano && *c == 0 && *p == pitch));
                        self.deferred_offs
                            .push((TargetSynth::Piano, 0, pitch, delay_frames));
                    } else {
                        self.deferred_offs
                            .retain(|(t, c, p, _)| !(*t == TargetSynth::Piano && *c == 0 && *p == pitch));
                        self.raw_note_off(TargetSynth::Piano, 0, pitch);
                    }
                }
            }
            Msg::Pedal(down) => {
                self.pedal_down = down;
                match &mut self.backend {
                    SynthBackend::DualSoundFont {
                        piano_synth,
                        band_synth,
                    } => {
                        let val = if down { 127 } else { 0 };
                        for ch in 0..16i32 {
                            if ch == 9 {
                                continue;
                            }
                            piano_synth.process_midi_message(ch, 0xB0, 64, val);
                            if let Some(band) = band_synth {
                                let prog = self.band_programs[ch as usize];
                                if !down || matches!(prog, -1 | 0 | 4 | 24 | 25 | 27 | 46) {
                                    band.process_midi_message(ch, 0xB0, 64, val);
                                }
                            }
                        }
                    }
                    SynthBackend::Builtin(piano) => {
                        piano.set_pedal(down);
                    }
                }
                if down {
                    while let Some((t, c, p, _)) = self.deferred_offs.pop() {
                        self.raw_note_off(t, c, p);
                    }
                }
            }
            Msg::AllOff => {
                self.active_accomp.clear();
                self.deferred_offs.clear();
                self.pedal_down = false;
                match &mut self.backend {
                    SynthBackend::DualSoundFont {
                        piano_synth,
                        band_synth,
                    } => {
                        for ch in 0..16i32 {
                            if ch != 9 {
                                piano_synth.process_midi_message(ch, 0xB0, 64, 0);
                                if let Some(band) = band_synth {
                                    band.process_midi_message(ch, 0xB0, 64, 0);
                                }
                            }
                        }
                        piano_synth.note_off_all(false);
                        if let Some(band) = band_synth {
                            band.note_off_all(false);
                        }
                    }
                    SynthBackend::Builtin(piano) => {
                        piano.all_off();
                    }
                }
            }
            Msg::Metronome { accent } => {
                if self.clicks.len() >= 4 {
                    self.clicks.remove(0);
                }
                self.clicks.push(ClickVoice::new(self.sample_rate, accent));
            }
            Msg::UpdateSettings(settings) => {
                self.apply_settings(settings);
            }
        }
    }

    fn tick_deferred_offs(&mut self, frames: u32) {
        for i in (0..self.deferred_offs.len()).rev() {
            if self.deferred_offs[i].3 <= frames {
                let (target, ch, pitch, _) = self.deferred_offs.swap_remove(i);
                self.raw_note_off(target, ch, pitch);
            } else {
                self.deferred_offs[i].3 -= frames;
            }
        }
    }

    fn next_click_sample(&mut self) -> f32 {
        if self.clicks.is_empty() {
            return 0.0;
        }
        let mut sum = 0.0;
        for c in &mut self.clicks {
            sum += c.next_sample();
        }
        self.clicks.retain(|c| !c.finished());
        sum * self.settings.master_volume.clamp(0.0, 2.0)
    }

    fn render<T: SizedSample + FromSample<f32>>(&mut self, out: &mut [T], channels: usize) {
        let frames = out.len() / channels;
        self.humanizer.advance(frames as u32);
        self.tick_deferred_offs(frames as u32);
        for block in out.chunks_mut(TARGET_BUFFER as usize * channels) {
            self.render_block(block, channels);
        }
    }

    fn render_block<T: SizedSample + FromSample<f32>>(&mut self, out: &mut [T], channels: usize) {
        let frames = out.len() / channels;

        let wet = self.settings.reverb.clamp(0.0, 1.0);
        match &mut self.backend {
            SynthBackend::DualSoundFont {
                piano_synth,
                band_synth,
            } => {
                // Fixed scratch space, including the first callback and partial final blocks.
                let [mut piano_l, mut piano_r, mut band_l, mut band_r] = [[0.0; TARGET_BUFFER as usize]; 4];
                piano_synth.render(&mut piano_l[..frames], &mut piano_r[..frames]);
                if let Some(fade) = &mut self.fading {
                    if fade.mix(&mut piano_l[..frames], &mut piano_r[..frames]) {
                        self.fading.take().unwrap().finish();
                    }
                }
                if let Some(band) = band_synth {
                    band.render(&mut band_l[..frames], &mut band_r[..frames]);
                }

                let click_gain = self.settings.master_volume.clamp(0.0, 2.0);
                let has_clicks = !self.clicks.is_empty();
                for (i, frame) in out.chunks_mut(channels).enumerate() {
                    let raw_l = piano_l[i] + band_l[i];
                    let raw_r = piano_r[i] + band_r[i];
                    let (pl, pr) = self.polish.process(raw_l, raw_r);
                    let (rl, rr) = self.hall_reverb.process_stereo(pl, pr, wet);
                    let click = if has_clicks {
                        let mut c_sum = 0.0;
                        for ck in &mut self.clicks {
                            c_sum += ck.next_sample();
                        }
                        c_sum * click_gain
                    } else {
                        0.0
                    };
                    for (c, s) in frame.iter_mut().enumerate() {
                        let base = if c % 2 == 0 { rl } else { rr };
                        *s = T::from_sample(soft_limit(base + click));
                    }
                }
                if has_clicks {
                    self.clicks.retain(|c| !c.finished());
                }
            }
            SynthBackend::Builtin(_) => {
                for frame in out.chunks_mut(channels) {
                    let click = self.next_click_sample();
                    let piano_s = match &mut self.backend {
                        SynthBackend::Builtin(piano) => piano.next_sample(),
                        _ => 0.0,
                    };
                    let v = (piano_s + click).clamp(-1.0, 1.0);
                    for s in frame.iter_mut() {
                        *s = T::from_sample(v);
                    }
                }
            }
        }
    }
}

fn user_soundfont_candidates() -> Vec<PathBuf> {
    let mut v = Vec::new();
    if let Ok(p) = std::env::var("LAPTOPPIANO_SF2") {
        v.push(PathBuf::from(p));
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            v.push(dir.join("piano.sf2"));
            v.push(dir.join("../Resources/piano.sf2"));
        }
    }
    v
}

fn piano_volume(bank: &str) -> f32 {
    match bank {
        C5_BANK => C5_VOLUME,
        ULTRA_BANK => ULTRA_VOLUME,
        _ => PIANO_BASE_VOLUME,
    }
}

fn strike_piano(synth: &mut rustysynth::Synthesizer, channel: i32, pitch: u8, velocity: i32) {
    let velocity = if synth.get_sound_font().get_info().get_bank_name() == ULTRA_BANK {
        match velocity {
            1..=24 => 24,
            25..=48 => 48,
            _ => ((velocity + 7) / 8 * 8).min(127),
        }
    } else {
        velocity
    };
    synth.note_on(channel, i32::from(pitch), velocity);
}

fn make_synth(
    sf: &Arc<rustysynth::SoundFont>,
    sample_rate: u32,
    enable_effects: bool,
) -> Option<Box<rustysynth::Synthesizer>> {
    let mut settings = rustysynth::SynthesizerSettings::new(sample_rate as i32);
    if !enable_effects {
        settings.maximum_polyphony = 256;
    }
    settings.enable_reverb_and_chorus = enable_effects;
    rustysynth::Synthesizer::new(sf, &settings).ok().map(Box::new)
}

fn load_band_synth(sample_rate: u32) -> Option<Box<rustysynth::Synthesizer>> {
    let sf = rustysynth::SoundFont::new(&mut std::io::Cursor::new(EMBEDDED_BAND)).ok()?;
    make_synth(&Arc::new(sf), sample_rate, true)
}

fn load_plus_synth(sample_rate: u32) -> Option<Box<rustysynth::Synthesizer>> {
    let sf = rustysynth::SoundFont::new(&mut std::io::Cursor::new(EMBEDDED_GRAND_PIANO)).ok()?;
    make_synth(&Arc::new(sf), sample_rate, false)
}

#[cfg(test)]
fn make_engine(sample_rate: u32) -> (Engine, String) {
    make_engine_with_candidates(sample_rate, user_soundfont_candidates())
}

fn make_engine_with_candidates(sample_rate: u32, candidates: Vec<PathBuf>) -> (Engine, String) {
    let band_synth = load_band_synth(sample_rate);

    // 1. User-supplied SoundFont override (for custom piano banks).
    for path in candidates {
        if let Some(piano_synth) = tiers::load_file(&path, sample_rate, None) {
            let name = match piano_synth.get_sound_font().get_info().get_bank_name() {
                C5_BANK => "Yamaha C5 · Salamander Bright".to_owned(),
                ULTRA_BANK => "Steinway D · bitKlavier Grand".to_owned(),
                _ => path.file_name().unwrap_or_default().to_string_lossy().into_owned(),
            };
            return (
                Engine::new(
                    SynthBackend::DualSoundFont {
                        piano_synth,
                        band_synth,
                    },
                    sample_rate,
                ),
                format!("音色：{name}"),
            );
        }
    }

    // 2. Embedded 5-velocity-layer 44.1 kHz Yamaha Concert Grand Piano + Band accompaniment.
    if let Some(piano_synth) = load_plus_synth(sample_rate) {
        let status = if band_synth.is_some() {
            "音色：Yamaha 音乐厅大钢琴 + 原曲乐队音源".to_string()
        } else {
            "音色：Yamaha 音乐厅大钢琴音源".to_string()
        };
        return (
            Engine::new(
                SynthBackend::DualSoundFont {
                    piano_synth,
                    band_synth,
                },
                sample_rate,
            ),
            status,
        );
    }

    // 3. Fallback to band.sf2 piano if grand_piano.sf2 somehow failed.
    if let Some(piano_synth) = band_synth {
        return (
            Engine::new(
                SynthBackend::DualSoundFont {
                    piano_synth,
                    band_synth: None,
                },
                sample_rate,
            ),
            "音色：音乐厅大钢琴 + 原曲乐队音源".to_string(),
        );
    }

    (
        Engine::new(SynthBackend::Builtin(Piano::new(sample_rate as f32)), sample_rate),
        "音色：内置合成钢琴".to_string(),
    )
}

type RunningStream = (cpal::Stream, String, Sender<tiers::Swap>, u32);

fn build_stream(low_latency: bool, rx: Receiver<Msg>) -> Result<RunningStream, (Receiver<Msg>, String)> {
    let host = cpal::default_host();
    let Some(device) = host.default_output_device() else {
        return Err((rx, "找不到音频输出设备".into()));
    };
    let supported = match device.default_output_config() {
        Ok(c) => c,
        Err(e) => return Err((rx, e.to_string())),
    };
    let buffer_size = match supported.buffer_size() {
        SupportedBufferSize::Range { min, max } if low_latency => BufferSize::Fixed(TARGET_BUFFER.clamp(*min, *max)),
        _ if low_latency => return Err((rx, "设备不报告缓冲范围".into())),
        _ => BufferSize::Default,
    };
    let format = supported.sample_format();
    let mut config: StreamConfig = supported.into();
    config.buffer_size = buffer_size;

    let rate = config.sample_rate;
    let (mut engine, _) = make_engine_with_candidates(rate, vec![]);
    let (swaps, receive) = channel();
    engine.swaps = Some(receive);
    let latency = match buffer_size {
        BufferSize::Fixed(n) => format!("缓冲 {:.1} ms", n as f32 * 1000.0 / config.sample_rate as f32),
        BufferSize::Default => "缓冲 系统默认".to_string(),
    };
    let status = format!("{} Hz · {latency}", config.sample_rate);

    let (handoff, input) = channel();
    let stream = match format {
        SampleFormat::F32 => run::<f32>(&device, config, engine, input),
        SampleFormat::I16 => run::<i16>(&device, config, engine, input),
        SampleFormat::U16 => run::<u16>(&device, config, engine, input),
        SampleFormat::I32 => run::<i32>(&device, config, engine, input),
        other => return Err((rx, format!("不支持的音频格式 {other}"))),
    };
    let stream = match stream {
        Ok(s) => s,
        Err(e) => return Err((rx, e)),
    };
    if let Err(e) = stream.play() {
        return Err((rx, e.to_string()));
    }
    if let Err(error) = handoff.send(rx) {
        return Err((error.0, "音频输出已停止".into()));
    }
    Ok((stream, status, swaps, rate))
}

fn run<T: SizedSample + FromSample<f32> + 'static>(
    device: &cpal::Device,
    config: StreamConfig,
    mut engine: Engine,
    input: Receiver<Receiver<Msg>>,
) -> Result<cpal::Stream, String> {
    let channels = config.channels as usize;
    let mut messages = None;
    device
        .build_output_stream(
            config,
            move |out: &mut [T], _| {
                engine.accept_swap();
                if messages.is_none() {
                    messages = input.try_recv().ok();
                }
                if let Some(rx) = &messages {
                    while let Ok(msg) = rx.try_recv() {
                        engine.handle(msg);
                    }
                }
                engine.render(out, channels);
            },
            |err| eprintln!("audio stream error: {err}"),
            None,
        )
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn missing_piano_uses_embedded_grand() {
        let path = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("Cargo.toml/piano.sf2");
        let (_, status) = make_engine_with_candidates(48_000, vec![path]);
        assert!(status.contains("Yamaha 音乐厅大钢琴"));
    }

    #[test]
    fn invalid_piano_uses_embedded_grand() {
        let path = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("Cargo.toml");
        assert!(path.is_file());
        let (_, status) = make_engine_with_candidates(48_000, vec![path]);
        assert!(status.contains("Yamaha 音乐厅大钢琴"));
    }

    #[test]
    fn only_versioned_c5_bank_gets_gain_compensation() {
        assert_eq!(piano_volume("LaptopPiano C5 Bright v1"), C5_VOLUME);
        for bank in ["piano.sf2", "Sound Bank", "Grand Piano", "LaptopPiano C5 Bright v2"] {
            assert_eq!(piano_volume(bank), PIANO_BASE_VOLUME);
        }
    }

    #[test]
    fn only_bright_steinway_v2_gets_ultra_gain() {
        assert_eq!(piano_volume("LaptopPiano Steinway D v2"), 64.0);
        assert_eq!(piano_volume("LaptopPiano Steinway D v1"), PIANO_BASE_VOLUME);
    }

    #[test]
    #[ignore = "Set LAPTOPPIANO_PACKS to the folder containing both tier banks"]
    fn tier_pedal_mix_preserves_all_88_keys() {
        let dir = PathBuf::from(std::env::var_os("LAPTOPPIANO_PACKS").unwrap());
        for (id, name, volume) in [
            ("plus", "Yamaha 音乐厅大钢琴", PIANO_BASE_VOLUME),
            ("pro", "Yamaha C5", C5_VOLUME),
            ("ultra", "Steinway D", ULTRA_VOLUME),
        ] {
            let (engine, status) = make_engine_with_candidates(48_000, vec![dir.join(format!("piano-{id}.sf2"))]);
            assert!(status.contains(name));
            println!("{status}");
            check_pedal_mix(engine, volume);
        }
    }

    fn check_pedal_mix(engine: Engine, volume: f32) {
        let SynthBackend::DualSoundFont { mut piano_synth, .. } = engine.backend else {
            panic!("missing C5 synth");
        };
        assert_eq!(piano_synth.get_maximum_polyphony(), 256);
        assert_eq!(piano_synth.get_master_volume(), volume * engine.settings.master_volume);
        let mut render = |group: Option<u8>| {
            piano_synth.reset();
            piano_synth.process_midi_message(0, 0xB0, 64, 127);
            let mut samples = vec![0.0; 2 * 6 * 48_000];
            let (left, right) = samples.split_at_mut(6 * 48_000);
            for (index, (left, right)) in left.chunks_mut(7680).zip(right.chunks_mut(7680)).enumerate() {
                let chord = index as u8;
                let play = chord < 11 && group.is_none_or(|part| part == chord % 4);
                if play {
                    for key in 0..8 {
                        piano_synth.note_on(0, 21 + 11 * key + i32::from(chord), 88);
                    }
                }
                piano_synth.render(left, right);
                if play {
                    for key in 0..8 {
                        piano_synth.note_off(0, 21 + 11 * key + i32::from(chord));
                    }
                }
            }
            samples
        };
        let start = std::time::Instant::now();
        let mut residual = render(None);
        println!("Pedal mix: {:.1}x real time", 6.0 / start.elapsed().as_secs_f64());
        assert!(residual[5 * 48_000..6 * 48_000].iter().any(|value| value.abs() > 0.001));
        for part in 0..4 {
            for (sample, reference) in residual.iter_mut().zip(render(Some(part))) {
                *sample -= reference;
            }
        }
        assert!(residual.iter().all(|value| value.abs() < 0.00001));
    }

    #[test]
    fn embedded_grand_piano_loads_and_renders_dynamics() {
        let (mut engine, status) = make_engine_with_candidates(44_100, vec![]);
        assert!(
            status.contains("Yamaha"),
            "expected Yamaha Concert Grand SoundFont to load, got: {status}"
        );

        // Render a soft note (pp) and measure peak amplitude.
        engine.handle(Msg::NoteOn {
            pitch: 60,
            velocity: 45,
            is_accomp: false,
            channel: 0,
            program: 0,
            is_drum: false,
        });
        let mut soft_buf = vec![0.0f32; 4096 * 2];
        engine.render(&mut soft_buf, 2);
        let soft_peak = soft_buf.iter().map(|s| s.abs()).fold(0.0f32, f32::max);
        assert!(soft_peak > 0.01, "soft note should produce audible audio, peak={soft_peak}");

        engine.handle(Msg::AllOff);
        let mut clear_buf = vec![0.0f32; 44_100 * 2];
        engine.render(&mut clear_buf, 2);

        // Render a fortissimo chord (ff) and verify clear dynamic contrast & no clipping.
        for &p in &[48u8, 60, 64, 67] {
            engine.handle(Msg::NoteOn {
                pitch: p,
                velocity: 118,
                is_accomp: false,
                channel: 0,
                program: 0,
                is_drum: false,
            });
        }
        let mut loud_buf = vec![0.0f32; 4096 * 2];
        engine.render(&mut loud_buf, 2);
        let loud_peak = loud_buf.iter().map(|s| s.abs()).fold(0.0f32, f32::max);
        assert!(
            loud_peak > soft_peak * 2.0,
            "loud chord ({loud_peak}) should have strong dynamic contrast over soft note ({soft_peak})"
        );
        assert!(loud_peak <= 0.99, "soft limiter should prevent clipping, peak={loud_peak}");

        // Verify stereo separation exists (L and R are not identical).
        let diff_lr: f32 = loud_buf
            .chunks_exact(2)
            .map(|lr| (lr[0] - lr[1]).abs())
            .sum();
        assert!(diff_lr > 1.0, "expected true stereo soundstage, diff_lr={diff_lr}");
    }

    fn accomp_on(pitch: u8, program: u8) -> Msg {
        Msg::NoteOn {
            pitch,
            velocity: 110,
            is_accomp: true,
            channel: 1,
            program,
            is_drum: false,
        }
    }

    fn accomp_off(pitch: u8) -> Msg {
        Msg::NoteOff {
            pitch,
            is_accomp: true,
            channel: 1,
            is_drum: false,
        }
    }

    #[test]
    fn note_off_follows_original_synth_across_program_and_mode_changes() {
        let (mut engine, _) = make_engine(44_100);
        engine.handle(accomp_on(60, 16));
        engine.handle(accomp_on(64, 0));
        engine.handle(accomp_off(60));
        assert_eq!(engine.deferred_offs, [(TargetSynth::Band, 1, 60, 140 * 44_100 / 1000)]);
        engine.handle(accomp_on(60, 0));
        assert_eq!(engine.deferred_offs.len(), 1);
        engine.handle(Msg::AllOff);
        assert!(engine.active_accomp.is_empty());

        engine.handle(accomp_on(60, 16));
        engine.handle(Msg::UpdateSettings(AudioSettings {
            accomp_mode: "piano".into(),
            ..AudioSettings::default()
        }));
        engine.handle(accomp_on(60, 16));
        engine.handle(accomp_off(60));
        engine.handle(accomp_off(60));
        assert_eq!(engine.deferred_offs.len(), 2);
        assert_eq!(engine.deferred_offs[0].0, TargetSynth::Band);
        assert_eq!(engine.deferred_offs[1].0, TargetSynth::Piano);

        // Both MIDI channels 0 and 1 map to synth channel 1 for accompaniment.
        engine.handle(Msg::AllOff);
        engine.handle(accomp_on(60, 0));
        engine.handle(Msg::NoteOn {
            pitch: 60,
            velocity: 110,
            is_accomp: true,
            channel: 0,
            program: 0,
            is_drum: false,
        });
        engine.handle(accomp_off(60));
        assert!(engine.deferred_offs.is_empty());
        engine.handle(Msg::NoteOff {
            pitch: 60,
            is_accomp: true,
            channel: 0,
            is_drum: false,
        });
        assert_eq!(engine.deferred_offs.len(), 1);
    }

    #[test]
    fn pedal_up_releases_organ_loaded_after_pedal_down() {
        let (mut engine, _) = make_engine(44_100);
        engine.settings.reverb = 0.0;
        let mut buf = [0.0f32; 512];
        let peak = |buf: &[f32]| buf.iter().map(|x| x.abs()).fold(0.0, f32::max);
        engine.handle(Msg::Pedal(true));
        engine.handle(accomp_on(60, 16));
        for _ in 0..40 {
            engine.render(&mut buf, 2);
        }
        assert!(peak(&buf) > 0.01);
        engine.handle(accomp_off(60));
        engine.handle(Msg::Pedal(false));
        for _ in 0..862 {
            engine.render(&mut buf, 2);
        }
        assert!(peak(&buf) < 0.0001);
    }

    // Count allocations only on this test thread, including implicit Vec growth.
    struct CountingAllocator;
    thread_local! {
        static ALLOCS: std::cell::Cell<Option<usize>> = const { std::cell::Cell::new(None) };
    }

    #[global_allocator]
    static ALLOCATOR: CountingAllocator = CountingAllocator;

    // SAFETY: the counter never allocates, and all requests go to the same system allocator.
    unsafe impl std::alloc::GlobalAlloc for CountingAllocator {
        unsafe fn alloc(&self, layout: std::alloc::Layout) -> *mut u8 {
            ALLOCS.with(|count| count.set(count.get().map(|n| n + 1)));
            unsafe { std::alloc::System.alloc(layout) }
        }

        unsafe fn dealloc(&self, ptr: *mut u8, layout: std::alloc::Layout) {
            unsafe { std::alloc::System.dealloc(ptr, layout) }
        }
    }

    #[test]
    fn render_and_release_paths_do_not_allocate() {
        let (mut engine, _) = make_engine(44_100);
        let mut out = [f32::NAN; 2050];
        let settings = AudioSettings::default();
        ALLOCS.with(|count| count.set(Some(0)));
        engine.handle(Msg::UpdateSettings(settings));
        engine.render(&mut out[..128], 2);
        engine.handle(accomp_on(60, 16));
        engine.handle(accomp_off(60));
        engine.handle(accomp_on(62, 0));
        engine.handle(accomp_off(62));
        engine.render(&mut out, 2);
        engine.tick_deferred_offs(6000);
        let remaining = engine.deferred_offs.len();
        engine.handle(Msg::Pedal(true));
        let allocations = ALLOCS.with(|count| count.take());
        assert_eq!(allocations, Some(0));
        assert_eq!(remaining, 1);
        assert!(engine.deferred_offs.is_empty());
        assert!(out.iter().all(|s| s.is_finite()));
        assert!(out[2048..].iter().any(|s| s.abs() > 0.00001));
    }

    #[test]
    fn soundboard_settles_to_exact_silence_after_an_impulse() {
        for rate in [44_100, 48_000, 96_000] {
            let mut polish = SoundboardPolish::new(rate);
            let (l, r) = polish.process(1.0, -0.5);
            assert!(l > 0.0 && r < 0.0);
            for _ in 0..2 * rate {
                polish.process(0.0, 0.0);
            }
            assert_eq!((polish.dc_y_l, polish.dc_y_r), (0.0, 0.0));
            assert_eq!(polish.process(0.0, 0.0), (0.0, 0.0));
        }
    }

    #[test]
    fn soundboard_is_flat_in_audible_band_and_blocks_dc() {
        for rate in [44_100, 48_000, 96_000] {
            for freq in [100.0f32, 240.0, 300.0, 1_000.0, 2_500.0, 8_000.0] {
                let mut polish = SoundboardPolish::new(rate);
                let (mut energy_in, mut energy_out) = (0.0f64, [0.0f64; 2]);
                for i in 0..rate {
                    let phase = (f64::from(i) * f64::from(freq) / f64::from(rate)).fract() as f32;
                    let x = (TAU * phase).sin() * 0.5;
                    let (l, r) = polish.process(x, x);
                    // Skip the first half second so only the steady state is measured.
                    if i >= rate / 2 {
                        energy_in += f64::from(x * x);
                        energy_out[0] += f64::from(l * l);
                        energy_out[1] += f64::from(r * r);
                    }
                }
                for out in energy_out {
                    let gain_db = 10.0 * (out / energy_in).log10();
                    assert!(gain_db.abs() < 0.2, "{freq} Hz at {rate}: {gain_db:.2} dB");
                }
            }

            let mut polish = SoundboardPolish::new(rate);
            let mut last = (1.0, 1.0);
            for _ in 0..rate {
                last = polish.process(0.5, -0.5);
            }
            assert!(last.0.abs() < 1e-4 && last.1.abs() < 1e-4, "DC leaked: {last:?}");
        }
    }

    #[test]
    fn frontend_levels_match_engine_and_tail_slider_can_select_default() {
        let ui: serde_json::Value = serde_json::from_str(include_str!("../../ui/src/constants/audio.json")).unwrap();
        let defaults = AudioSettings::default();
        let native = serde_json::to_value(&defaults).unwrap();
        for key in ["master_volume", "accomp_volume", "reverb", "natural_tail_ms"] {
            let ui_value = ui["levels"][key].as_f64().unwrap();
            assert_eq!(ui_value as f32, native[key].as_f64().unwrap() as f32, "{key}");
        }
        let range = &ui["tailRange"];
        let min = range["min"].as_u64().unwrap();
        let max = range["max"].as_u64().unwrap();
        let step = range["step"].as_u64().unwrap();
        let tail = u64::from(defaults.natural_tail_ms);
        assert!((min..=max).contains(&tail) && step > 0);
        assert_eq!((tail - min) % step, 0);
    }

    #[test]
    fn metronome_accents_have_distinct_click_profiles() {
        assert_eq!(MetronomeAccent::from_ipc(true, None), MetronomeAccent::Strong);
        assert_eq!(MetronomeAccent::from_ipc(false, None), MetronomeAccent::Weak);
        assert_eq!(
            MetronomeAccent::from_ipc(false, Some("medium")),
            MetronomeAccent::Medium
        );
        assert_eq!(
            MetronomeAccent::from_ipc(false, Some(" STRONG ")),
            MetronomeAccent::Strong
        );
        assert_eq!(
            MetronomeAccent::from_ipc(true, Some("weak")),
            MetronomeAccent::Weak
        );
        assert_eq!(
            MetronomeAccent::from_ipc(true, Some("unknown")),
            MetronomeAccent::Strong
        );

        let mut strong = ClickVoice::new(48_000, MetronomeAccent::Strong);
        let mut medium = ClickVoice::new(48_000, MetronomeAccent::Medium);
        let mut weak = ClickVoice::new(48_000, MetronomeAccent::Weak);

        assert!(strong.amp > medium.amp && medium.amp > weak.amp);
        assert!(strong.inc1 > medium.inc1 && medium.inc1 > weak.inc1);
        assert!(strong.inc2 > medium.inc2 && medium.inc2 > weak.inc2);
        assert!(strong.remaining > medium.remaining && medium.remaining > weak.remaining);

        // Advance one sample so phases move past 0 before comparing initial energy.
        let _ = (strong.next_sample(), medium.next_sample(), weak.next_sample());
        let s1 = strong.next_sample();
        let m1 = medium.next_sample();
        let w1 = weak.next_sample();
        assert!(s1 > m1 && m1 > w1 && w1 > 0.0);
    }
}
