//! Concert Piano Audio Engine for LaptopPiano 2.0 Studio.
//!
//! Features:
//! - Low-latency `cpal` output stream with embedded SoundFont (`assets/piano.sf2`) via RustySynth,
//!   user-dropped `piano.sf2` / `LAPTOPPIANO_SF2` override, and additive `Piano` fallback.
//! - Real MIDI sustain pedal (CC 64) on channel 0.
//! - Natural Release Tail (自然尾音) for laptop keyboard ergonomics: deferred `note_off` on channel 0
//!   so short laptop key taps ring with a lush piano tail even without holding Spacebar.
//! - Dedicated accompaniment channel (channel 1) with independent `accomp_volume` scaling.
//! - Configurable Reverb (CC 91), subtle Chorus (CC 93), and master volume.
//! - Zero-latency woody metronome click synthesized directly inside the audio callback.

use std::f32::consts::TAU;
use std::path::PathBuf;
use std::sync::mpsc::{channel, Receiver, Sender};
use std::sync::Arc;

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{BufferSize, FromSample, SampleFormat, SizedSample, StreamConfig, SupportedBufferSize};
use serde::{Deserialize, Serialize};

use crate::piano::Piano;

/// Frames per audio buffer we request for low latency (~5.3 ms at 48 kHz).
const TARGET_BUFFER: u32 = 256;

/// Base master gain for RustySynth (balanced headroom for full-band polyphony + soft limiter).
const SOUNDFONT_BASE_VOLUME: f32 = 1.45;

/// Curated band + concert grand piano + drums SoundFont embedded directly in the binary.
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

/// Smooth soft-knee studio limiter: transparent below 0.72, warm saturation above (zero harsh clipping!).
#[inline]
fn soft_limit(x: f32) -> f32 {
    let ax = x.abs();
    if ax <= 0.72 {
        x
    } else {
        let excess = (ax - 0.72) / 0.28;
        let shaped = 0.72 + 0.26 * excess.tanh();
        shaped.copysign(x)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AudioSettings {
    /// Reverb send depth in `0.0..=1.0` (mapped to hall reverb + MIDI CC 91).
    pub reverb: f32,
    /// Natural release tail in milliseconds for player notes when sustain pedal is up.
    pub natural_tail_ms: u32,
    /// Master output volume multiplier (typically `0.0..=1.5`, default `1.0`).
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
            reverb: 0.48,
            natural_tail_ms: 1100,
            master_volume: 1.0,
            accomp_volume: 0.68,
            accomp_mode: "band".to_string(),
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
        accent: bool,
    },
    UpdateSettings(AudioSettings),
}

// `cpal::Stream` on Windows (WASAPI) is not `Send` in cpal's type system,
// so we keep the stream alive on a dedicated background thread and expose a `Send + Sync` handle.
pub struct AudioHandle {
    tx: Sender<Msg>,
    pub status: String,
}

impl AudioHandle {
    pub fn start() -> Self {
        let (status_tx, status_rx) = channel();
        let (msg_tx, msg_rx) = channel();

        // Keep the cpal::Stream alive on a dedicated background thread so AudioHandle is Send + Sync.
        std::thread::Builder::new()
            .name("laptoppiano-audio".into())
            .spawn(move || {
                let result = build_stream(true, msg_rx).or_else(|(rx, _)| build_stream(false, rx));
                match result {
                    Ok((_stream, status)) => {
                        let _ = status_tx.send(status);
                        // Keep `_stream` alive for the lifetime of the application.
                        loop {
                            std::thread::park();
                        }
                    }
                    Err((_, e)) => {
                        let _ = status_tx.send(format!("没有声音输出：{e}"));
                    }
                }
            })
            .expect("failed to spawn audio thread");

        let status = status_rx.recv().unwrap_or_else(|_| "音频初始化失败".to_string());

        AudioHandle { tx: msg_tx, status }
    }

    pub fn send(&self, msg: Msg) {
        let _ = self.tx.send(msg);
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
    fn new(sample_rate: u32, accent: bool) -> Self {
        let sr = sample_rate as f32;
        let (f1, f2, tau, amp, dur_ms) = if accent {
            (1420.0, 2860.0, 0.011, 0.36, 55.0)
        } else {
            (960.0, 1940.0, 0.009, 0.25, 45.0)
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
    SoundFont {
        synth: Box<rustysynth::Synthesizer>,
        left: Vec<f32>,
        right: Vec<f32>,
    },
    Builtin(Piano),
}

/// Lightweight, warm Schroeder/Freeverb-style stereo concert hall reverb.
/// Smoothly dissolves damper releases so no note ever cuts off abruptly.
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
        self.filter_store = out * self.damp2 + self.filter_store * self.damp1;
        self.buf[self.idx] = input + self.filter_store * self.feedback;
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
        self.buf[self.idx] = input + buf_out * 0.5;
        self.idx += 1;
        if self.idx >= self.buf.len() {
            self.idx = 0;
        }
        out
    }
}

struct HallReverb {
    combs_l: [CombFilter; 4],
    combs_r: [CombFilter; 4],
    allpass_l: [AllpassFilter; 2],
    allpass_r: [AllpassFilter; 2],
}

impl HallReverb {
    fn new(sample_rate: u32) -> Self {
        let scale = sample_rate as f32 / 44100.0;
        let s = |n: usize| ((n as f32) * scale).round() as usize;
        // Tuned concert-hall prime-ish delay lengths with stereo spread (+23 samples on R)
        let fb = 0.855;
        let damp = 0.36;
        HallReverb {
            combs_l: [
                CombFilter::new(s(1116), fb, damp),
                CombFilter::new(s(1277), fb, damp),
                CombFilter::new(s(1422), fb, damp),
                CombFilter::new(s(1617), fb, damp),
            ],
            combs_r: [
                CombFilter::new(s(1139), fb, damp),
                CombFilter::new(s(1300), fb, damp),
                CombFilter::new(s(1445), fb, damp),
                CombFilter::new(s(1640), fb, damp),
            ],
            allpass_l: [AllpassFilter::new(s(556)), AllpassFilter::new(s(441))],
            allpass_r: [AllpassFilter::new(s(579)), AllpassFilter::new(s(464))],
        }
    }

    #[inline]
    fn process_stereo(&mut self, in_l: f32, in_r: f32, wet: f32) -> (f32, f32) {
        if wet <= 0.001 {
            return (in_l, in_r);
        }
        let mono = (in_l + in_r) * 0.16;
        let mut out_l = 0.0;
        let mut out_r = 0.0;
        for c in &mut self.combs_l {
            out_l += c.process(mono);
        }
        for c in &mut self.combs_r {
            out_r += c.process(mono);
        }
        for ap in &mut self.allpass_l {
            out_l = ap.process(out_l);
        }
        for ap in &mut self.allpass_r {
            out_r = ap.process(out_r);
        }
        let mix = wet * 0.42;
        (in_l + out_l * mix, in_r + out_r * mix)
    }
}

struct Engine {
    backend: SynthBackend,
    sample_rate: u32,
    settings: AudioSettings,
    pedal_down: bool,
    /// Current GM program loaded on each MIDI channel 0..16.
    channel_programs: [i32; 16],
    /// Pending deferred `note_off` events for Natural Release Tail: `(channel, pitch, frames_left)`.
    deferred_offs: Vec<(i32, u8, u32)>,
    /// Active metronome click voices mixed directly into output.
    clicks: Vec<ClickVoice>,
    /// Smooth stereo concert-hall reverb tail.
    hall_reverb: HallReverb,
}

impl Engine {
    fn new(backend: SynthBackend, sample_rate: u32) -> Self {
        let settings = AudioSettings::default();
        let mut engine = Engine {
            backend,
            sample_rate,
            settings: settings.clone(),
            pedal_down: false,
            channel_programs: [-1; 16],
            deferred_offs: Vec::with_capacity(64),
            clicks: Vec::with_capacity(4),
            hall_reverb: HallReverb::new(sample_rate),
        };
        engine.apply_settings(settings);
        engine
    }

    fn apply_settings(&mut self, settings: AudioSettings) {
        let mode_changed = self.settings.accomp_mode != settings.accomp_mode;
        self.settings = settings.clone();
        let master = settings.master_volume.clamp(0.0, 2.0);
        let reverb_cc = (settings.reverb.clamp(0.0, 1.0) * 90.0).round() as i32;
        match &mut self.backend {
            SynthBackend::SoundFont { synth, .. } => {
                synth.set_master_volume(SOUNDFONT_BASE_VOLUME * master);
                for ch in 0..16i32 {
                    if ch == 9 {
                        synth.process_midi_message(9, 0xB0, 91, reverb_cc / 3);
                    } else {
                        synth.process_midi_message(ch, 0xB0, 91, reverb_cc);
                        synth.process_midi_message(ch, 0xB0, 93, 14);
                    }
                }
                if mode_changed {
                    self.channel_programs = [-1; 16];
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

    fn raw_note_off(&mut self, channel: i32, pitch: u8) {
        match &mut self.backend {
            SynthBackend::SoundFont { synth, .. } => synth.note_off(channel, i32::from(pitch)),
            SynthBackend::Builtin(piano) => piano.note_off(pitch),
        }
    }

    fn handle(&mut self, msg: Msg) {
        match msg {
            Msg::NoteOn {
                pitch,
                velocity,
                is_accomp,
                channel,
                program,
                is_drum,
            } => {
                let base_vel = velocity.clamp(1, 127);
                let is_band = self.settings.accomp_mode != "piano";
                if is_accomp {
                    if (is_drum || channel == 9) && !is_band {
                        return;
                    }
                    let ch = Self::resolve_accomp_channel(channel, is_drum);
                    self.deferred_offs.retain(|(c, p, _)| !(*c == ch && *p == pitch));
                    let vol_scale = if ch == 9 {
                        (self.settings.accomp_volume * 0.85).clamp(0.0, 1.2)
                    } else {
                        self.settings.accomp_volume.clamp(0.0, 1.5)
                    };
                    let scaled = ((f32::from(base_vel) * vol_scale).round() as i32).clamp(1, 127);
                    match &mut self.backend {
                        SynthBackend::SoundFont { synth, .. } => {
                            if ch != 9 {
                                let target_prog = if is_band { nearest_band_program(program) } else { 0 };
                                if self.channel_programs[ch as usize] != target_prog {
                                    synth.process_midi_message(ch, 0xC0, target_prog, 0);
                                    self.channel_programs[ch as usize] = target_prog;
                                }
                            }
                            synth.note_on(ch, i32::from(pitch), scaled);
                        }
                        SynthBackend::Builtin(piano) => {
                            if ch != 9 {
                                piano.note_on(pitch, scaled as u8);
                            }
                        }
                    }
                } else {
                    self.deferred_offs.retain(|(ch, p, _)| !(*ch == 0 && *p == pitch));
                    match &mut self.backend {
                        SynthBackend::SoundFont { synth, .. } => {
                            if self.channel_programs[0] != 0 {
                                synth.process_midi_message(0, 0xC0, 0, 0);
                                self.channel_programs[0] = 0;
                            }
                            synth.note_on(0, i32::from(pitch), i32::from(base_vel));
                        }
                        SynthBackend::Builtin(piano) => {
                            piano.note_on(pitch, base_vel);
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
                        self.raw_note_off(9, pitch);
                        return;
                    }
                    let prog = self.channel_programs[ch as usize];
                    let is_sustained_inst = matches!(prog, 16 | 40 | 42 | 48 | 49 | 52 | 56 | 65 | 73 | 88 | 89);
                    let tail_ms = if is_sustained_inst {
                        180
                    } else {
                        self.settings.natural_tail_ms.min(650)
                    };
                    if !self.pedal_down && tail_ms > 0 {
                        let delay_frames = ((u64::from(tail_ms) * u64::from(self.sample_rate)) / 1000).max(1) as u32;
                        self.deferred_offs.retain(|(c, p, _)| !(*c == ch && *p == pitch));
                        self.deferred_offs.push((ch, pitch, delay_frames));
                    } else {
                        self.deferred_offs.retain(|(c, p, _)| !(*c == ch && *p == pitch));
                        self.raw_note_off(ch, pitch);
                    }
                } else {
                    let tail_ms = self.settings.natural_tail_ms;
                    if !self.pedal_down && tail_ms > 0 {
                        let delay_frames = ((u64::from(tail_ms) * u64::from(self.sample_rate)) / 1000).max(1) as u32;
                        self.deferred_offs.retain(|(c, p, _)| !(*c == 0 && *p == pitch));
                        self.deferred_offs.push((0, pitch, delay_frames));
                    } else {
                        self.deferred_offs.retain(|(c, p, _)| !(*c == 0 && *p == pitch));
                        self.raw_note_off(0, pitch);
                    }
                }
            }
            Msg::Pedal(down) => {
                self.pedal_down = down;
                match &mut self.backend {
                    SynthBackend::SoundFont { synth, .. } => {
                        let val = if down { 127 } else { 0 };
                        for ch in 0..16i32 {
                            if ch == 9 {
                                continue;
                            }
                            let prog = self.channel_programs[ch as usize];
                            if ch == 0 || matches!(prog, -1 | 0 | 4 | 24 | 25 | 27 | 46) {
                                synth.process_midi_message(ch, 0xB0, 64, val);
                            }
                        }
                    }
                    SynthBackend::Builtin(piano) => {
                        piano.set_pedal(down);
                    }
                }
                if down && !self.deferred_offs.is_empty() {
                    let pending: Vec<(i32, u8)> = self.deferred_offs.drain(..).map(|(c, p, _)| (c, p)).collect();
                    for (c, p) in pending {
                        self.raw_note_off(c, p);
                    }
                }
            }
            Msg::AllOff => {
                self.deferred_offs.clear();
                self.pedal_down = false;
                match &mut self.backend {
                    SynthBackend::SoundFont { synth, .. } => {
                        for ch in 0..16i32 {
                            if ch != 9 {
                                synth.process_midi_message(ch, 0xB0, 64, 0);
                            }
                        }
                        synth.note_off_all(false);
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
        if self.deferred_offs.is_empty() {
            return;
        }
        let mut due = Vec::new();
        self.deferred_offs.retain_mut(|(ch, pitch, rem)| {
            if *rem <= frames {
                due.push((*ch, *pitch));
                false
            } else {
                *rem -= frames;
                true
            }
        });
        for (ch, pitch) in due {
            self.raw_note_off(ch, pitch);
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
        self.tick_deferred_offs(frames as u32);

        let wet = self.settings.reverb.clamp(0.0, 1.0);
        match &mut self.backend {
            SynthBackend::SoundFont { synth, left, right } => {
                left.resize(frames, 0.0);
                right.resize(frames, 0.0);
                synth.render(left, right);
                let click_gain = self.settings.master_volume.clamp(0.0, 2.0);
                let has_clicks = !self.clicks.is_empty();
                for (i, frame) in out.chunks_mut(channels).enumerate() {
                    let (rl, rr) = self.hall_reverb.process_stereo(left[i], right[i], wet);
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

fn soundfont_backend(sf: &Arc<rustysynth::SoundFont>, sample_rate: u32) -> Option<SynthBackend> {
    let settings = rustysynth::SynthesizerSettings::new(sample_rate as i32);
    let synth = rustysynth::Synthesizer::new(sf, &settings).ok()?;
    Some(SynthBackend::SoundFont {
        synth: Box::new(synth),
        left: Vec::new(),
        right: Vec::new(),
    })
}

fn make_engine(sample_rate: u32) -> (Engine, String) {
    for path in user_soundfont_candidates() {
        let Ok(mut file) = std::fs::File::open(&path) else {
            continue;
        };
        if let Ok(sf) = rustysynth::SoundFont::new(&mut file) {
            if let Some(backend) = soundfont_backend(&Arc::new(sf), sample_rate) {
                let name = path
                    .file_name()
                    .map(|n| n.to_string_lossy().into_owned())
                    .unwrap_or_default();
                return (Engine::new(backend, sample_rate), format!("音色：{name}"));
            }
        }
    }
    if let Ok(sf) = rustysynth::SoundFont::new(&mut std::io::Cursor::new(EMBEDDED_BAND)) {
        if let Some(backend) = soundfont_backend(&Arc::new(sf), sample_rate) {
            return (
                Engine::new(backend, sample_rate),
                "音色：音乐厅大钢琴 + 原曲乐队音源".to_string(),
            );
        }
    }
    (
        Engine::new(SynthBackend::Builtin(Piano::new(sample_rate as f32)), sample_rate),
        "音色：内置合成钢琴".to_string(),
    )
}

fn build_stream(low_latency: bool, rx: Receiver<Msg>) -> Result<(cpal::Stream, String), (Receiver<Msg>, String)> {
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

    let (engine, sound) = make_engine(config.sample_rate);
    let latency = match buffer_size {
        BufferSize::Fixed(n) => format!("缓冲 {:.1} ms", n as f32 * 1000.0 / config.sample_rate as f32),
        BufferSize::Default => "缓冲 系统默认".to_string(),
    };
    let status = format!("{sound} · {} Hz · {latency}", config.sample_rate);

    let stream = match format {
        SampleFormat::F32 => run::<f32>(&device, config, engine, rx),
        SampleFormat::I16 => run::<i16>(&device, config, engine, rx),
        SampleFormat::U16 => run::<u16>(&device, config, engine, rx),
        SampleFormat::I32 => run::<i32>(&device, config, engine, rx),
        other => return Err((rx, format!("不支持的音频格式 {other}"))),
    };
    let stream = match stream {
        Ok(s) => s,
        Err(e) => return Err((channel().1, e)),
    };
    if let Err(e) = stream.play() {
        return Err((channel().1, e.to_string()));
    }
    Ok((stream, status))
}

fn run<T: SizedSample + FromSample<f32> + 'static>(
    device: &cpal::Device,
    config: StreamConfig,
    mut engine: Engine,
    rx: Receiver<Msg>,
) -> Result<cpal::Stream, String> {
    let channels = config.channels as usize;
    device
        .build_output_stream(
            config,
            move |out: &mut [T], _| {
                while let Ok(msg) = rx.try_recv() {
                    engine.handle(msg);
                }
                engine.render(out, channels);
            },
            |err| eprintln!("audio stream error: {err}"),
            None,
        )
        .map_err(|e| e.to_string())
}
