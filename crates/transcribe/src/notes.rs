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
    /// Inclusive minimum duration, in frames, for a clear model onset.
    pub min_note_len: usize,
    /// More conservative duration floor for energy-only detections.
    pub min_inferred_len: usize,
    pub min_amplitude: f32,
    /// If `> 0.0`, suppress notes at +12 (octave), +19 (12th), or +24 (double octave) semitones
    /// starting within `-2..=+4` frames of a stronger fundamental when
    /// `overtone.amplitude < harmonic_suppress * fundamental.amplitude` (with `0.90 * harmonic_suppress` for +24).
    pub harmonic_suppress: f32,
    pub use_melodia_trick: bool,
    /// Merge same-pitch notes separated by at most this many frames (vibrato / pedal wobble).
    pub max_retrigger_gap: usize,
    /// If `> 0`, remove low-amplitude ghost fragments shorter than this many frames (~70 ms = 6 frames).
    pub short_ghost_max_frames: usize,
    /// Amplitude threshold below which notes shorter than `short_ghost_max_frames` are dropped.
    pub short_ghost_amp_thresh: f32,
    /// Filter isolated extreme low-bass (< MIDI 36) ultra-short (< 10 frames) percussive blips.
    pub filter_low_bass_blips: bool,
}

impl DecodeOptions {
    pub fn from_preset(preset: TranscribePreset) -> Self {
        match preset {
            TranscribePreset::SoloPiano => Self {
                onset_thresh: 0.50,
                frame_thresh: 0.30,
                min_note_len: 12,
                min_inferred_len: 12,
                min_amplitude: 0.28,
                harmonic_suppress: 0.72,
                use_melodia_trick: true,
                max_retrigger_gap: 3,
                short_ghost_max_frames: 0,
                short_ghost_amp_thresh: 0.0,
                filter_low_bass_blips: false,
            },
            TranscribePreset::Vocals => Self {
                onset_thresh: 0.52,
                frame_thresh: 0.35,
                min_note_len: 5,
                min_inferred_len: 14,
                min_amplitude: 0.38,
                harmonic_suppress: 0.85,
                use_melodia_trick: true,
                max_retrigger_gap: 3,
                short_ghost_max_frames: 6,
                short_ghost_amp_thresh: 0.50,
                filter_low_bass_blips: true,
            },
            TranscribePreset::FullMix => Self {
                onset_thresh: 0.62,
                frame_thresh: 0.38,
                min_note_len: 5,
                min_inferred_len: 13,
                min_amplitude: 0.42,
                harmonic_suppress: 0.82,
                use_melodia_trick: false,
                max_retrigger_gap: 3,
                short_ghost_max_frames: 6,
                short_ghost_amp_thresh: 0.55,
                filter_low_bass_blips: true,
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

/// Suppress harmonic overtone ghost notes at +12 (octave), +19 (12th), or +24 (double octave)
/// semitones above a stronger fundamental starting within `-2..=+4` frames (allowing for
/// string/resonance harmonics that bloom 1–4 frames after the strike).
pub fn suppress_harmonics(events: &[NoteEvent], ratio: f32) -> Vec<NoteEvent> {
    suppress_unaccented_harmonics(events, ratio, |_| false)
}

fn suppress_unaccented_harmonics(
    events: &[NoteEvent],
    ratio: f32,
    has_attack: impl Fn(&NoteEvent) -> bool,
) -> Vec<NoteEvent> {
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
        if has_attack(&cand) {
            kept.push(cand);
            continue;
        }
        let is_harmonic_ghost = kept.iter().any(|fund| {
            // A high note that outlasts the lower note beyond the onset tolerance is independent.
            if cand.end > fund.end.saturating_add(4) {
                return false;
            }
            let dt = cand.start as isize - fund.start as isize;
            if !(-2..=4).contains(&dt) {
                return false;
            }
            let cand_p = u16::from(cand.pitch);
            let fund_p = u16::from(fund.pitch);
            if cand_p == fund_p + 12 || cand_p == fund_p + 19 {
                cand.amplitude < ratio * fund.amplitude
            } else if cand_p == fund_p + 24 {
                cand.amplitude < (ratio * 0.90) * fund.amplitude
            } else {
                false
            }
        });
        if !is_harmonic_ghost {
            kept.push(cand);
        }
    }

    kept.sort_by_key(|e| (e.start, e.pitch));
    kept
}

/// Merge tiny micro-gaps (`<= max_gap_frames`) between consecutive notes on the same pitch
/// (common from vibrato or pedal sustain wobble).
pub fn merge_sustain_retriggers(events: &[NoteEvent], max_gap_frames: usize) -> Vec<NoteEvent> {
    merge_unaccented_gaps(events, max_gap_frames, |_| false)
}

fn merge_unaccented_gaps(
    events: &[NoteEvent],
    max_gap_frames: usize,
    has_attack: impl Fn(&NoteEvent) -> bool,
) -> Vec<NoteEvent> {
    if events.len() < 2 {
        return events.to_vec();
    }

    let mut by_pitch: Vec<NoteEvent> = events.to_vec();
    by_pitch.sort_by_key(|e| (e.pitch, e.start, e.end));

    let mut merged: Vec<NoteEvent> = Vec::with_capacity(by_pitch.len());
    for ev in by_pitch {
        if let Some(last) = merged.last_mut() {
            if last.pitch == ev.pitch && ev.start <= last.end.saturating_add(max_gap_frames) && !has_attack(&ev) {
                let last_len = last.end.saturating_sub(last.start).max(1) as f32;
                let ev_len = ev.end.saturating_sub(ev.start).max(1) as f32;
                last.amplitude = (last.amplitude * last_len + ev.amplitude * ev_len) / (last_len + ev_len);
                last.end = last.end.max(ev.end);
                continue;
            }
        }
        merged.push(ev);
    }

    merged.sort_by_key(|e| (e.start, e.pitch));
    merged
}

fn weak_fragment(duration: usize, amplitude: f32, max_frames: usize, threshold: f32) -> bool {
    duration < max_frames && amplitude < threshold
}

/// Remove ultra-short ghost fragments: any note shorter than `min_len_frames`, or shorter than
/// `short_ghost_frames` (e.g. ~70 ms = 6 frames) when its amplitude is below `low_amp_thresh`.
pub fn filter_short_fragments(
    events: &[NoteEvent],
    min_len_frames: usize,
    low_amp_thresh: f32,
    short_ghost_frames: usize,
) -> Vec<NoteEvent> {
    events
        .iter()
        .copied()
        .filter(|e| {
            let dur = e.end.saturating_sub(e.start);
            dur >= min_len_frames && !weak_fragment(dur, e.amplitude, short_ghost_frames, low_amp_thresh)
        })
        .collect()
}

/// Gently filter isolated extreme low-bass (`< MIDI 36`) ultra-short (`< 10 frames`) percussive
/// blips (typically kick-drum bleed in `FullMix` / `Vocals`) while keeping real musical bass notes.
pub fn filter_percussive_bass_blips(events: &[NoteEvent]) -> Vec<NoteEvent> {
    const LOW_BASS_PITCH: u8 = 36;
    const BLIP_MAX_FRAMES: usize = 10;
    const NEIGHBOR_BASS_PITCH: u8 = 40;
    const NEIGHBOR_WINDOW: usize = 6;

    events
        .iter()
        .enumerate()
        .filter(|&(idx, e)| {
            let dur = e.end.saturating_sub(e.start);
            if e.pitch >= LOW_BASS_PITCH || dur >= BLIP_MAX_FRAMES {
                return true;
            }
            // Keep if adjacent to a real sustained low-bass note (part of a bass line, not an isolated kick).
            let has_bass_context = events.iter().enumerate().any(|(j, other)| {
                if j == idx || other.pitch >= NEIGHBOR_BASS_PITCH {
                    return false;
                }
                let other_dur = other.end.saturating_sub(other.start);
                if other_dur < BLIP_MAX_FRAMES {
                    return false;
                }
                other.start <= e.end.saturating_add(NEIGHBOR_WINDOW)
                    && e.start <= other.end.saturating_add(NEIGHBOR_WINDOW)
            });
            has_bass_context
        })
        .map(|(_, &e)| e)
        .collect()
}

/// Softly quantize a raw MIDI start tick toward the nearest 16th-note (or triplet-8th) grid.
///
/// Pull 70% toward the closest eligible grid (35% window for sixteenths, 20% for triplets).
pub fn soft_quantize_tick(raw_tick: f64, ticks_per_beat: u16) -> u64 {
    const SIXTEENTH_WINDOW: f64 = 0.35;
    const TRIPLET_WINDOW: f64 = 0.20;
    const PULL_STRENGTH: f64 = 0.70;

    if !raw_tick.is_finite() || raw_tick <= 0.0 || ticks_per_beat == 0 {
        return 0;
    }

    let grid_16 = f64::from(ticks_per_beat) / 4.0;
    let nearest_16 = (raw_tick / grid_16).round() * grid_16;
    let rel_16 = (raw_tick - nearest_16).abs() / grid_16;
    let grid_t8 = f64::from(ticks_per_beat) / 3.0;
    let nearest_t8 = (raw_tick / grid_t8).round() * grid_t8;
    let rel_t8 = (raw_tick - nearest_t8).abs() / grid_t8;
    let target = if rel_t8 <= TRIPLET_WINDOW
        && (rel_16 > SIXTEENTH_WINDOW || (raw_tick - nearest_t8).abs() < (raw_tick - nearest_16).abs())
    {
        nearest_t8
    } else if rel_16 <= SIXTEENTH_WINDOW {
        nearest_16
    } else {
        raw_tick
    };
    (raw_tick + PULL_STRENGTH * (target - raw_tick)).round() as u64
}

/// Diagnostic quality metrics for a set of transcribed [`NoteEvent`]s.
#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub struct TranscriptionMetrics {
    /// Ratio (`0.0..=1.0`) of notes outside the best-fit major or natural-minor key.
    pub out_of_key_ratio: f32,
    /// Ratio (`0.0..=1.0`) of notes shorter than 100 ms.
    pub short_fragment_ratio: f32,
    /// Average distance (ms) from each note onset to the nearest 16th-note beat grid line.
    pub mean_grid_offset_ms: f32,
    /// Ratio (`0.0..=1.0`) of notes coinciding with a +12, +19, or +24 semitone overtone
    /// within `-2..=+4` frames of another active onset.
    pub overtone_coincidence_ratio: f32,
}

/// Compute the 4 diagnostic transcription quality metrics for `events` at `bpm`.
pub fn analyze_events(events: &[NoteEvent], bpm: f32) -> TranscriptionMetrics {
    if events.is_empty() {
        return TranscriptionMetrics::default();
    }

    let total = events.len() as f32;

    // 1. Out-of-key ratio against the best-fit major / natural-minor key.
    // Every natural-minor key shares the exact 7 pitch classes of its relative major,
    // so scanning all 12 major roots covers all 24 major/natural-minor keys.
    const MAJOR_MASK: u16 = (1 << 0) | (1 << 2) | (1 << 4) | (1 << 5) | (1 << 7) | (1 << 9) | (1 << 11);
    let mut pc_counts = [0usize; 12];
    for e in events {
        pc_counts[(e.pitch % 12) as usize] += 1;
    }
    let mut best_in_key = 0usize;
    for root in 0..12 {
        let mut in_key = 0usize;
        for (pc, &count) in pc_counts.iter().enumerate() {
            let interval = (pc + 12 - root) % 12;
            if (MAJOR_MASK & (1 << interval)) != 0 {
                in_key += count;
            }
        }
        best_in_key = best_in_key.max(in_key);
    }
    let out_of_key_ratio = (events.len() - best_in_key) as f32 / total;

    // 2. Short fragment ratio (< 100 ms).
    let ms_per_frame = 1000.0 / FRAMES_PER_SECOND as f64;
    let short_count = events
        .iter()
        .filter(|e| (e.end.saturating_sub(e.start) as f64 * ms_per_frame) < 100.0)
        .count();
    let short_fragment_ratio = short_count as f32 / total;

    // 3. Mean distance (ms) from the nearest 16th-note beat grid.
    let safe_bpm = if bpm.is_finite() && bpm > 0.0 {
        f64::from(bpm)
    } else {
        100.0
    };
    let sixteenth_ms = 60_000.0 / (safe_bpm * 4.0);
    let sum_offset_ms: f64 = events
        .iter()
        .map(|e| {
            let onset_ms = e.start as f64 * ms_per_frame;
            let nearest = (onset_ms / sixteenth_ms).round() * sixteenth_ms;
            (onset_ms - nearest).abs()
        })
        .sum();
    let mean_grid_offset_ms = (sum_offset_ms / events.len() as f64) as f32;

    // 4. Overtone coincidence ratio (+12/+19/+24 within -2..=+4 frames of another active onset).
    let overtone_count = events
        .iter()
        .enumerate()
        .filter(|&(i, cand)| {
            let cand_p = u16::from(cand.pitch);
            events.iter().enumerate().any(|(j, fund)| {
                if i == j {
                    return false;
                }
                let dt = cand.start as isize - fund.start as isize;
                if !(-2..=4).contains(&dt) {
                    return false;
                }
                let fund_p = u16::from(fund.pitch);
                cand_p == fund_p + 12 || cand_p == fund_p + 19 || cand_p == fund_p + 24
            })
        })
        .count();
    let overtone_coincidence_ratio = overtone_count as f32 / total;

    TranscriptionMetrics {
        out_of_key_ratio,
        short_fragment_ratio,
        mean_grid_offset_ms,
        overtone_coincidence_ratio,
    }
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

    let (peak_idx, _) = hist.iter().enumerate().max_by(|(_, a), (_, b)| a.total_cmp(b)).unwrap();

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
    // Only explicit model peaks qualify for the shorter duration floor.
    let explicit_peak = |t: usize, p: usize| {
        let v = act.onset[t][p];
        t > 0 && t + 1 < n && v >= opts.onset_thresh && v > act.onset[t - 1][p] && v > act.onset[t + 1][p]
    };
    let inferred_min = opts.min_inferred_len.max(opts.min_note_len);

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
        let min_len = if explicit_peak(start, p) {
            opts.min_note_len
        } else {
            inferred_min
        };
        if i - start < min_len {
            continue;
        }
        // Peaks run backwards. A rejected short peak must not erase a held note's tail.
        let amplitude = mean(&act.note, start, i, p);
        if amplitude < opts.min_amplitude
            || weak_fragment(
                i - start,
                amplitude,
                opts.short_ghost_max_frames,
                opts.short_ghost_amp_thresh,
            )
        {
            continue;
        }
        for t in start..i {
            clear_neighbours(&mut energy, t, p);
        }
        events.push(NoteEvent {
            start,
            end: i,
            pitch: p as u8 + MIDI_OFFSET,
            amplitude,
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

            if end <= start || end - start < inferred_min {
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
    let has_attack = |e: &NoteEvent| explicit_peak(e.start, usize::from(e.pitch - MIDI_OFFSET));
    let events = merge_unaccented_gaps(&events, opts.max_retrigger_gap, has_attack);
    let events = filter_short_fragments(
        &events,
        opts.min_note_len,
        opts.short_ghost_amp_thresh,
        opts.short_ghost_max_frames,
    );
    let events = if opts.filter_low_bass_blips {
        filter_percussive_bass_blips(&events)
    } else {
        events
    };
    let mut events = suppress_unaccented_harmonics(&events, opts.harmonic_suppress, has_attack);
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
            ev(20, 50, 48, 0.90),   // C3 fundamental
            ev(21, 48, 60, 0.55),   // C4 (+12) weak overtone -> suppressed
            ev(19, 45, 67, 0.50),   // G4 (+19) weak 12th overtone -> suppressed
            ev(20, 50, 52, 0.60),   // E3 real chord tone (not +12/+19) -> kept
            ev(80, 110, 48, 0.85),  // C3 fundamental
            ev(80, 110, 60, 0.80),  // C4 strong intentional octave (>= 0.72 * 0.85) -> kept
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
        assert!((bpm_90 - 90.0).abs() <= 2.0, "expected ~90 BPM, got {bpm_90}");

        let bpm_120 = estimate_bpm(&onset_train(120.0, 16));
        assert!((bpm_120 - 120.0).abs() <= 2.0, "expected ~120 BPM, got {bpm_120}");
    }

    #[test]
    fn estimate_bpm_falls_back_on_sparse_notes() {
        let sparse = vec![ev(0, 20, 60, 0.8), ev(40, 60, 64, 0.8)];
        assert_eq!(estimate_bpm(&sparse), 100.0);
    }

    #[test]
    fn suppresses_double_octave_and_delayed_blooming_overtones() {
        let events = vec![
            ev(20, 60, 48, 0.90),  // C3 fundamental
            ev(23, 55, 60, 0.55),  // C4 (+12) delayed +3 frames -> suppressed
            ev(24, 55, 72, 0.50),  // C5 (+24) delayed +4 frames (< 0.72 * 0.90 * 0.90 = 0.583) -> suppressed
            ev(80, 120, 48, 0.90), // C3 fundamental
            ev(82, 118, 72, 0.75), // C5 (+24) strong intentional double octave (>= 0.583) -> kept
            ev(140, 180, 48, 0.90),
            ev(145, 180, 72, 0.45), // C5 (+24) delayed +5 frames (> +4) -> kept
        ];
        let kept = suppress_harmonics(&events, 0.72);
        let summary: Vec<(usize, u8)> = kept.iter().map(|e| (e.start, e.pitch)).collect();
        assert_eq!(summary, vec![(20, 48), (80, 48), (82, 72), (140, 48), (145, 72)]);
    }

    #[test]
    fn merges_sustain_retrigger_micro_gaps() {
        let events = vec![
            ev(10, 30, 60, 0.80),
            ev(32, 50, 60, 0.70), // 2-frame gap (<= 3) on same pitch -> merged
            ev(60, 80, 60, 0.75), // 10-frame gap (> 3) -> separate note
            ev(31, 45, 64, 0.85), // different pitch -> untouched
        ];
        let merged = merge_sustain_retriggers(&events, 3);
        assert_eq!(merged.len(), 3);
        assert_eq!((merged[0].start, merged[0].end, merged[0].pitch), (10, 50, 60));
        assert_eq!((merged[1].start, merged[1].end, merged[1].pitch), (31, 45, 64));
        assert_eq!((merged[2].start, merged[2].end, merged[2].pitch), (60, 80, 60));
    }

    #[test]
    fn filters_short_fragments_and_kick_drum_bass_blips() {
        let events = vec![
            ev(10, 14, 60, 0.40),   // 4 frames (< 6, low amp) -> dropped by short fragment filter
            ev(20, 35, 60, 0.80),   // real note -> kept
            ev(50, 56, 30, 0.75),   // isolated low-bass (< 36) 6-frame kick blip -> dropped
            ev(50, 80, 64, 0.85),   // simultaneous melody note -> kept
            ev(100, 125, 32, 0.78), // real sustained low bass (25 frames) -> kept
            ev(150, 156, 48, 0.75), // short note >= MIDI 36 -> kept by bass blip filter
        ];
        let after_short = filter_short_fragments(&events, 5, 0.55, 6);
        assert_eq!(after_short.len(), 5);
        let after_bass = filter_percussive_bass_blips(&after_short);
        let pitches: Vec<u8> = after_bass.iter().map(|e| e.pitch).collect();
        assert_eq!(pitches, vec![60, 64, 32, 48]);
    }

    #[test]
    fn soft_quantize_reduces_grid_offset_and_preserves_expressive_timing() {
        let tpb = 480u16; // 16th note = 120 ticks
                          // 15 ticks (~12.5% of 16th) off beat -> pulled 70% toward 120 => 120 + 4.5 ≈ 125
        let q = soft_quantize_tick(135.0, tpb);
        assert!((q as i64 - 125).abs() <= 1, "expected ~125, got {q}");

        // Compare mean grid offset before and after soft quantization on jittered 120 BPM 16th notes
        let bpm = 120.0f64;
        let ms_per_tick = 60_000.0 / (bpm * f64::from(tpb));
        let sixteenth_ticks = f64::from(tpb) / 4.0;
        let jitters = [14.0, -18.0, 22.0, -11.0, 16.0, -20.0, 12.0, -15.0];
        let raw_ticks: Vec<f64> = jitters
            .iter()
            .enumerate()
            .map(|(i, &j)| ((i + 1) as f64 * sixteenth_ticks) + j)
            .collect();
        let mean_offset = |ticks: &[f64]| -> f64 {
            ticks
                .iter()
                .map(|&t| {
                    let nearest = (t / sixteenth_ticks).round() * sixteenth_ticks;
                    (t - nearest).abs() * ms_per_tick
                })
                .sum::<f64>()
                / ticks.len() as f64
        };
        let before_ms = mean_offset(&raw_ticks);
        let quant_ticks: Vec<f64> = raw_ticks.iter().map(|&t| soft_quantize_tick(t, tpb) as f64).collect();
        let after_ms = mean_offset(&quant_ticks);
        assert!(
            after_ms < before_ms * 0.4,
            "expected quantization to cut grid offset significantly: before={before_ms:.2}ms, after={after_ms:.2}ms"
        );
    }

    #[test]
    fn analyze_events_computes_four_quality_metrics() {
        // 120 BPM => 16th note = 125 ms = 10.75 frames
        let events = vec![
            ev(0, 20, 60, 0.90),  // C4 (in C major, 232 ms, on grid)
            ev(1, 20, 72, 0.50),  // C5 (+12 overtone of C4, 221 ms, 1 frame off grid)
            ev(11, 15, 61, 0.70), // C#4 (out of C major, 46 ms < 100 ms short fragment)
            ev(22, 42, 64, 0.85), // E4 (in C major, 232 ms)
        ];
        let m = analyze_events(&events, 120.0);
        // 1 of 4 notes (C#4) is outside C major
        assert!(
            (m.out_of_key_ratio - 0.25).abs() < 1e-4,
            "out_of_key={}",
            m.out_of_key_ratio
        );
        // 1 of 4 notes (4 frames = 46.5 ms) is < 100 ms
        assert!(
            (m.short_fragment_ratio - 0.25).abs() < 1e-4,
            "short_fragment={}",
            m.short_fragment_ratio
        );
        // 1 of 4 notes (C5 at frame 1) coincides with +12 above C4 at frame 0
        assert!(
            (m.overtone_coincidence_ratio - 0.25).abs() < 1e-4,
            "overtone={}",
            m.overtone_coincidence_ratio
        );
        assert!(
            m.mean_grid_offset_ms >= 0.0 && m.mean_grid_offset_ms < 20.0,
            "grid={}",
            m.mean_grid_offset_ms
        );
    }

    fn activations(notes: &[NoteEvent]) -> Activations {
        let mut act = Activations {
            note: vec![[0.0; PITCHES]; 100],
            onset: vec![[0.0; PITCHES]; 100],
        };
        for e in notes {
            let p = usize::from(e.pitch - MIDI_OFFSET);
            act.onset[e.start][p] = 0.95;
            for row in &mut act.note[e.start..e.end] {
                row[p] = e.amplitude;
            }
        }
        act
    }

    #[test]
    fn explicit_repeated_strikes_survive_continuous_energy() {
        let act = activations(&[ev(5, 25, 60, 0.9), ev(25, 45, 60, 0.9)]);
        let notes = decode_notes(&act);
        assert_eq!(
            notes.iter().map(|e| (e.start, e.end)).collect::<Vec<_>>(),
            [(5, 25), (25, 45)]
        );
    }

    #[test]
    fn preserve_independent_octaves_and_high_notes_outlasting_the_bass() {
        let bass = ev(5, 30, 48, 0.90);
        let high = ev(9, 80, 72, 0.50);
        assert_eq!(suppress_harmonics(&[bass, high], 0.72), [bass, high]);
        for pitch in [60, 67, 72] {
            let act = activations(&[bass, ev(9, 29, pitch, 0.50)]);
            let notes = decode_notes(&act);
            assert_eq!(notes.iter().map(|e| e.pitch).collect::<Vec<_>>(), [48, pitch]);
        }
    }

    #[test]
    fn quantization_uses_nearest_eligible_grid_in_overlap() {
        for tick in [120, 160, 240, 320, 360, 640, 800] {
            assert_eq!(soft_quantize_tick(tick as f64, 480), tick);
        }
        assert_eq!(soft_quantize_tick(162.0, 480), 161);
        assert_eq!(soft_quantize_tick(163.0, 480), 161);
        assert_eq!(soft_quantize_tick(318.0, 480), 319);
    }

    #[test]
    fn mixed_presets_decide_short_notes_by_attack_amplitude_and_bass_context() {
        let mut act = activations(&[
            ev(5, 10, 60, 0.80),  // clear five-frame strike
            ev(15, 20, 62, 0.45), // weak fragment above both amplitude floors
            ev(25, 30, 64, 0.80), // inferred edge, no explicit attack
            ev(35, 43, 30, 0.80), // isolated low blip
            ev(55, 63, 32, 0.80), // short bass in a line
            ev(65, 82, 35, 0.80),
            ev(85, 89, 67, 0.90), // below the hard floor
        ]);
        act.onset[25][usize::from(64 - MIDI_OFFSET)] = 0.0;
        for preset in [TranscribePreset::Vocals, TranscribePreset::FullMix] {
            let mut opts = DecodeOptions::from_preset(preset);
            let pitches = |opts: &DecodeOptions| {
                decode_notes_with_options(&act, opts)
                    .iter()
                    .map(|n| n.pitch)
                    .collect::<Vec<_>>()
            };
            assert_eq!(pitches(&opts), [60, 32, 35]);
            opts.short_ghost_max_frames = 0;
            assert_eq!(pitches(&opts), [60, 62, 32, 35]);
            opts.filter_low_bass_blips = false;
            assert_eq!(pitches(&opts), [60, 62, 30, 32, 35]);
        }
        assert_eq!(decode_notes(&act).iter().map(|n| n.pitch).collect::<Vec<_>>(), [35]);
    }

    #[test]
    fn rejected_fragment_does_not_shorten_a_held_note() {
        let act = activations(&[ev(5, 20, 60, 0.8), ev(20, 25, 60, 0.45)]);
        for preset in [TranscribePreset::Vocals, TranscribePreset::FullMix] {
            let notes = decode_notes_with_options(&act, &DecodeOptions::from_preset(preset));
            assert_eq!(notes.len(), 1);
            assert_eq!((notes[0].start, notes[0].end), (5, 25));
        }
    }
}
