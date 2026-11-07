//! Turn a recording (mp3, wav, flac, ogg, m4a…) into MIDI notes, fully offline.
//!
//! Uses Spotify's Basic Pitch model (Apache-2.0, `model/nmp.onnx`, 230 KB) run with tract,
//! a pure-Rust ONNX runtime, and a Rust port of Basic Pitch's note decoding
//! (`basic_pitch/note_creation.py`, default settings). The result goes through the normal
//! [`laptoppiano_mapper`] pipeline like any other MIDI file.
//!
//! Basic Pitch works best on a single instrument or voice; on a full band mix it still finds the
//! melody most of the time, and "only melody" mode keeps the top line.

mod audio;
mod notes;

use std::path::Path;

use laptoppiano_mapper::{midi::write_midi, Note};
use tract_onnx::prelude::*;

pub use audio::{decode_file, resample};
pub use notes::{decode_notes, decode_notes_with, NoteEvent, Thresholds};

/// Basic Pitch works on 22.05 kHz mono audio.
pub const SAMPLE_RATE: u32 = 22_050;
const FFT_HOP: usize = 256;
/// Samples per model window (2 s minus one hop).
const WINDOW: usize = 2 * SAMPLE_RATE as usize - FFT_HOP;
/// Output frames per window.
const WINDOW_FRAMES: usize = 172;
/// Consecutive windows overlap by this many output frames; half is trimmed from each side.
const OVERLAP_FRAMES: usize = 30;
const OVERLAP: usize = OVERLAP_FRAMES * FFT_HOP;
const HOP: usize = WINDOW - OVERLAP;
/// Output frames per second (integer, as in Basic Pitch).
pub const FRAMES_PER_SECOND: usize = SAMPLE_RATE as usize / FFT_HOP;
const PITCHES: usize = 88;

static MODEL: &[u8] = include_bytes!("../model/nmp.onnx");

#[derive(Debug)]
pub enum Error {
    Decode(String),
    Model(String),
    NoNotes,
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::Decode(e) => write!(f, "读不了这个音频文件：{e}"),
            Error::Model(e) => write!(f, "扒谱模型出错：{e}"),
            Error::NoNotes => write!(f, "没有听出任何音符"),
        }
    }
}

impl std::error::Error for Error {}

/// Frame-by-frame model output: `note[t][p]` and `onset[t][p]` for 88 piano keys (A0 = 0).
pub struct Activations {
    pub note: Vec<[f32; PITCHES]>,
    pub onset: Vec<[f32; PITCHES]>,
}

type Model = Arc<TypedRunnableModel>;

fn load_model() -> Result<Model, Error> {
    let err = |e: TractError| Error::Model(e.to_string());
    tract_onnx::onnx()
        .model_for_read(&mut std::io::Cursor::new(MODEL))
        .map_err(err)?
        .with_input_fact(0, f32::fact([1, WINDOW, 1]).into())
        .map_err(err)?
        .into_optimized()
        .map_err(err)?
        .into_runnable()
        .map_err(err)
}

/// Run the model over 22.05 kHz mono audio. `progress` gets a value in 0..=1 after each window.
pub fn infer(audio: &[f32], mut progress: impl FnMut(f32)) -> Result<Activations, Error> {
    let model = load_model()?;
    let err = |e: TractError| Error::Model(e.to_string());

    // Pad the start by half an overlap, as Basic Pitch does, then cut into overlapping windows.
    let mut padded = vec![0.0f32; OVERLAP / 2];
    padded.extend_from_slice(audio);
    let n_windows = padded.len().div_ceil(HOP).max(1);
    let keep = OVERLAP_FRAMES / 2;
    let mut out = Activations {
        note: Vec::new(),
        onset: Vec::new(),
    };

    for w in 0..n_windows {
        let start = w * HOP;
        let mut window = vec![0.0f32; WINDOW];
        let end = (start + WINDOW).min(padded.len());
        if start < end {
            window[..end - start].copy_from_slice(&padded[start..end]);
        }
        let input =
            tract_ndarray::Array3::from_shape_vec((1, WINDOW, 1), window).map_err(|e| Error::Model(e.to_string()))?;
        let result = model.run(tvec!(input.into_tensor().into())).map_err(err)?;
        // Outputs, in the order the ONNX graph declares them: onset (:2), note (:1), contour (:0).
        let (onset, note) = output_pair(&model, &result)?;
        for t in keep..WINDOW_FRAMES - keep {
            out.note.push(row(&note, t));
            out.onset.push(row(&onset, t));
        }
        progress((w + 1) as f32 / n_windows as f32);
    }

    // Trim to the original length.
    let frames = audio.len() * FRAMES_PER_SECOND / SAMPLE_RATE as usize;
    out.note.truncate(frames);
    out.onset.truncate(frames);
    Ok(out)
}

/// Find the onset and note outputs by name, so output order doesn't matter.
fn output_pair(model: &Model, result: &TVec<TValue>) -> Result<(Vec<f32>, Vec<f32>), Error> {
    let outlets = model
        .model()
        .output_outlets()
        .map_err(|e| Error::Model(e.to_string()))?;
    let mut onset = None;
    let mut note = None;
    for (i, outlet) in outlets.iter().enumerate() {
        let name = model
            .model()
            .outlet_label(*outlet)
            .unwrap_or(&model.model().node(outlet.node).name);
        let data = result[i]
            .try_as_plain_ram()
            .and_then(|v| v.as_slice::<f32>().map(<[f32]>::to_vec))
            .map_err(|e| Error::Model(e.to_string()))?;
        if name.ends_with(":2") {
            onset = Some(data);
        } else if name.ends_with(":1") {
            note = Some(data);
        }
    }
    match (onset, note) {
        (Some(o), Some(n)) => Ok((o, n)),
        _ => Err(Error::Model("模型输出和预期不符".into())),
    }
}

fn row(data: &[f32], t: usize) -> [f32; PITCHES] {
    let mut r = [0.0; PITCHES];
    r.copy_from_slice(&data[t * PITCHES..(t + 1) * PITCHES]);
    r
}

/// Whole pipeline: audio file → notes → MIDI file bytes (one track, 10 ticks per frame).
pub fn transcribe_file(path: &Path, mut progress: impl FnMut(f32)) -> Result<Vec<u8>, Error> {
    let (samples, rate) = decode_file(path)?;
    progress(0.02);
    let audio = resample(&samples, rate, SAMPLE_RATE);
    progress(0.05);
    let act = infer(&audio, |p| progress(0.05 + 0.9 * p))?;
    let events = decode_notes(&act);
    progress(1.0);
    if events.is_empty() {
        return Err(Error::NoNotes);
    }
    Ok(events_to_midi(&events))
}

/// Ticks per output frame in the MIDI we write (480 ticks per beat).
const TICKS_PER_FRAME: u64 = 10;
/// Tempo that makes those ticks real time: 48 frames per beat.
const TEMPO: u32 = ((480 / TICKS_PER_FRAME) as f64 * FFT_HOP as f64 / SAMPLE_RATE as f64 * 1e6) as u32;

pub fn events_to_midi(events: &[NoteEvent]) -> Vec<u8> {
    let notes: Vec<Note> = events
        .iter()
        .map(|e| Note {
            start: e.start as u64 * TICKS_PER_FRAME,
            end: e.end as u64 * TICKS_PER_FRAME,
            pitch: e.pitch,
            track: 0,
            velocity: (e.amplitude * 127.0).round().clamp(1.0, 127.0) as u8,
        })
        .collect();
    write_midi(&notes, 480, Some(TEMPO))
}
