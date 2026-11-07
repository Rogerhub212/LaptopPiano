//! Port of Basic Pitch's `output_to_notes_polyphonic` (note_creation.py) with its defaults:
//! onset threshold 0.5, frame threshold 0.3, minimum note length 11 frames (~128 ms),
//! inferred onsets on, the "melodia trick" on, energy tolerance 11 frames.

// Index loops are kept to mirror the Python original line by line.
#![allow(clippy::needless_range_loop)]

use crate::{Activations, PITCHES};

/// Decoding thresholds. `Default` is Basic Pitch's own defaults.
#[derive(Debug, Clone, Copy)]
pub struct Thresholds {
    pub onset: f32,
    pub frame: f32,
    /// Shorter notes (in frames) are dropped.
    pub min_len: usize,
}

impl Default for Thresholds {
    fn default() -> Thresholds {
        Thresholds {
            onset: 0.5,
            frame: 0.3,
            min_len: 11,
        }
    }
}

const ENERGY_TOL: usize = 11;
/// Model bin 0 is MIDI 21 (A0).
const MIDI_OFFSET: u8 = 21;

/// A detected note, in model frames (~11.6 ms each).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct NoteEvent {
    pub start: usize,
    pub end: usize,
    pub pitch: u8,
    pub amplitude: f32,
}

/// Add onsets where the frame activation jumps (Basic Pitch's `get_infered_onsets`, n_diff = 2).
fn inferred_onsets(act: &Activations) -> Vec<[f32; PITCHES]> {
    let n = act.note.len();
    let frames = &act.note;
    let mut diff = vec![[0.0f32; PITCHES]; n];
    let mut max_diff = 0.0f32;
    for t in 0..n {
        for p in 0..PITCHES {
            let prev = |k: usize| if t >= k { frames[t - k][p] } else { 0.0 };
            let d = (frames[t][p] - prev(1)).min(frames[t][p] - prev(2)).max(0.0);
            let d = if t < 2 { 0.0 } else { d };
            diff[t][p] = d;
            max_diff = max_diff.max(d);
        }
    }
    let max_onset = act.onset.iter().flatten().fold(0.0f32, |m, v| m.max(*v));
    let scale = if max_diff > 0.0 { max_onset / max_diff } else { 0.0 };
    act.onset
        .iter()
        .zip(&diff)
        .map(|(o, d)| std::array::from_fn(|p| o[p].max(d[p] * scale)))
        .collect()
}

fn clear_neighbours(energy: &mut [[f32; PITCHES]], t: usize, p: usize) {
    energy[t][p] = 0.0;
    if p + 1 < PITCHES {
        energy[t][p + 1] = 0.0;
    }
    if p > 0 {
        energy[t][p - 1] = 0.0;
    }
}

fn mean(frames: &[[f32; PITCHES]], start: usize, end: usize, p: usize) -> f32 {
    if end <= start {
        return 0.0;
    }
    frames[start..end].iter().map(|f| f[p]).sum::<f32>() / (end - start) as f32
}

/// Decode model activations into notes with the thresholds we ship, sorted by start time.
pub fn decode_notes(act: &Activations) -> Vec<NoteEvent> {
    decode_notes_with(act, Thresholds::default())
}

/// Decode model activations into notes, sorted by start time.
pub fn decode_notes_with(act: &Activations, th: Thresholds) -> Vec<NoteEvent> {
    #[allow(non_snake_case)]
    let (ONSET_THRESH, FRAME_THRESH, MIN_NOTE_LEN) = (th.onset, th.frame, th.min_len);
    let n = act.note.len();
    if n < 3 {
        return Vec::new();
    }
    let onsets = inferred_onsets(act);

    // Strict local maxima over time (scipy.signal.argrelmax, axis 0) above the onset threshold,
    // visited latest first and, within a frame, highest pitch first.
    let mut peaks = Vec::new();
    for t in 1..n - 1 {
        for p in 0..PITCHES {
            let v = onsets[t][p];
            if v > onsets[t - 1][p] && v > onsets[t + 1][p] && v >= ONSET_THRESH {
                peaks.push((t, p));
            }
        }
    }
    peaks.reverse();

    let mut energy = act.note.clone();
    let mut events = Vec::new();
    for (start, p) in peaks {
        if start >= n - 1 {
            continue;
        }
        let mut i = start + 1;
        let mut k = 0;
        while i < n - 1 && k < ENERGY_TOL {
            if energy[i][p] < FRAME_THRESH {
                k += 1;
            } else {
                k = 0;
            }
            i += 1;
        }
        i -= k;
        if i - start <= MIN_NOTE_LEN {
            continue;
        }
        for t in start..i {
            clear_neighbours(&mut energy, t, p);
        }
        events.push(NoteEvent {
            start,
            end: i,
            pitch: p as u8 + MIDI_OFFSET,
            amplitude: mean(&act.note, start, i, p),
        });
    }

    // Melodia trick: grow notes out of the strongest remaining energy, without an onset.
    loop {
        let mut best = (0usize, 0usize, 0.0f32);
        for (t, f) in energy.iter().enumerate() {
            for (p, &v) in f.iter().enumerate() {
                if v > best.2 {
                    best = (t, p, v);
                }
            }
        }
        let (mid, p, v) = best;
        if v <= FRAME_THRESH {
            break;
        }
        energy[mid][p] = 0.0;

        let mut i = mid + 1;
        let mut k = 0;
        while i < n - 1 && k < ENERGY_TOL {
            if energy[i][p] < FRAME_THRESH {
                k += 1;
            } else {
                k = 0;
            }
            clear_neighbours(&mut energy, i, p);
            i += 1;
        }
        let end = i - 1 - k;

        let mut i = mid as isize - 1;
        let mut k = 0;
        while i > 0 && k < ENERGY_TOL {
            if energy[i as usize][p] < FRAME_THRESH {
                k += 1;
            } else {
                k = 0;
            }
            clear_neighbours(&mut energy, i as usize, p);
            i -= 1;
        }
        let start = (i + 1 + k as isize).max(0) as usize;

        if end <= start || end - start <= MIN_NOTE_LEN {
            continue;
        }
        events.push(NoteEvent {
            start,
            end,
            pitch: p as u8 + MIDI_OFFSET,
            amplitude: mean(&act.note, start, end, p),
        });
    }

    events.sort_by_key(|e| (e.start, e.pitch));
    events
}
