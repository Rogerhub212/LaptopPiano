//! Port of Basic Pitch's `output_to_notes_polyphonic` (note_creation.py) with preset-tuned
//! decoding, low-confidence ghost-note filtering, harmonic/octave overtone suppression,
//! velocity mapping, and automatic BPM estimation.

// Index loops are kept to mirror the Python original line by line.
#![allow(clippy::needless_range_loop)]

use crate::{Activations, FRAMES_PER_SECOND, PITCHES};

const ENERGY_TOL: usize = 11;
/// Model bin 0 is MIDI 21 (A0).
const MIDI_OFFSET: u8 = 21;

/// Transcription preset tailored to different audio sources.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum TranscribePreset {
    /// Solo piano or clean single-instrument recordings.
    #[default]
    SoloPiano,
    /// Singing / monophonic lead vocals.
    Vocals,
    /// Full band / multi-instrument mix with drums and reverb.
    FullMix,
}

impl TranscribePreset {
    pub fn as_str(self) -> &'static str {
        match self {
            TranscribePreset::SoloPiano => "solo_piano",
            TranscribePreset::Vocals => "vocals",
            TranscribePreset::FullMix => "full_mix",
        }
    }

    pub fn from_name(name: &str) -> Self {
        match name.trim().to_ascii_lowercase().as_str() {
            "vocals" | "vocal" | "voice" => TranscribePreset::Vocals,
            "full_mix" | "fullmix" | "mix" | "band" => TranscribePreset::FullMix,
            _ => TranscribePreset::SoloPiano,
        }
    }
}

/// Tunable note-decoding parameters driven by [`TranscribePreset`].
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct DecodeOptions {
    pub onset_thresh: f32,
    pub frame_thresh: f32,
    pub min_note_len: usize,
    pub min_amplitude: f32,
    /// If `> 0.0`, suppress notes at +12 (octave) or +19 (12th) semitones starting within ±2 frames
    /// of a stronger fundamental when `overtone.amplitude < harmonic_suppress * fundamental.amplitude`.
    pub harmonic_suppress: f32,
    pub use_melodia_trick: bool,
}

impl DecodeOptions {
    pub fn from_preset(preset: TranscribePreset) -> Self {
        match preset {
            TranscribePreset::SoloPiano => Self {
                onset_thresh: 0.50,
                frame_thresh: 0.30,
                min_note_len: 11,
                min_amplitude: 0.28,
                harmonic_suppress: 0.72,
                use_melodia_trick: true,
            },
            TranscribePreset::Vocals => Self {
                onset_thresh: 0.52,
                frame_thresh: 0.35,
                min_note_len: 13,
                min_amplitude: 0.38,
                harmonic_suppress: 0.85,
                use_melodia_trick: true,
            },
            TranscribePreset::FullMix => Self {
                onset_thresh: 0.62,
                frame_thresh: 0.38,
                min_note_len: 12,
                min_amplitude: 0.42,
                harmonic_suppress: 0.82,
                use_melodia_trick: false,
            },
        }
    }
}

impl Default for DecodeOptions {
    fn default() -> Self {
        Self::from_preset(TranscribePreset::SoloPiano)
    }
}

/// A detected note, in model frames (~11.6 ms each).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct NoteEvent {
    pub start: usize,
    pub end: usize,
    pub pitch: u8,
    pub amplitude: f32,
}

/// Map a Basic Pitch mean note activation (`0.0..=1.0`) into a realistic MIDI velocity (`45..=115`).
pub fn amplitude_to_velocity(amplitude: f32) -> u8 {
    let norm = ((amplitude - 0.25) / 0.70).clamp(0.0, 1.0);
    (45.0 + norm * 70.0).round().clamp(45.0, 115.0) as u8
}

/// Filter out low-confidence ghost notes below `min_amplitude`.
pub fn filter_low_amplitude(events: &[NoteEvent], min_amplitude: f32) -> Vec<NoteEvent> {
    events
        .iter()
        .copied()
        .filter(|e| e.amplitude >= min_amplitude)
        .collect()
}

/// Suppress harmonic overtone ghost notes at +12 (octave) or +19 (12th) semitones above a
/// stronger fundamental starting within ±2 frames.
pub fn suppress_harmonics(events: &[NoteEvent], ratio: f32) -> Vec<NoteEvent> {
    if ratio <= 0.0 || events.len() < 2 {
        return events.to_vec();
    }

    // Evaluate strongest notes first so a suppressed overtone never suppresses another note.
    let mut order: Vec<usize> = (0..events.len()).collect();
    order.sort_by(|&a, &b| {
        events[b]
            .amplitude
            .total_cmp(&events[a].amplitude)
            .then_with(|| events[a].pitch.cmp(&events[b].pitch))
            .then_with(|| events[a].start.cmp(&events[b].start))
    });

    let mut kept: Vec<NoteEvent> = Vec::with_capacity(events.len());
    for idx in order {
        let cand = events[idx];
        let is_harmonic_ghost = kept.iter().any(|fund| {
            if fund.start.abs_diff(cand.start) > 2 {
                return false;
            }
            let cand_p = u16::from(cand.pitch);
            let fund_p = u16::from(fund.pitch);
            let is_overtone = cand_p == fund_p + 12 || cand_p == fund_p + 19;
            is_overtone && cand.amplitude < ratio * fund.amplitude
        });
        if !is_harmonic_ghost {
            kept.push(cand);
        }
    }

    kept.sort_by_key(|e| (e.start, e.pitch));
    kept
}

/// Estimate tempo in BPM from detected note onsets using an amplitude-weighted IOI histogram
/// over `60..=160 BPM` (folding half/double tempos into `68..=144 BPM`).
/// Falls back to `100.0` if too few note onsets are available.
pub fn estimate_bpm(events: &[NoteEvent]) -> f32 {
    const FALLBACK_BPM: f32 = 100.0;
    const HIST_MIN: usize = 60;
    const HIST_MAX: usize = 160;
    const HIST_LEN: usize = HIST_MAX - HIST_MIN + 1;
    const NATURAL_MIN: f32 = 68.0;
    const NATURAL_MAX: f32 = 144.0;
    const CHORD_WINDOW_FRAMES: usize = 3;

    if events.len() < 4 {
        return FALLBACK_BPM;
    }

    let mut sorted: Vec<NoteEvent> = events.to_vec();
    sorted.sort_by_key(|e| e.start);

    // Collapse simultaneous chord notes into single onset clusters (start_frame, max_amplitude).
    let mut clusters: Vec<(usize, f32)> = Vec::new();
    for e in sorted {
        if let Some(last) = clusters.last_mut() {
            if e.start.saturating_sub(last.0) <= CHORD_WINDOW_FRAMES {
                last.1 = last.1.max(e.amplitude);
                continue;
            }
        }
        clusters.push((e.start, e.amplitude.max(0.05)));
    }

    if clusters.len() < 4 {
        return FALLBACK_BPM;
    }

    // Keep strong onsets (above half the median cluster amplitude) when there are plenty of events.
    let mut amps: Vec<f32> = clusters.iter().map(|c| c.1).collect();
    amps.sort_by(f32::total_cmp);
    let median_amp = amps[amps.len() / 2];
    let strong: Vec<(usize, f32)> = clusters
        .iter()
        .copied()
        .filter(|&(_, a)| a >= median_amp * 0.5)
        .collect();
    let onsets = if strong.len() >= 4 { &strong } else { &clusters };

    let mut hist = [0.0f32; HIST_LEN];
    let fps = FRAMES_PER_SECOND as f32;
    let lag_weights = [1.0f32, 0.5, 0.25];
    let kernel: [(isize, f32); 5] = [(-2, 0.25), (-1, 0.6), (0, 1.0), (1, 0.6), (2, 0.25)];

    let mut total_weight = 0.0f32;
    for i in 0..onsets.len() {
        for (lag_idx, &lag_w) in lag_weights.iter().enumerate() {
            let j = i + 1 + lag_idx;
            if j >= onsets.len() {
                break;
            }
            let df = onsets[j].0.saturating_sub(onsets[i].0);
            if df == 0 {
                continue;
            }
            let dt = df as f32 / fps;
            if !(0.15..=2.5).contains(&dt) {
                continue;
            }
            let mut bpm = 60.0 / dt;
            while bpm < NATURAL_MIN {
                bpm *= 2.0;
            }
            while bpm > NATURAL_MAX {
                bpm *= 0.5;
            }
            let bin = bpm.round() as isize;
            let w = lag_w * (onsets[i].1 * onsets[j].1).sqrt();
            for (offset, kw) in kernel {
                let b = bin + offset;
                if b >= HIST_MIN as isize && b <= HIST_MAX as isize {
                    let contribution = w * kw;
                    hist[(b - HIST_MIN as isize) as usize] += contribution;
                    total_weight += contribution;
                }
            }
        }
    }

    if total_weight <= 0.0 {
        return FALLBACK_BPM;
    }

    let (peak_idx, _) = hist
        .iter()
        .enumerate()
        .max_by(|(_, a), (_, b)| a.total_cmp(b))
        .unwrap();

    // Refine peak with local weighted average within ±2 BPM.
    let lo = peak_idx.saturating_sub(2);
    let hi = (peak_idx + 2).min(HIST_LEN - 1);
    let mut num = 0.0f32;
    let mut den = 0.0f32;
    for idx in lo..=hi {
        num += (HIST_MIN + idx) as f32 * hist[idx];
        den += hist[idx];
    }
    if den > 0.0 {
        (num / den).clamp(HIST_MIN as f32, HIST_MAX as f32)
    } else {
        (HIST_MIN + peak_idx) as f32
    }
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

/// Decode model activations into notes using the default (`SoloPiano`) preset, sorted by start time.
pub fn decode_notes(act: &Activations) -> Vec<NoteEvent> {
    decode_notes_with_options(act, &DecodeOptions::default())
}

/// Decode model activations into notes with explicit [`DecodeOptions`], sorted by start time.
pub fn decode_notes_with_options(act: &Activations, opts: &DecodeOptions) -> Vec<NoteEvent> {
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
            if v > onsets[t - 1][p] && v > onsets[t + 1][p] && v >= opts.onset_thresh {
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
            if energy[i][p] < opts.frame_thresh {
                k += 1;
            } else {
                k = 0;
            }
            i += 1;
        }
        i -= k;
        if i - start <= opts.min_note_len {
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
    if opts.use_melodia_trick {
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
            if v <= opts.frame_thresh {
                break;
            }
            energy[mid][p] = 0.0;

            let mut i = mid + 1;
            let mut k = 0;
            while i < n - 1 && k < ENERGY_TOL {
                if energy[i][p] < opts.frame_thresh {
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
                if energy[i as usize][p] < opts.frame_thresh {
                    k += 1;
                } else {
                    k = 0;
                }
                clear_neighbours(&mut energy, i as usize, p);
                i -= 1;
            }
            let start = (i + 1 + k as isize).max(0) as usize;

            if end <= start || end - start <= opts.min_note_len {
                continue;
            }
            events.push(NoteEvent {
                start,
                end,
                pitch: p as u8 + MIDI_OFFSET,
                amplitude: mean(&act.note, start, end, p),
            });
        }
    }

    let events = filter_low_amplitude(&events, opts.min_amplitude);
    let mut events = suppress_harmonics(&events, opts.harmonic_suppress);
    events.sort_by_key(|e| (e.start, e.pitch));
    events
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ev(start: usize, end: usize, pitch: u8, amplitude: f32) -> NoteEvent {
        NoteEvent {
            start,
            end,
            pitch,
            amplitude,
        }
    }

    #[test]
    fn preset_from_name_parses_variants() {
        assert_eq!(TranscribePreset::from_name("solo_piano"), TranscribePreset::SoloPiano);
        assert_eq!(TranscribePreset::from_name("Vocals"), TranscribePreset::Vocals);
        assert_eq!(TranscribePreset::from_name("full_mix"), TranscribePreset::FullMix);
        assert_eq!(TranscribePreset::from_name("unknown"), TranscribePreset::SoloPiano);
    }

    #[test]
    fn filters_low_amplitude_ghost_notes() {
        let events = vec![
            ev(10, 30, 60, 0.85),
            ev(12, 28, 64, 0.22), // ghost
            ev(40, 60, 67, 0.35),
            ev(42, 55, 72, 0.15), // ghost
        ];
        let kept = filter_low_amplitude(&events, 0.30);
        let pitches: Vec<u8> = kept.iter().map(|e| e.pitch).collect();
        assert_eq!(pitches, vec![60, 67]);
    }

    #[test]
    fn suppresses_octave_and_twelfth_overtone_ghosts() {
        let events = vec![
            ev(20, 50, 48, 0.90), // C3 fundamental
            ev(21, 48, 60, 0.55), // C4 (+12) weak overtone -> suppressed
            ev(19, 45, 67, 0.50), // G4 (+19) weak 12th overtone -> suppressed
            ev(20, 50, 52, 0.60), // E3 real chord tone (not +12/+19) -> kept
            ev(80, 110, 48, 0.85), // C3 fundamental
            ev(80, 110, 60, 0.80), // C4 strong intentional octave (>= 0.72 * 0.85) -> kept
            ev(140, 170, 48, 0.90), // C3 fundamental
            ev(145, 170, 60, 0.50), // C4 starts 5 frames later (> ±2) -> kept
        ];
        let kept = suppress_harmonics(&events, 0.72);
        let summary: Vec<(usize, u8)> = kept.iter().map(|e| (e.start, e.pitch)).collect();
        assert_eq!(
            summary,
            vec![(20, 48), (20, 52), (80, 48), (80, 60), (140, 48), (145, 60)]
        );
    }

    #[test]
    fn velocity_mapping_stays_in_realistic_range() {
        assert_eq!(amplitude_to_velocity(0.0), 45);
        assert_eq!(amplitude_to_velocity(0.25), 45);
        let mid = amplitude_to_velocity(0.60);
        assert!((78..=82).contains(&mid), "mid velocity was {mid}");
        assert_eq!(amplitude_to_velocity(0.95), 115);
        assert_eq!(amplitude_to_velocity(1.5), 115);
    }

    fn onset_train(bpm: f32, count: usize) -> Vec<NoteEvent> {
        let frames_per_beat = FRAMES_PER_SECOND as f32 * 60.0 / bpm;
        (0..count)
            .map(|i| {
                let start = (i as f32 * frames_per_beat).round() as usize;
                ev(start, start + 20, 60 + (i % 5) as u8, 0.8)
            })
            .collect()
    }

    #[test]
    fn estimates_bpm_for_90_and_120_bpm_trains() {
        let bpm_90 = estimate_bpm(&onset_train(90.0, 16));
        assert!(
            (bpm_90 - 90.0).abs() <= 2.0,
            "expected ~90 BPM, got {bpm_90}"
        );

        let bpm_120 = estimate_bpm(&onset_train(120.0, 16));
        assert!(
            (bpm_120 - 120.0).abs() <= 2.0,
            "expected ~120 BPM, got {bpm_120}"
        );
    }

    #[test]
    fn estimate_bpm_falls_back_on_sparse_notes() {
        let sparse = vec![ev(0, 20, 60, 0.8), ev(40, 60, 64, 0.8)];
        assert_eq!(estimate_bpm(&sparse), 100.0);
    }
}
