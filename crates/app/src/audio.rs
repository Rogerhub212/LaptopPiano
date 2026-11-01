//! Sound output: a cpal stream fed by either a SoundFont (RustySynth) or the built-in piano.
//!
//! The UI thread sends [`Msg`]s over a channel; the audio callback drains them at the start
//! of every buffer, so the delay from key press to sound is about one buffer (~5 ms at 256
//! frames / 48 kHz) plus the OS output latency.

use std::path::{Path, PathBuf};
use std::sync::mpsc::{channel, Receiver, Sender};
use std::sync::Arc;

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{BufferSize, FromSample, SampleFormat, SizedSample, StreamConfig, SupportedBufferSize};

use crate::piano::Piano;

/// Frames per audio buffer we ask for. Smaller = lower latency, more CPU wake-ups.
const TARGET_BUFFER: u32 = 256;

#[derive(Debug, Clone, Copy)]
pub enum Msg {
    On(u8),
    Off(u8),
    AllOff,
}

pub struct Audio {
    tx: Sender<Msg>,
    _stream: Option<cpal::Stream>,
    /// Human-readable description shown in the status bar.
    pub status: String,
}

impl Audio {
    pub fn start() -> Audio {
        // Ask for a small fixed buffer first; some devices refuse it, so fall back to the default.
        let result = build_stream(true).or_else(|_| build_stream(false));
        match result {
            Ok((stream, tx, status)) => Audio {
                tx,
                _stream: Some(stream),
                status,
            },
            Err(e) => Audio {
                tx: channel().0,
                _stream: None,
                status: format!("没有声音输出：{e}"),
            },
        }
    }

    pub fn send(&self, msg: Msg) {
        let _ = self.tx.send(msg);
    }
}

enum Engine {
    SoundFont {
        synth: Box<rustysynth::Synthesizer>,
        left: Vec<f32>,
        right: Vec<f32>,
    },
    Builtin(Piano),
}

impl Engine {
    fn handle(&mut self, msg: Msg) {
        match (self, msg) {
            (Engine::SoundFont { synth, .. }, Msg::On(p)) => synth.note_on(0, i32::from(p), 96),
            (Engine::SoundFont { synth, .. }, Msg::Off(p)) => synth.note_off(0, i32::from(p)),
            (Engine::SoundFont { synth, .. }, Msg::AllOff) => synth.note_off_all(false),
            (Engine::Builtin(piano), Msg::On(p)) => piano.note_on(p),
            (Engine::Builtin(piano), Msg::Off(p)) => piano.note_off(p),
            (Engine::Builtin(piano), Msg::AllOff) => piano.all_off(),
        }
    }

    /// Fill interleaved stereo-or-more output.
    fn render<T: SizedSample + FromSample<f32>>(&mut self, out: &mut [T], channels: usize) {
        let frames = out.len() / channels;
        match self {
            Engine::SoundFont { synth, left, right } => {
                left.resize(frames, 0.0);
                right.resize(frames, 0.0);
                synth.render(left, right);
                for (i, frame) in out.chunks_mut(channels).enumerate() {
                    for (c, s) in frame.iter_mut().enumerate() {
                        let v = if c % 2 == 0 { left[i] } else { right[i] };
                        *s = T::from_sample(v);
                    }
                }
            }
            Engine::Builtin(piano) => {
                for frame in out.chunks_mut(channels) {
                    let v = piano.next_sample();
                    for s in frame.iter_mut() {
                        *s = T::from_sample(v);
                    }
                }
            }
        }
    }
}

/// Where we look for a piano SoundFont, in order.
fn soundfont_candidates() -> Vec<PathBuf> {
    let mut v = Vec::new();
    if let Ok(p) = std::env::var("LAPTOPPIANO_SF2") {
        v.push(PathBuf::from(p));
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            v.push(dir.join("assets/piano.sf2"));
            v.push(dir.join("piano.sf2"));
            // macOS app bundle: Contents/MacOS/../Resources
            v.push(dir.join("../Resources/piano.sf2"));
        }
    }
    v.push(PathBuf::from("assets/piano.sf2"));
    v
}

fn load_soundfont(path: &Path) -> Option<Arc<rustysynth::SoundFont>> {
    let mut file = std::fs::File::open(path).ok()?;
    rustysynth::SoundFont::new(&mut file).ok().map(Arc::new)
}

fn make_engine(sample_rate: u32) -> (Engine, String) {
    for path in soundfont_candidates() {
        if let Some(sf) = load_soundfont(&path) {
            let settings = rustysynth::SynthesizerSettings::new(sample_rate as i32);
            if let Ok(synth) = rustysynth::Synthesizer::new(&sf, &settings) {
                let name = path
                    .file_name()
                    .map(|n| n.to_string_lossy().into_owned())
                    .unwrap_or_default();
                return (
                    Engine::SoundFont {
                        synth: Box::new(synth),
                        left: Vec::new(),
                        right: Vec::new(),
                    },
                    format!("音色：{name}"),
                );
            }
        }
    }
    (
        Engine::Builtin(Piano::new(sample_rate as f32)),
        "音色：内置合成钢琴".to_string(),
    )
}

fn build_stream(low_latency: bool) -> Result<(cpal::Stream, Sender<Msg>, String), String> {
    let host = cpal::default_host();
    let device = host.default_output_device().ok_or("找不到音频输出设备")?;
    let supported = device.default_output_config().map_err(|e| e.to_string())?;
    let buffer_size = match supported.buffer_size() {
        SupportedBufferSize::Range { min, max } if low_latency => BufferSize::Fixed(TARGET_BUFFER.clamp(*min, *max)),
        _ if low_latency => return Err("设备不报告缓冲范围".into()),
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

    let (tx, rx) = channel();
    let stream = match format {
        SampleFormat::F32 => run::<f32>(&device, config, engine, rx),
        SampleFormat::I16 => run::<i16>(&device, config, engine, rx),
        SampleFormat::U16 => run::<u16>(&device, config, engine, rx),
        SampleFormat::I32 => run::<i32>(&device, config, engine, rx),
        other => return Err(format!("不支持的音频格式 {other}")),
    }?;
    stream.play().map_err(|e| e.to_string())?;
    Ok((stream, tx, status))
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
