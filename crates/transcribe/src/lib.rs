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

use laptoppiano_mapper::{midi::write_midi_with_tempo, Note};
use tract_onnx::prelude::*;

pub use audio::{decode_file, high_pass_filter, normalize_loudness, preprocess_audio, resample};
pub use notes::{
    amplitude_to_velocity, analyze_events, decode_notes, decode_notes_with_options, estimate_bpm,
    filter_low_amplitude, filter_percussive_bass_blips, filter_short_fragments,
    merge_sustain_retriggers, soft_quantize_tick, suppress_harmonics, DecodeOptions, NoteEvent,
    TranscribePreset, TranscriptionMetrics,
};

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

/// Whole pipeline using the default (`SoloPiano`) preset: audio file → notes → MIDI file bytes.
pub fn transcribe_file(path: &Path, progress: impl FnMut(f32)) -> Result<Vec<u8>, Error> {
    transcribe_file_with_preset(path, TranscribePreset::SoloPiano, progress)
}

/// Whole pipeline with an explicit [`TranscribePreset`]: audio file → notes → MIDI file bytes.
pub fn transcribe_file_with_preset(
    path: &Path,
    preset: TranscribePreset,
    mut progress: impl FnMut(f32),
) -> Result<Vec<u8>, Error> {
    let (samples, rate) = decode_file(path)?;
    progress(0.02);
    let audio = resample(&samples, rate, SAMPLE_RATE);
    let audio = preprocess_audio(&audio, SAMPLE_RATE);
    progress(0.05);
    let act = infer(&audio, |p| progress(0.05 + 0.9 * p))?;
    let opts = DecodeOptions::from_preset(preset);
    let events = decode_notes_with_options(&act, &opts);
    progress(1.0);
    if events.is_empty() {
        return Err(Error::NoNotes);
    }
    Ok(events_to_midi(&events))
}

const TICKS_PER_BEAT: u16 = 480;

/// Convert detected note events into a single-track Standard MIDI File using the estimated BPM,
/// soft rhythm-grid quantization, and realistic per-note velocities.
pub fn events_to_midi(events: &[NoteEvent]) -> Vec<u8> {
    let bpm = estimate_bpm(events);
    let ticks_per_frame = (f64::from(TICKS_PER_BEAT) * f64::from(bpm)) / (60.0 * FRAMES_PER_SECOND as f64);

    let notes: Vec<Note> = events
        .iter()
        .map(|e| {
            let raw_start = e.start as f64 * ticks_per_frame;
            let start = soft_quantize_tick(raw_start, TICKS_PER_BEAT);
            let raw_dur = (e.end.saturating_sub(e.start) as f64 * ticks_per_frame).round() as u64;
            let end = start.saturating_add(raw_dur.max(1)).max(start + 1);
            Note {
                start,
                end,
                pitch: e.pitch,
                track: 0,
                velocity: amplitude_to_velocity(e.amplitude),
                channel: 0,
                program: 0,
            }
        })
        .collect();
    write_midi_with_tempo(&notes, TICKS_PER_BEAT, bpm)
}

#[cfg(test)]
mod tests {
    use super::*;
    use laptoppiano_mapper::parse_midi;

    #[test]
    fn events_to_midi_preserves_tempo_timing_and_velocity() {
        // 90 BPM quarter-note train (frames_per_beat = 86 * 60 / 90 = 57.333)
        let fpb = FRAMES_PER_SECOND as f32 * 60.0 / 90.0;
        let events: Vec<NoteEvent> = (0..12)
            .map(|i| {
                let start = (i as f32 * fpb).round() as usize;
                NoteEvent {
                    start,
                    end: start + 25,
                    pitch: 60 + (i % 4) as u8,
                    amplitude: if i % 2 == 0 { 0.90 } else { 0.40 },
                }
            })
            .collect();

        let bytes = events_to_midi(&events);
        let score = parse_midi(&bytes).expect("valid midi");
        assert!((score.initial_bpm() - 90.0).abs() <= 2.0, "bpm={}", score.initial_bpm());
        assert_eq!(score.notes.len(), events.len());
        // Stronger even notes have higher velocity than softer odd notes, all within 45..=115.
        for n in &score.notes {
            assert!((45..=115).contains(&n.velocity), "vel={}", n.velocity);
        }
        assert!(score.notes[0].velocity > score.notes[1].velocity);
        // Real-time position of beat 4 (index 4) should be ~4 * (60/90) s = 2667 ms.
        let t4_ms = score.tick_to_ms(score.notes[4].start);
        assert!((t4_ms - 2666.7).abs() < 40.0, "t4_ms={t4_ms}");
    }

    #[test]
    fn events_to_midi_soft_quantizes_jittered_onsets_and_keeps_positive_durations() {
        // 120 BPM quarter-note train with +/-2 frame (~23 ms) jitter
        let fpb = FRAMES_PER_SECOND as f32 * 60.0 / 120.0; // 43.0 frames/beat
        let jitter: [isize; 12] = [0, 2, -2, 2, -2, 2, -1, 2, -2, 1, -2, 2];
        let events: Vec<NoteEvent> = (0..12)
            .map(|i| {
                let base = (i as f32 * fpb).round() as isize;
                let start = (base + jitter[i]).max(0) as usize;
                NoteEvent {
                    start,
                    end: start + 15,
                    pitch: 60 + (i % 4) as u8,
                    amplitude: 0.85,
                }
            })
            .collect();

        let raw_metrics = analyze_events(&events, 120.0);
        let bytes = events_to_midi(&events);
        let score = parse_midi(&bytes).expect("valid midi");

        // All notes strictly satisfy end > start.
        for n in &score.notes {
            assert!(n.end > n.start, "zero-length note: {:?}", n);
        }

        // Measure post-quantization mean distance to nearest 16th-note grid (in ms).
        let sixteenth_ms = 60_000.0 / (f64::from(score.initial_bpm()) * 4.0);
        let after_offset_ms = score
            .notes
            .iter()
            .map(|n| {
                let t_ms = score.tick_to_ms(n.start);
                let nearest = (t_ms / sixteenth_ms).round() * sixteenth_ms;
                (t_ms - nearest).abs()
            })
            .sum::<f64>()
            / score.notes.len() as f64;

        assert!(
            after_offset_ms < f64::from(raw_metrics.mean_grid_offset_ms) * 0.5,
            "expected quantization to reduce grid offset: before={:.2}ms, after={:.2}ms",
            raw_metrics.mean_grid_offset_ms,
            after_offset_ms
        );
    }
}
