//! LaptopPiano mapper: turns a MIDI or notation [`Score`] into either:
//! - A rich [`TimelineMapped`] with exact millisecond timing, durations, BPM, 21/36-key layout,
//!   88-key authentic `sound_pitch`, GM programs/drums, MIDI sustain pedal events,
//!   and Melody vs. Accompaniment separation (used by LaptopPiano 2.x Tauri Studio).
//! - Legacy step-only [`Mapped`] (kept for backward compatibility).

mod flow6;
pub mod keys;
pub mod midi;
pub mod notation;
pub mod practice;
pub mod songs;

pub use keys::{is_black, Key, Row, HIGHEST, LOWEST};
pub use midi::{parse_midi, write_midi, write_midi_with_tempo, MidiError, DEFAULT_US_PER_BEAT, DRUM_CHANNEL};
pub use practice::Practice;

use serde::{Deserialize, Serialize};

/// A tempo change at a specific MIDI tick.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct TempoEvent {
    pub tick: u64,
    pub us_per_beat: u32,
}

/// A sustain pedal (CC 64) change from the MIDI file.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct PedalEvent {
    pub tick: u64,
    pub down: bool,
}

/// A note from the source score.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct Note {
    pub start: u64,
    pub end: u64,
    pub pitch: u8,
    pub track: usize,
    pub velocity: u8,
    pub channel: u8,
    pub program: u8,
}

/// Information about one track of a MIDI file, for the track picker.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TrackInfo {
    pub index: usize,
    pub name: String,
    pub note_count: usize,
    #[serde(default)]
    pub program: Option<u8>,
    #[serde(default)]
    pub is_drum: bool,
}

/// A parsed score with tempo map, time signature, and sustain pedal events.
#[derive(Debug, Clone)]
pub struct Score {
    pub notes: Vec<Note>,
    pub tracks: Vec<TrackInfo>,
    /// Ticks per quarter note.
    pub ticks_per_beat: u32,
    /// Tempo events sorted by tick (always non-empty in parsed scores).
    pub tempo_map: Vec<TempoEvent>,
    /// Numerator of time signature (e.g. 4 for 4/4, 3 for 3/4 or 3/8).
    pub beats_per_bar: u8,
    /// Time signature denominator. MIDI beat positions remain in quarter notes.
    pub beat_denominator: u8,
    /// Sustain pedal (CC 64) events from the source MIDI.
    pub pedal_events: Vec<PedalEvent>,
}

impl Default for Score {
    fn default() -> Self {
        Score {
            notes: Vec::new(),
            tracks: Vec::new(),
            ticks_per_beat: 480,
            tempo_map: vec![TempoEvent {
                tick: 0,
                us_per_beat: DEFAULT_US_PER_BEAT,
            }],
            beats_per_bar: 4,
            beat_denominator: 4,
            pedal_events: Vec::new(),
        }
    }
}

impl Score {
    /// Convert a MIDI tick to milliseconds using the full tempo map.
    pub fn tick_to_ms(&self, target_tick: u64) -> f64 {
        let tpb = f64::from(self.ticks_per_beat.max(1));
        if self.tempo_map.is_empty() {
            return (target_tick as f64) * (f64::from(DEFAULT_US_PER_BEAT) / 1000.0) / tpb;
        }
        let mut ms = 0.0;
        let mut prev_tick = 0u64;
        let mut cur_us = self.tempo_map[0].us_per_beat;
        for ev in &self.tempo_map {
            if ev.tick >= target_tick {
                break;
            }
            if ev.tick > prev_tick {
                ms += ((ev.tick - prev_tick) as f64) * (f64::from(cur_us) / 1000.0) / tpb;
                prev_tick = ev.tick;
            }
            cur_us = ev.us_per_beat;
        }
        if target_tick > prev_tick {
            ms += ((target_tick - prev_tick) as f64) * (f64::from(cur_us) / 1000.0) / tpb;
        }
        ms
    }

    /// Length of one written beat in quarter notes.
    fn beat_unit(&self) -> f64 {
        4.0 / f64::from(self.beat_denominator.max(1))
    }

    fn slots_per_bar(&self) -> usize {
        match (self.beats_per_bar, self.beat_denominator) {
            (4, 4) | (6, 8) => 2,
            _ => 1,
        }
    }

    fn beat_to_ms(&self, beat: f64) -> f64 {
        self.tick_to_ms((beat * f64::from(self.ticks_per_beat.max(1))).round() as u64)
    }

    /// Initial BPM of the score.
    pub fn initial_bpm(&self) -> f32 {
        let us = self
            .tempo_map
            .first()
            .map(|t| t.us_per_beat)
            .unwrap_or(DEFAULT_US_PER_BEAT);
        (60_000_000.0 / f64::from(us.max(1))) as f32
    }
}

// ==================== TIMELINE MAPPER (2.1) ====================

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum KeyLayout {
    /// 21 white keys (Q-U / A-J / Z-M): transposes to fewest black keys & snaps melody accidentals.
    #[default]
    White21,
    /// 36 chromatic keys (C3..=B5): preserves all black keys without snapping!
    Chromatic36,
    /// 8-key home-row Flow mode (A S D F | J K L ;): unbound from fixed pitches,
    /// follows melodic contour with typing muscle memory while playing 100% original 88-key sound!
    Flow8,
    /// 6-key home-row Flow mode (A S D | J K L).
    Flow6,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum NoteRole {
    Melody,
    Accompaniment,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct TimelinePedalEvent {
    pub time_ms: f64,
    pub down: bool,
}

/// Metronome accent strength for a score-time beat event.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum BeatAccent {
    Strong,
    Medium,
    Weak,
}

/// A score-time metronome beat derived from the score's tempo map and time signature.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct TimelineBeatEvent {
    /// Beat timestamp in unscaled score milliseconds (same timeline as `TimelineNote.time_ms`).
    pub time_ms: f64,
    /// 0-based measure index.
    pub bar_index: usize,
    /// 0-based beat index within the measure (`0..beats_per_bar`).
    pub beat_in_bar: u8,
    pub accent: BeatAccent,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct TimelineNote {
    pub id: usize,
    pub time_ms: f64,
    pub duration_ms: f64,
    pub beat: f64,
    /// Mapped playable keyboard pitch in 48..=83 (C3..=B5) for visual lane & keycap.
    pub pitch: u8,
    /// Authentic 88-key sounding pitch (21..=108) with NO black-key snapping and NO octave folding!
    /// Used by Auto-Accompaniment and Demo Preview so chords, bass, and modulation stay 100% pure.
    pub sound_pitch: u8,
    pub original_pitch: u8,
    pub velocity: u8,
    pub role: NoteRole,
    pub is_black: bool,
    pub channel: u8,
    pub program: u8,
    pub is_drum: bool,
    /// Consonance-checked harmony pitches for Smart Harmony (`[0]` = soft diatonic 3rd/6th, `[1]` = warm lower octave).
    #[serde(default)]
    pub harmony_pitches: Vec<u8>,
    /// Ergonomic 8-key home-row lane `0..=7` (`A S D F | J K L ;`) for Flow mode.
    #[serde(default)]
    pub flow_lane: u8,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct TimelineOptions {
    pub layout: KeyLayout,
    pub tracks: Option<Vec<usize>>,
    /// In Chromatic36 mode, keep original key (only fold/shift octaves to fit C3..=B5).
    pub keep_original_key: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct TimelineMapped {
    pub notes: Vec<TimelineNote>,
    pub bpm: f32,
    pub beats_per_bar: u8,
    pub total_ms: f64,
    pub transpose: i32,
    pub snapped: usize,
    pub folded: usize,
    pub uses_black_keys: bool,
    pub tracks: Vec<TrackInfo>,
    pub pedal_events: Vec<TimelinePedalEvent>,
    /// Score-time metronome beats aligned with the tempo map and time signature.
    #[serde(default)]
    pub beat_events: Vec<TimelineBeatEvent>,
    pub has_band_instruments: bool,
    #[serde(default)]
    pub detected_key: String,
    #[serde(default)]
    pub scale_tonic: u8,
    #[serde(default)]
    pub scale_is_minor: bool,
}

/// Krumhansl-Schmuckler major & minor key profiles (C = index 0).
const MAJOR_PROFILE: [f64; 12] = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR_PROFILE: [f64; 12] = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

/// Map a [`Score`] onto a full rhythm-accurate [`TimelineMapped`] with Melody/Accompaniment roles,
/// authentic 88-key `sound_pitch`, GM programs/drums, and MIDI pedal events.
pub fn map_timeline(score: &Score, options: &TimelineOptions) -> TimelineMapped {
    let raw: Vec<Note> = score
        .notes
        .iter()
        .filter(|n| options.tracks.as_ref().is_none_or(|t| t.contains(&n.track)))
        .copied()
        .collect();
    if raw.is_empty() {
        return TimelineMapped {
            bpm: score.initial_bpm(),
            beats_per_bar: score.beats_per_bar,
            tracks: score.tracks.clone(),
            ..TimelineMapped::default()
        };
    }

    let tpb = u64::from(score.ticks_per_beat.max(1));
    let tagged = classify_melody_and_accompaniment(&raw, score, tpb);

    let melody_pitches: Vec<(u8, u64)> = tagged
        .iter()
        .filter(|(n, role)| *role == NoteRole::Melody && n.channel != DRUM_CHANNEL)
        .map(|(n, _)| (n.pitch, n.end.saturating_sub(n.start).max(1)))
        .collect();

    let all_pitches_only: Vec<u8> = if melody_pitches.is_empty() {
        raw.iter()
            .filter(|n| n.channel != DRUM_CHANNEL)
            .map(|n| n.pitch)
            .collect()
    } else {
        melody_pitches.iter().map(|(p, _)| *p).collect()
    };

    let semitone_shift = match options.layout {
        KeyLayout::Chromatic36 | KeyLayout::Flow8 | KeyLayout::Flow6 => 0,
        KeyLayout::White21 => best_shift_weighted(&melody_pitches),
    };
    let octave_shift = if all_pitches_only.is_empty()
        || (matches!(
            options.layout,
            KeyLayout::Chromatic36 | KeyLayout::Flow8 | KeyLayout::Flow6
        ) && options.keep_original_key
            && all_pitches_only.iter().all(|&p| (LOWEST..=HIGHEST).contains(&p)))
    {
        0
    } else {
        best_octave(&all_pitches_only, semitone_shift)
    };
    // Pure harmonic transpose (semitones only for accompaniment sound_pitch so bass stays deep!)
    let melody_transpose = semitone_shift + octave_shift * 12;

    let mut snapped = 0usize;
    let mut folded = 0usize;
    let mut prev_melody_mapped: Option<u8> = None;
    let mut out_notes = Vec::with_capacity(tagged.len());
    let mut total_ms = 0.0f64;
    let mut has_band_instruments = false;

    for (idx, (note, role)) in tagged.into_iter().enumerate() {
        let is_drum = note.channel == DRUM_CHANNEL;
        if is_drum || note.program >= 8 {
            has_band_instruments = true;
        }

        // Authentic sounding pitch: NEVER snapped, NEVER octave-folded!
        // Drums keep exact percussion pitch; melodic/harmonic notes shift only by `semitone_shift`
        // (matching the key of the melody without destroying bass/treble octave registers!).
        let sound_pitch = if is_drum {
            note.pitch
        } else {
            (i32::from(note.pitch) + semitone_shift).clamp(21, 108) as u8
        };

        // Playable keyboard pitch (48..=83) for waterfall lane & keycap
        let mut p = if is_drum {
            48
        } else {
            let mut v = i32::from(note.pitch) + melody_transpose;
            if !(i32::from(LOWEST)..=i32::from(HIGHEST)).contains(&v) {
                if role == NoteRole::Melody {
                    folded += 1;
                }
                while v < i32::from(LOWEST) {
                    v += 12;
                }
                while v > i32::from(HIGHEST) {
                    v -= 12;
                }
            }
            v as u8
        };

        if !is_drum && options.layout == KeyLayout::White21 && is_black(p) {
            if role == NoteRole::Melody {
                snapped += 1;
            }
            p = if prev_melody_mapped == Some(p - 1) && p < HIGHEST {
                p + 1
            } else {
                p - 1
            };
        }
        if role == NoteRole::Melody && !is_drum {
            prev_melody_mapped = Some(p);
        }

        let time_ms = score.tick_to_ms(note.start);
        let end_ms = score.tick_to_ms(note.end);
        let duration_ms = (end_ms - time_ms).max(45.0);
        let beat = note.start as f64 / f64::from(score.ticks_per_beat.max(1));
        total_ms = total_ms.max(time_ms + duration_ms);

        out_notes.push(TimelineNote {
            id: idx,
            time_ms,
            duration_ms,
            beat,
            pitch: p,
            sound_pitch,
            original_pitch: note.pitch,
            velocity: note.velocity,
            role,
            is_black: !is_drum && is_black(p),
            channel: note.channel,
            program: note.program,
            is_drum,
            harmony_pitches: Vec::new(),
            flow_lane: 3,
        });
    }

    out_notes.sort_by(|a, b| a.time_ms.total_cmp(&b.time_ms).then_with(|| a.pitch.cmp(&b.pitch)));

    if options.layout == KeyLayout::White21 {
        separate_white_key_chords(&mut out_notes);
    }
    let (scale_tonic, scale_is_minor, detected_key) = detect_key(&out_notes);
    let has_accomp = out_notes.iter().any(|n| n.role == NoteRole::Accompaniment);
    if !has_accomp {
        let first_generated = out_notes.len();
        synthesize_solo_accompaniment(&mut out_notes, scale_tonic, scale_is_minor, score);
        for note in &out_notes[first_generated..] {
            total_ms = total_ms.max(note.time_ms + note.duration_ms);
        }
        out_notes.sort_by(|a, b| a.time_ms.total_cmp(&b.time_ms).then_with(|| a.pitch.cmp(&b.pitch)));
    }
    populate_smart_harmony(&mut out_notes, scale_tonic, scale_is_minor, score);
    match options.layout {
        KeyLayout::Flow6 => flow6::assign_flow6_lanes(&mut out_notes),
        _ => assign_flow_lanes(&mut out_notes),
    }
    for (idx, n) in out_notes.iter_mut().enumerate() {
        n.id = idx;
    }

    let uses_black_keys = out_notes.iter().any(|n| n.role == NoteRole::Melody && n.is_black);

    let pedal_events: Vec<TimelinePedalEvent> = score
        .pedal_events
        .iter()
        .map(|ev| TimelinePedalEvent {
            time_ms: score.tick_to_ms(ev.tick),
            down: ev.down,
        })
        .collect();

    let mapped_total_ms = total_ms + 1200.0;
    let beat_events = generate_beat_events(score, mapped_total_ms);

    TimelineMapped {
        notes: out_notes,
        bpm: score.initial_bpm(),
        beats_per_bar: score.beats_per_bar,
        total_ms: mapped_total_ms,
        transpose: melody_transpose,
        snapped,
        folded,
        uses_black_keys,
        tracks: score.tracks.clone(),
        pedal_events,
        beat_events,
        has_band_instruments,
        detected_key,
        scale_tonic,
        scale_is_minor,
    }
}

fn beat_accent(beats_per_bar: u8, beat_denominator: u8, beat_in_bar: u8) -> BeatAccent {
    if beat_in_bar == 0 {
        return BeatAccent::Strong;
    }
    if beat_denominator == 8 && beats_per_bar >= 6 && beats_per_bar.is_multiple_of(3) && beat_in_bar.is_multiple_of(3) {
        return BeatAccent::Medium;
    }
    if (beats_per_bar, beat_denominator) == (4, 4) && beat_in_bar == 2 {
        return BeatAccent::Medium;
    }
    BeatAccent::Weak
}

/// Upper bound on metronome beats for one song (far beyond 30 minutes of any real meter).
const MAX_BEAT_EVENTS: usize = 100_000;

fn generate_beat_events(score: &Score, end_ms: f64) -> Vec<TimelineBeatEvent> {
    if !end_ms.is_finite() || end_ms <= 0.0 {
        return Vec::new();
    }
    let bpb = score.beats_per_bar.max(1);
    let bpb_usize = usize::from(bpb);
    let unit = score.beat_unit();
    let tpb = f64::from(score.ticks_per_beat.max(1));

    let mut events = Vec::new();
    let mut global_beat = 0usize;
    let mut prev_tick = 0u64;
    let mut prev_time_ms = 0.0f64;

    while global_beat < MAX_BEAT_EVENTS {
        let beat = global_beat as f64 * unit;
        let tick = (beat * tpb).round() as u64;
        let time_ms = score.tick_to_ms(tick);
        if !time_ms.is_finite() || time_ms >= end_ms {
            break;
        }
        // Guard against malformed zero-tempo maps causing an infinite loop.
        if global_beat > 0 && tick > prev_tick && time_ms <= prev_time_ms {
            break;
        }
        let bar_index = global_beat / bpb_usize;
        let beat_in_bar = (global_beat % bpb_usize) as u8;
        events.push(TimelineBeatEvent {
            time_ms,
            bar_index,
            beat_in_bar,
            accent: beat_accent(bpb, score.beat_denominator, beat_in_bar),
        });
        prev_tick = tick;
        prev_time_ms = time_ms;
        global_beat += 1;
    }
    events
}

/// Snapping accidentals can put two melody notes on one key. Reserve all original
/// targets first, then move only duplicates. The sounding pitches stay untouched.
fn separate_white_key_chords(notes: &mut [TimelineNote]) {
    let mut start = 0;
    while start < notes.len() {
        if notes[start].role != NoteRole::Melody {
            start += 1;
            continue;
        }
        let mut end = start + 1;
        while end < notes.len() && notes[end].time_ms - notes[start].time_ms <= 25.0 {
            end += 1;
        }
        let chord = &mut notes[start..end];
        let mut reserved = [false; 128];
        for n in chord.iter().filter(|n| n.role == NoteRole::Melody) {
            reserved[n.pitch as usize] = true;
        }
        let mut used = [false; 128];
        for n in chord.iter_mut().rev().filter(|n| n.role == NoteRole::Melody) {
            if used[n.pitch as usize] {
                if let Some(key) = (LOWEST..=HIGHEST)
                    .filter(|&p| !is_black(p) && !reserved[p as usize])
                    .min_by_key(|&p| p.abs_diff(n.pitch))
                {
                    n.pitch = key;
                    reserved[key as usize] = true;
                }
            }
            used[n.pitch as usize] = true;
        }
        start = end;
    }
}

const NOTE_NAMES: [&str; 12] = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
const MAJOR_SCALE: [u8; 7] = [0, 2, 4, 5, 7, 9, 11];
const MINOR_SCALE: [u8; 7] = [0, 2, 3, 5, 7, 8, 10];

/// Detect the song's tonal center (tonic 0..12) and mode (major/minor) via Krumhansl-Schmuckler.
fn detect_key(notes: &[TimelineNote]) -> (u8, bool, String) {
    let mut hist = [0.0f64; 12];
    let mut total_w = 0.0;
    for n in notes {
        if n.is_drum {
            continue;
        }
        let w = (n.duration_ms.max(40.0) / 100.0).sqrt() * if n.role == NoteRole::Melody { 1.4 } else { 1.0 };
        hist[(n.sound_pitch % 12) as usize] += w;
        total_w += w;
    }
    if total_w <= 0.0 {
        return (0, false, "C Major".to_string());
    }

    let mut best_tonic = 0u8;
    let mut best_minor = false;
    let mut best_score = f64::NEG_INFINITY;
    for tonic in 0..12usize {
        let mut maj = 0.0;
        let mut min = 0.0;
        for (pc, &w) in hist.iter().enumerate() {
            let rel = (pc + 12 - tonic) % 12;
            maj += w * MAJOR_PROFILE[rel];
            min += w * MINOR_PROFILE[rel];
        }
        if maj > best_score {
            best_score = maj;
            best_tonic = tonic as u8;
            best_minor = false;
        }
        if min > best_score {
            best_score = min;
            best_tonic = tonic as u8;
            best_minor = true;
        }
    }
    let label = format!(
        "{} {}",
        NOTE_NAMES[best_tonic as usize],
        if best_minor { "Minor" } else { "Major" }
    );
    (best_tonic, best_minor, label)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct ChordChoice {
    degree: usize,
    root_pc: u8,
    third_pc: u8,
    fifth_pc: u8,
    seventh_pc: Option<u8>,
    bass_pc: u8,
    first_inversion: bool,
}

fn pc_dist(a: u8, b: u8) -> u8 {
    let d = (a + 12 - b) % 12;
    d.min(12 - d)
}

fn next_pc_above(base: u8, target_pc: u8) -> u8 {
    let diff = (i32::from(target_pc) - i32::from(base % 12)).rem_euclid(12);
    let step = if diff == 0 { 12 } else { diff };
    (i32::from(base) + step).clamp(36, 76) as u8
}

fn choose_bass_pitch(bass_pc: u8, prev_bass_p: Option<u8>) -> u8 {
    let candidates: Vec<u8> = (36..=53).filter(|&p| p % 12 == bass_pc).collect();
    if let Some(prev) = prev_bass_p {
        *candidates
            .iter()
            .min_by_key(|&&p| {
                let jump = (i32::from(p) - i32::from(prev)).abs();
                let center_bias = (i32::from(p) - 45).abs() / 4;
                (jump, center_bias)
            })
            .unwrap_or(&(48 + bass_pc))
    } else {
        *candidates
            .iter()
            .min_by_key(|&&p| (i32::from(p) - 46).abs())
            .unwrap_or(&(48 + bass_pc))
    }
}

fn is_strong_metric_beat(beat: f64, score: &Score) -> bool {
    let width = f64::from(score.beats_per_bar.max(2)) / score.slots_per_bar() as f64;
    let offset = (beat / score.beat_unit()).rem_euclid(width);
    offset.min(width - offset) < 0.15
}

/// Upper bound on harmony slots (half-bars or bars) for one song.
const MAX_CHORD_SLOTS: usize = 20_000;

/// Estimate a smooth diatonic chord progression per half-bar (4/4) or bar (3/4)
/// using Viterbi DP with functional harmonic transition weights, 7th-chord color,
/// and 1st-inversion bass smoothing.
fn estimate_chord_progression(
    notes: &[TimelineNote],
    tonic: u8,
    is_minor: bool,
    score: &Score,
) -> (Vec<ChordChoice>, f64) {
    let scale = if is_minor { &MINOR_SCALE } else { &MAJOR_SCALE };
    let bpb = score.beats_per_bar.max(2);
    let bar_beats = f64::from(bpb) * score.beat_unit();
    let slots_per_bar = score.slots_per_bar();
    let slot_beats = bar_beats / slots_per_bar as f64;

    let mel_notes: Vec<&TimelineNote> = notes
        .iter()
        .filter(|n| n.role == NoteRole::Melody && !n.is_drum)
        .collect();
    let ref_notes: Vec<&TimelineNote> = if mel_notes.is_empty() {
        notes.iter().filter(|n| !n.is_drum).collect()
    } else {
        mel_notes
    };
    let Some(last_beat) = ref_notes.iter().map(|n| n.beat).reduce(f64::max) else {
        return (Vec::new(), slot_beats);
    };

    // Capped so a song with a runaway last beat cannot allocate huge slot tables;
    // notes past the cap reuse the last chord.
    let num_slots = (((last_beat / slot_beats).floor() as usize) + 1).min(MAX_CHORD_SLOTS);
    const DEGS: [usize; 6] = [0, 1, 2, 3, 4, 5]; // I, ii, iii, IV, V, vi
    const PRIORS: [f64; 6] = [0.35, 0.10, 0.0, 0.22, 0.28, 0.18];

    let mut emit = vec![[0.0f64; 6]; num_slots];
    let mut slot_has_seventh = vec![[false; 6]; num_slots];

    // Bucket notes by slot once instead of rescanning every note for every slot.
    let mut by_slot: Vec<Vec<&TimelineNote>> = vec![Vec::new(); num_slots];
    for &n in &ref_notes {
        if n.beat >= 0.0 {
            let s = (n.beat / slot_beats).floor() as usize;
            if s < num_slots {
                by_slot[s].push(n);
            }
        }
    }

    for (s, in_win) in by_slot.iter().enumerate() {
        for (ci, &deg) in DEGS.iter().enumerate() {
            let root = (tonic + scale[deg % 7]) % 12;
            let third = (tonic + scale[(deg + 2) % 7]) % 12;
            let fifth = (tonic + scale[(deg + 4) % 7]) % 12;
            let seventh = (tonic + scale[(deg + 6) % 7]) % 12;

            let mut weight = PRIORS[ci];
            if s == 0 && deg == 0 {
                weight += 1.0;
            }
            if s + 1 == num_slots && deg == 0 {
                weight += 1.2;
            }
            for n in in_win {
                let pc = n.sound_pitch % 12;
                let metric_w = if is_strong_metric_beat(n.beat, score) { 1.5 } else { 1.0 };
                let dur_w = (n.duration_ms.max(60.0) / 250.0).sqrt().clamp(0.5, 2.2);
                let w = metric_w * dur_w;
                if pc == root {
                    weight += 2.4 * w;
                } else if pc == third {
                    weight += 2.1 * w;
                } else if pc == fifth {
                    weight += 1.7 * w;
                } else if pc == seventh && matches!(deg, 1 | 3 | 4 | 5) {
                    weight += 1.1 * w;
                    slot_has_seventh[s][ci] = true;
                } else {
                    weight -= 0.45 * w;
                }
            }
            emit[s][ci] = weight;
        }
    }

    let trans_weight = |prev_deg: usize, curr_deg: usize, same_bar: bool| -> f64 {
        if prev_deg == curr_deg {
            return if same_bar { 1.45 } else { 0.35 };
        }
        match (prev_deg, curr_deg) {
            (4, 0) => 2.4,  // V -> I
            (1, 4) => 2.2,  // ii -> V
            (3, 4) => 2.0,  // IV -> V
            (5, 3) => 1.9,  // vi -> IV
            (0, 3) => 1.7,  // I -> IV
            (0, 5) => 1.6,  // I -> vi
            (3, 0) => 1.6,  // IV -> I
            (5, 1) => 1.6,  // vi -> ii
            (2, 5) => 1.6,  // iii -> vi
            (0, 4) => 1.5,  // I -> V
            (4, 5) => 1.4,  // V -> vi
            (2, 3) => 1.4,  // iii -> IV
            (0, 1) => 1.0,  // I -> ii
            (3, 1) => 0.9,  // IV -> ii
            (1, 2) => 0.8,  // ii -> iii
            (4, 3) => -0.6, // discourage V -> IV
            (1, 0) => -0.4, // discourage ii -> I
            _ => 0.0,
        }
    };

    // Viterbi DP
    let mut dp = vec![[f64::NEG_INFINITY; 6]; num_slots];
    let mut back = vec![[0usize; 6]; num_slots];
    dp[0] = emit[0];
    for s in 1..num_slots {
        let same_bar = slots_per_bar > 1 && (s % slots_per_bar != 0);
        for curr in 0..6 {
            let mut best_val = f64::NEG_INFINITY;
            let mut best_prev = 0usize;
            for prev in 0..6 {
                let val = dp[s - 1][prev] + trans_weight(DEGS[prev], DEGS[curr], same_bar) + emit[s][curr];
                if val > best_val {
                    best_val = val;
                    best_prev = prev;
                }
            }
            dp[s][curr] = best_val;
            back[s][curr] = best_prev;
        }
    }

    let mut best_ci = vec![0usize; num_slots];
    best_ci[num_slots - 1] = (0..6)
        .max_by(|&a, &b| dp[num_slots - 1][a].total_cmp(&dp[num_slots - 1][b]))
        .unwrap_or(0);
    for s in (1..num_slots).rev() {
        best_ci[s - 1] = back[s][best_ci[s]];
    }

    // Build ChordChoices with 7th color & 1st-inversion bass smoothing
    let mut chords = Vec::with_capacity(num_slots);
    let mut prev_bass_pc: Option<u8> = None;
    let mut prev_deg: Option<usize> = None;
    let mut prev_inv = false;

    for s in 0..num_slots {
        let ci = best_ci[s];
        let deg = DEGS[ci];
        let root_pc = (tonic + scale[deg % 7]) % 12;
        let third_pc = (tonic + scale[(deg + 2) % 7]) % 12;
        let fifth_pc = (tonic + scale[(deg + 4) % 7]) % 12;
        let sev_pc = (tonic + scale[(deg + 6) % 7]) % 12;
        let seventh_pc = if deg == 4 || slot_has_seventh[s][ci] {
            Some(sev_pc)
        } else {
            None
        };

        let first_inversion = if s == 0 || s + 1 == num_slots {
            false
        } else if prev_deg == Some(deg) {
            prev_inv
        } else if let Some(pb) = prev_bass_pc {
            let r_dist = pc_dist(pb, root_pc);
            let t_dist = pc_dist(pb, third_pc);
            r_dist >= 4 && t_dist <= 2 && t_dist < r_dist
        } else {
            false
        };

        let bass_pc = if first_inversion { third_pc } else { root_pc };
        prev_bass_pc = Some(bass_pc);
        prev_deg = Some(deg);
        prev_inv = first_inversion;

        chords.push(ChordChoice {
            degree: deg,
            root_pc,
            third_pc,
            fifth_pc,
            seventh_pc,
            bass_pc,
            first_inversion,
        });
    }

    (chords, slot_beats)
}

/// Populate musical Smart Harmony with breathing room (leaving fast passing tones solo)
/// and smooth voice-leading from the estimated chord progression.
fn populate_smart_harmony(notes: &mut [TimelineNote], tonic: u8, is_minor: bool, score: &Score) {
    let scale = if is_minor { &MINOR_SCALE } else { &MAJOR_SCALE };
    let in_scale = |pitch: u8| -> bool {
        let rel = (pitch + 12 - tonic) % 12;
        scale.contains(&rel)
    };

    let (chords, slot_beats) = estimate_chord_progression(notes, tonic, is_minor, score);

    // Snapshot accompaniment intervals so we avoid minor-2nd clashes with active chords.
    let accomp_spans: Vec<(f64, f64, u8)> = notes
        .iter()
        .filter(|n| n.role == NoteRole::Accompaniment && !n.is_drum)
        .map(|n| (n.time_ms, n.time_ms + n.duration_ms, n.sound_pitch % 12))
        .collect();

    // Collect melody note indices in chronological order to detect phrase endings & simultaneous RH chords.
    let mel_indices: Vec<usize> = notes
        .iter()
        .enumerate()
        .filter(|(_, n)| n.role == NoteRole::Melody && !n.is_drum)
        .map(|(i, _)| i)
        .collect();

    let mut prev_harmony_pitch: Option<u8> = None;
    let mut prev_harmony_time: f64 = -10_000.0;

    for pos in 0..mel_indices.len() {
        let idx = mel_indices[pos];
        let time_ms = notes[idx].time_ms;
        let duration_ms = notes[idx].duration_ms;
        let beat = notes[idx].beat;
        let sp = notes[idx].sound_pitch;

        // If this is a lower note of a simultaneous right-hand chord (a higher melody note sounds at the same onset),
        // leave it unharmonized so we don't stack extra harmony on top of an existing RH chord.
        let has_higher_simul = mel_indices.iter().any(|&other| {
            other != idx && (notes[other].time_ms - time_ms).abs() <= 25.0 && notes[other].sound_pitch > sp
        });
        if has_higher_simul {
            notes[idx].harmony_pitches.clear();
            continue;
        }

        // Determine if this note is a phrase ending (last melody note or followed by a rest/gap >= 220ms).
        let next_mel_start = mel_indices
            .iter()
            .skip(pos + 1)
            .map(|&j| notes[j].time_ms)
            .find(|&t| t > time_ms + 25.0);
        let is_phrase_end = match next_mel_start {
            None => true,
            Some(next_t) => (next_t - (time_ms + duration_ms)) >= 220.0,
        };

        let is_strong_beat = is_strong_metric_beat(beat, score);
        let is_sustained = duration_ms >= 260.0;

        // Leave fast passing tones / short off-beat notes clean and unharmonized so the melody breathes!
        let should_harmonize = if duration_ms < 240.0 && !is_strong_beat {
            is_phrase_end && duration_ms >= 160.0
        } else {
            is_strong_beat || is_sustained || is_phrase_end
        };

        if !should_harmonize {
            notes[idx].harmony_pitches.clear();
            continue;
        }

        let active_pcs: Vec<u8> = accomp_spans
            .iter()
            .filter(|&&(s, e, _)| s <= time_ms + 30.0 && e >= time_ms + 10.0)
            .map(|&(_, _, pc)| pc)
            .collect();

        // A retained chord tone already sounds on the player's channel.
        let first = mel_indices.partition_point(|&i| notes[i].time_ms < time_ms - 25.0);
        let end = mel_indices.partition_point(|&i| notes[i].time_ms <= time_ms + 25.0);
        let clashes = |cand: u8| -> bool {
            if mel_indices[first..end]
                .iter()
                .any(|&i| cand.abs_diff(notes[i].sound_pitch) <= 1)
            {
                return true;
            }
            let cpc = cand % 12;
            active_pcs.iter().any(|&apc| {
                let d = (cpc + 12 - apc) % 12;
                d == 1 || d == 11
            })
        };

        let chord = if !chords.is_empty() && slot_beats > 0.0 {
            let s = ((beat / slot_beats).floor().max(0.0) as usize).min(chords.len() - 1);
            Some(chords[s])
        } else {
            None
        };

        // Score candidate harmony pitches below the melody (3rd..7th below) for chord fit + smooth voice leading.
        let mut best_harm: Option<(u8, f64)> = None;
        for delta in [-3i32, -4, -8, -9, -7, -5, -10] {
            let cand_i = i32::from(sp) + delta;
            if !(43..=96).contains(&cand_i) {
                continue;
            }
            let c = cand_i as u8;
            if clashes(c) {
                continue;
            }
            let cpc = c % 12;
            let interval = (-delta) as u8;

            // Chord-tone & scale consonance score
            let chord_score = if let Some(ch) = chord {
                if cpc == ch.root_pc || cpc == ch.third_pc || cpc == ch.fifth_pc {
                    10.0
                } else if ch.seventh_pc == Some(cpc) {
                    6.5
                } else if in_scale(c) {
                    2.5
                } else {
                    -6.0
                }
            } else if in_scale(c) {
                6.0
            } else {
                -4.0
            };

            // Avoid chromatic non-chord tones unless nothing else fits
            if chord_score < 0.0 {
                continue;
            }

            let interval_score = match interval {
                3 | 4 => 4.0, // sweet 3rds
                5 | 7 => 3.0, // warm 4th / open 5th
                8 | 9 => 2.8, // expressive 6ths
                10 => 0.8,    // minor 7th
                _ => 0.0,
            };

            // Voice-leading score: reward common-tone retention & stepwise motion from previous harmony pitch
            let vl_score = match prev_harmony_pitch {
                Some(prev) if (time_ms - prev_harmony_time) <= 2600.0 => {
                    let dist = (i32::from(c) - i32::from(prev)).abs() as f64;
                    if dist == 0.0 {
                        7.0
                    } else if dist <= 2.0 {
                        6.0 - dist * 0.5
                    } else if dist <= 4.0 {
                        3.0 - (dist - 2.0) * 0.7
                    } else {
                        -(dist - 4.0) * 1.6
                    }
                }
                _ => 0.0,
            };

            let total = chord_score + interval_score + vl_score;
            if best_harm.is_none_or(|(_, bs)| total > bs) {
                best_harm = Some((c, total));
            }
        }

        let mut soft_harm = best_harm.map(|(c, _)| c);
        if soft_harm.is_none() && sp >= 52 {
            let c = sp - 4;
            if !clashes(c) {
                soft_harm = Some(c);
            }
        }

        let mut harms = Vec::with_capacity(2);
        if let Some(h) = soft_harm {
            harms.push(h);
            prev_harmony_pitch = Some(h);
            prev_harmony_time = time_ms;
        }

        // Rich mode second voice: tasteful warm lower octave (or lower chord tone) only on strong/sustained notes >= C4
        if (is_strong_beat || duration_ms >= 320.0) && sp >= 60 {
            let oct = sp - 12;
            let clashes_soft = soft_harm.is_some_and(|h| (i32::from(oct) - i32::from(h)).abs() <= 1);
            if !harms.contains(&oct) && !clashes_soft && !clashes(oct) {
                harms.push(oct);
            }
        }
        notes[idx].harmony_pitches = harms;
    }
}

/// For solo-melody scores with zero accompaniment, generate an expressive, open-voiced
/// left-hand piano accompaniment driven by the smooth chord-progression estimator.
fn synthesize_solo_accompaniment(notes: &mut Vec<TimelineNote>, tonic: u8, is_minor: bool, score: &Score) {
    let melody: Vec<(f64, u8)> = notes
        .iter()
        .filter(|n| n.role == NoteRole::Melody && !n.is_drum)
        .map(|n| (n.beat, n.sound_pitch))
        .collect();
    if melody.len() < 4 {
        return;
    }

    let (chords, _slot_beats) = estimate_chord_progression(notes, tonic, is_minor, score);
    if chords.is_empty() {
        return;
    }

    let bpb = score.beats_per_bar.max(2);
    let bar_beats = f64::from(bpb) * score.beat_unit();
    let slots_per_bar = score.slots_per_bar();
    let last_beat = melody.last().map(|m| m.0).unwrap_or(0.0);
    // Melody pitches per bar, only for bars that have melody: a long silence costs nothing.
    let mut melody_bars: std::collections::BTreeMap<usize, Vec<u8>> = std::collections::BTreeMap::new();
    for &(t, p) in &melody {
        if t >= 0.0 {
            melody_bars.entry((t / bar_beats).floor() as usize).or_default().push(p);
        }
    }

    let mut generated = Vec::new();
    let mut prev_bass_p: Option<u8> = None;

    let mut push_note = |t: f64, dur: f64, pitch: u8, vel: u8| {
        if t > last_beat + score.beat_unit() {
            return;
        }
        let time_ms = score.beat_to_ms(t);
        let lane_p = pitch.clamp(LOWEST, HIGHEST);
        generated.push(TimelineNote {
            id: 0,
            time_ms,
            duration_ms: (score.beat_to_ms(t + dur) - time_ms).max(45.0),
            beat: t,
            pitch: lane_p,
            sound_pitch: pitch,
            original_pitch: pitch,
            velocity: vel,
            role: NoteRole::Accompaniment,
            is_black: is_black(lane_p),
            channel: 1,
            program: 0,
            is_drum: false,
            harmony_pitches: Vec::new(),
            flow_lane: 0,
        });
    };

    // Build an open 1-5-10 (or 1st-inversion 3-1-5) left-hand voicing cleanly below the melody.
    let build_voicing = |ch: ChordChoice, prev_bass: Option<u8>, bar_min_mel: u8| -> (u8, u8, u8) {
        let mut p1 = choose_bass_pitch(ch.bass_pc, prev_bass);
        let (mut p5, mut p10) = if ch.first_inversion {
            // 1st inversion: bass=3rd, mid=root (6th above), top=5th above root
            let mid = next_pc_above(p1.saturating_add(4), ch.root_pc);
            let top = next_pc_above(mid, ch.fifth_pc);
            (mid, top)
        } else {
            // Root position: classic open 1 - 5 - 10 (root, 5th, octave+3rd)
            let fifth = next_pc_above(p1, ch.fifth_pc);
            let tenth = next_pc_above(fifth, ch.third_pc);
            (fifth, tenth)
        };
        // Keep the upper accompaniment tone underneath the melody without causing a large bass jump
        if p10 > bar_min_mel {
            let can_shift_all = p1 >= 48 && prev_bass.is_none_or(|pb| (i32::from(p1 - 12) - i32::from(pb)).abs() <= 5);
            if can_shift_all {
                p1 -= 12;
                p5 -= 12;
                p10 -= 12;
            } else if p10 >= p1 + 14 {
                p10 -= 12;
            }
        }
        (p1, p5, p10)
    };

    for (&bar, bar_mel) in &melody_bars {
        let bar_start = bar as f64 * bar_beats;
        let bar_min_mel = bar_mel.iter().copied().min().unwrap_or(64);

        let slot0 = (bar * slots_per_bar).min(chords.len() - 1);
        let ch0 = chords[slot0];
        let (p1, p5, p10) = build_voicing(ch0, prev_bass_p, bar_min_mel);
        prev_bass_p = Some(p1);

        if (bpb, score.beat_denominator) == (4, 4) {
            let slot1 = (bar * slots_per_bar + 1).min(chords.len() - 1);
            let ch1 = chords[slot1];
            let chord_changes_midbar = ch1.degree != ch0.degree || ch1.bass_pc != ch0.bass_pc;

            if score.beat_to_ms(bar_start + 1.0) - score.beat_to_ms(bar_start) >= 60_000.0 / 108.0 {
                // 4/4 lyrical / ballad: flowing 1-5-10 broken-chord arpeggio with natural dynamic curve
                if !chord_changes_midbar {
                    push_note(bar_start, 3.6, p1, 66);
                    push_note(bar_start + 1.0, 2.4, p5, 48);
                    push_note(bar_start + 2.0, 1.8, p10, 56);
                    push_note(bar_start + 3.0, 0.95, p5, 44);
                } else {
                    // Half-bar harmonic change: gentle 8th-note 1-5-10-5 flow on each half
                    push_note(bar_start, 1.85, p1, 66);
                    push_note(bar_start + 0.5, 1.35, p5, 46);
                    push_note(bar_start + 1.0, 0.95, p10, 54);
                    push_note(bar_start + 1.5, 0.55, p5, 42);

                    let (q1, q5, q10) = build_voicing(ch1, prev_bass_p, bar_min_mel);
                    prev_bass_p = Some(q1);
                    push_note(bar_start + 2.0, 1.85, q1, 62);
                    push_note(bar_start + 2.5, 1.35, q5, 45);
                    push_note(bar_start + 3.0, 0.95, q10, 52);
                    push_note(bar_start + 3.5, 0.55, q5, 40);
                }
            } else {
                // 4/4 upbeat (BPM > 108): clean bass-root + open mid-chord rhythmic pulse with metric shading
                push_note(bar_start, 1.7, p1, 68);
                push_note(bar_start + 1.0, 0.85, p5, 50);
                push_note(bar_start + 1.0, 0.85, p10, 48);

                let (q1, q5, q10) = if chord_changes_midbar {
                    let v = build_voicing(ch1, prev_bass_p, bar_min_mel);
                    prev_bass_p = Some(v.0);
                    v
                } else {
                    (p1, p5, p10)
                };
                push_note(bar_start + 2.0, 1.5, q1, 60);
                push_note(bar_start + 3.0, 0.8, q5, 46);
                push_note(bar_start + 3.0, 0.8, q10, 44);
            }
        } else if (bpb, score.beat_denominator) == (3, 4) {
            // 3/4 waltz: expressive 1 - chord - chord (oom-pah-pah)
            push_note(bar_start, 2.6, p1, 66);
            push_note(bar_start + 1.0, 0.85, p5, 48);
            push_note(bar_start + 1.0, 0.85, p10, 46);
            push_note(bar_start + 2.0, 0.8, p5, 42);
            push_note(bar_start + 2.0, 0.8, p10, 40);
        } else if (bpb, score.beat_denominator) == (2, 4) {
            // 2/4: warm bass + light off-beat open chord
            push_note(bar_start, 1.6, p1, 66);
            push_note(bar_start + 1.0, 0.85, p5, 48);
            push_note(bar_start + 1.0, 0.85, p10, 46);
        } else {
            // Play every written beat. In 6/8 each group of three gets its own bass and chord.
            let unit = score.beat_unit();
            let group = usize::from(bpb) / slots_per_bar;
            for slot in 0..slots_per_bar {
                let (root, fifth, tenth) = if slot == 0 {
                    (p1, p5, p10)
                } else {
                    let chord = chords[(slot0 + slot).min(chords.len() - 1)];
                    build_voicing(chord, prev_bass_p, bar_min_mel)
                };
                prev_bass_p = Some(root);
                let start = bar_start + (slot * group) as f64 * unit;
                push_note(
                    start,
                    unit * (group as f64 - 0.2),
                    root,
                    if slot == 0 { 66 } else { 58 },
                );
                for step in 1..group {
                    let pitch = if step % 2 == 1 { fifth } else { tenth };
                    push_note(start + step as f64 * unit, unit * 0.85, pitch, 48);
                }
            }
        }
    }
    notes.extend(generated);
}

/// Assign ergonomic 8-key home-row lanes (`0..=7` -> `A S D F | J K L ;`) to melody notes.
/// Tracks melodic contour, resets smoothly after rests, alternates on fast repeated notes,
/// and spreads simultaneous chord notes across distinct lanes.
fn assign_flow_lanes(notes: &mut [TimelineNote]) {
    let mel_indices: Vec<usize> = notes
        .iter()
        .enumerate()
        .filter(|(_, n)| n.role == NoteRole::Melody && !n.is_drum)
        .map(|(i, _)| i)
        .collect();
    if mel_indices.is_empty() {
        return;
    }

    let min_p = mel_indices.iter().map(|&i| notes[i].sound_pitch).min().unwrap_or(60);
    let max_p = mel_indices.iter().map(|&i| notes[i].sound_pitch).max().unwrap_or(72);
    let span = f32::from(max_p.saturating_sub(min_p).max(1));

    let relative_lane = |pitch: u8| -> i32 {
        let norm = (f32::from(pitch.saturating_sub(min_p)) / span).clamp(0.0, 1.0);
        (norm * 7.0).round() as i32
    };

    let mut prev_pitch: Option<u8> = None;
    let mut prev_lane: i32 = 3;
    let mut prev_time: f64 = -10_000.0;

    let mut cursor = 0usize;
    while cursor < mel_indices.len() {
        let group_time = notes[mel_indices[cursor]].time_ms;
        let mut end = cursor + 1;
        while end < mel_indices.len() && (notes[mel_indices[end]].time_ms - group_time).abs() <= 25.0 {
            end += 1;
        }
        let group = &mel_indices[cursor..end];

        if group.len() == 1 {
            let idx = group[0];
            let p = notes[idx].sound_pitch;
            let dt = group_time - prev_time;

            let lane = match prev_pitch {
                None => relative_lane(p).clamp(1, 6),
                Some(_) if dt > 1100.0 => relative_lane(p).clamp(1, 6),
                Some(pp) => {
                    let diff = i32::from(p) - i32::from(pp);
                    if diff == 0 {
                        if dt < 260.0 {
                            // Fast repeated note: alternate smoothly to adjacent/opposite finger
                            if prev_lane == 3 {
                                4
                            } else if prev_lane == 4 {
                                3
                            } else if prev_lane < 7 {
                                prev_lane + 1
                            } else {
                                prev_lane - 1
                            }
                        } else {
                            prev_lane
                        }
                    } else {
                        let step = match diff.abs() {
                            1..=3 => 1,
                            4..=7 => 2,
                            _ => 3,
                        };
                        let raw = prev_lane + if diff > 0 { step } else { -step };
                        if raw > 7 {
                            // Graceful wrap back to right-hand start instead of slamming the wall
                            4 + (raw - 8).rem_euclid(4)
                        } else if raw < 0 {
                            // Graceful wrap back to left-hand upper side
                            3 - (-1 - raw).rem_euclid(4)
                        } else {
                            raw
                        }
                    }
                }
            };
            notes[idx].flow_lane = lane.clamp(0, 7) as u8;
            prev_pitch = Some(p);
            prev_lane = lane.clamp(0, 7);
            prev_time = group_time;
        } else {
            // Simultaneous melody chord: sort by pitch ascending and spread across distinct lanes
            let mut sorted_group: Vec<usize> = group.to_vec();
            sorted_group.sort_by_key(|&i| notes[i].sound_pitch);
            let mut used = [false; 8];
            for (k, &idx) in sorted_group.iter().enumerate() {
                let mut l = relative_lane(notes[idx].sound_pitch).clamp(0, 7) as usize;
                if used[l] {
                    // Find nearest free lane
                    l = (0..8)
                        .filter(|&c| !used[c])
                        .min_by_key(|&c| (c as isize - l as isize).abs())
                        .unwrap_or(k.min(7));
                }
                used[l] = true;
                notes[idx].flow_lane = l as u8;
                prev_pitch = Some(notes[idx].sound_pitch);
                prev_lane = l as i32;
            }
            prev_time = group_time;
        }

        cursor = end;
    }
}

/// Separate melody from accompaniment using explicit track hints (if present) or Voice-Leading Skyline.
/// Drum tracks (ch 9) and bass tracks (GM 32..=39) are always kept in Accompaniment.
fn classify_melody_and_accompaniment(notes: &[Note], score: &Score, tpb: u64) -> Vec<(Note, NoteRole)> {
    let explicit_accomp: Vec<usize> = score
        .tracks
        .iter()
        .filter(|t| {
            let lower = t.name.to_lowercase();
            t.is_drum
                || lower.contains("伴奏")
                || lower.contains("左手")
                || lower.contains("left")
                || lower.contains("bass")
                || lower.contains("drum")
                || lower.contains("perc")
                || lower.contains("accomp")
        })
        .map(|t| t.index)
        .collect();

    let has_non_accomp_track = score
        .tracks
        .iter()
        .any(|t| t.note_count > 0 && !explicit_accomp.contains(&t.index));

    // Only use pure track-level split when there are exactly 2 melodic tracks (e.g. RH + LH piano)
    let non_drum_tracks = score.tracks.iter().filter(|t| t.note_count > 0 && !t.is_drum).count();
    if !explicit_accomp.is_empty() && has_non_accomp_track && non_drum_tracks == 2 {
        let mut res = Vec::with_capacity(notes.len());
        for &n in notes {
            let role = if n.channel == DRUM_CHANNEL || explicit_accomp.contains(&n.track) {
                NoteRole::Accompaniment
            } else {
                NoteRole::Melody
            };
            res.push((n, role));
        }
        return res;
    }

    let mut sorted = notes.to_vec();
    sorted.sort_by_key(|n| (n.start, std::cmp::Reverse(n.pitch)));

    let same_time = (tpb / 24).max(1);
    let held_thresh = (tpb / 6).max(1);
    let mut result: Vec<(Note, NoteRole)> = Vec::with_capacity(sorted.len());

    let mut prev_melody_pitch: Option<f32> = None;
    let mut active_melody_end: u64 = 0;
    let mut active_melody_pitch: u8 = 0;

    let mut i = 0;
    while i < sorted.len() {
        let onset = sorted[i].start;
        let onset_ms = score.tick_to_ms(onset);
        let mut j = i;
        while j < sorted.len()
            && (sorted[j].start <= onset + same_time || (score.tick_to_ms(sorted[j].start) - onset_ms).abs() <= 25.0)
        {
            j += 1;
        }
        let slice = &sorted[i..j];

        // Find best melodic candidate (excluding drums and bass instruments)
        let mut best_idx: Option<usize> = None;
        let mut best_score = f32::NEG_INFINITY;
        for (k, n) in slice.iter().enumerate() {
            if n.channel == DRUM_CHANNEL || explicit_accomp.contains(&n.track) || (32..=39).contains(&n.program) {
                continue;
            }
            let pitch_f = f32::from(n.pitch);
            let height_score = pitch_f * 1.1;
            // Penalize sustained string ensembles / synth pads so lead vocal/piano wins
            let inst_bias = if (48..=51).contains(&n.program) || (88..=95).contains(&n.program) {
                -10.0
            } else if n.program <= 7 || (52..=55).contains(&n.program) || (72..=87).contains(&n.program) {
                4.0
            } else {
                0.0
            };
            let continuity = match prev_melody_pitch {
                Some(prev) => {
                    let dist = (pitch_f - prev).abs();
                    if dist <= 7.0 {
                        8.0 - dist * 0.6
                    } else if dist <= 14.0 {
                        -dist * 0.5
                    } else {
                        -dist * 1.4
                    }
                }
                None => 0.0,
            };
            let vel_bonus = f32::from(n.velocity) * 0.06;
            let total = height_score + inst_bias + continuity + vel_bonus;
            if total > best_score {
                best_score = total;
                best_idx = Some(k);
            }
        }

        let chosen = best_idx.and_then(|idx| {
            let top = slice[idx];
            let covered = active_melody_end > onset + held_thresh && active_melody_pitch > top.pitch + 2;
            if covered {
                None
            } else {
                Some(idx)
            }
        });

        // Right-hand chord preservation for single-track/unsplit scores:
        // keep up to 2 simultaneous lower chord tones within a playable right-hand span
        // (<= 10 semitones below melody, >= C4, within ±25ms onset, same track, non-bass/non-drum).
        let mut rh_chord_indices: Vec<usize> = Vec::new();
        if let Some(top_idx) = chosen {
            let top = slice[top_idx];
            let top_ms = score.tick_to_ms(top.start);
            let mut candidates: Vec<(usize, u8)> = slice
                .iter()
                .enumerate()
                .filter(|&(k, n)| {
                    k != top_idx
                        && n.track == top.track
                        && n.channel != DRUM_CHANNEL
                        && !explicit_accomp.contains(&n.track)
                        && !(32..=39).contains(&n.program)
                        && n.pitch >= 60
                        && n.pitch < top.pitch
                        && (top.pitch - n.pitch) <= 10
                        && (score.tick_to_ms(n.start) - top_ms).abs() <= 25.0
                })
                .map(|(k, n)| (k, n.pitch))
                .collect();
            // Prefer the highest chord tones (closest to melody) and cap at dyad/triad (max 2 extra notes)
            candidates.sort_by_key(|a| std::cmp::Reverse(a.1));
            for (k, _) in candidates.into_iter().take(2) {
                rh_chord_indices.push(k);
            }
        }

        for (k, &n) in slice.iter().enumerate() {
            let role = if chosen == Some(k) {
                prev_melody_pitch = Some(f32::from(n.pitch));
                active_melody_end = n.end;
                active_melody_pitch = n.pitch;
                NoteRole::Melody
            } else if rh_chord_indices.contains(&k) {
                NoteRole::Melody
            } else {
                NoteRole::Accompaniment
            };
            result.push((n, role));
        }

        i = j;
    }

    result
}

/// Duration-weighted Krumhansl-Schmuckler key-aware shift to C major / A minor for 21-key mode.
fn best_shift_weighted(weighted_pitches: &[(u8, u64)]) -> i32 {
    if weighted_pitches.is_empty() {
        return 0;
    }
    let mut pc_hist = [0.0f64; 12];
    for &(p, dur) in weighted_pitches {
        pc_hist[(p % 12) as usize] += (dur as f64).sqrt();
    }

    (-6..=5)
        .min_by(|&a, &b| {
            let score = |s: i32| -> (f64, i32) {
                let mut black_weight = 0.0;
                let mut maj_corr = 0.0;
                let mut min_corr = 0.0;
                for (pc, &w) in pc_hist.iter().enumerate() {
                    let shifted = (pc as i32 + s).rem_euclid(12) as usize;
                    if is_black(shifted as u8) {
                        black_weight += w;
                    }
                    maj_corr += w * MAJOR_PROFILE[shifted];
                    let minor_idx = (shifted + 3) % 12;
                    min_corr += w * MINOR_PROFILE[minor_idx];
                }
                let key_fit = maj_corr.max(min_corr);
                (black_weight * 100.0 - key_fit * 0.25, s.abs())
            };
            let sa = score(a);
            let sb = score(b);
            sa.0.total_cmp(&sb.0).then_with(|| sa.1.cmp(&sb.1))
        })
        .unwrap_or(0)
}

// ==================== LEGACY STEP MAPPER (BACKWARD COMPAT) ====================

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum Mode {
    #[default]
    Melody,
    Chords,
}

impl Mode {
    pub fn as_str(self) -> &'static str {
        match self {
            Mode::Melody => "melody",
            Mode::Chords => "chords",
        }
    }

    pub fn from_name(name: &str) -> Mode {
        match name {
            "chords" => Mode::Chords,
            _ => Mode::Melody,
        }
    }
}

#[derive(Debug, Clone, Default)]
pub struct Options {
    pub mode: Mode,
    pub tracks: Option<Vec<usize>>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Step {
    pub keys: Vec<Key>,
}

#[derive(Debug, Clone, Default)]
pub struct Mapped {
    pub steps: Vec<Step>,
    pub transpose: i32,
    pub snapped: usize,
    pub folded: usize,
}

pub const MAX_CHORD: usize = 3;

pub fn map(score: &Score, options: &Options) -> Mapped {
    let notes: Vec<Note> = score
        .notes
        .iter()
        .filter(|n| n.channel != DRUM_CHANNEL && options.tracks.as_ref().is_none_or(|t| t.contains(&n.track)))
        .copied()
        .collect();
    let tpb = u64::from(score.ticks_per_beat.max(1));
    let groups = pick(&notes, options.mode, tpb);
    if groups.is_empty() {
        return Mapped::default();
    }

    let all: Vec<u8> = groups.iter().flatten().copied().collect();
    let last = *groups.last().and_then(|g| g.last()).expect("groups is not empty");
    let shift = best_shift(&all, last);
    let octave = best_octave(&all, shift);
    let transpose = shift + octave * 12;

    let mut mapped = Mapped {
        transpose,
        ..Mapped::default()
    };
    let mut prev_top: Option<u8> = None;
    for group in groups {
        let mut keys: Vec<Key> = Vec::with_capacity(group.len());
        for &pitch in &group {
            let mut p = i32::from(pitch) + transpose;
            if !(i32::from(LOWEST)..=i32::from(HIGHEST)).contains(&p) {
                mapped.folded += 1;
                while p < i32::from(LOWEST) {
                    p += 12;
                }
                while p > i32::from(HIGHEST) {
                    p -= 12;
                }
            }
            let mut p = p as u8;
            if is_black(p) {
                mapped.snapped += 1;
                p = if prev_top == Some(p - 1) && p < HIGHEST {
                    p + 1
                } else {
                    p - 1
                };
            }
            let key = Key::from_pitch(p).expect("white key in range");
            if !keys.contains(&key) {
                keys.push(key);
            }
        }
        keys.sort();
        prev_top = keys.last().map(|k| k.pitch());
        mapped.steps.push(Step { keys });
    }
    mapped
}

fn pick(notes: &[Note], mode: Mode, tpb: u64) -> Vec<Vec<u8>> {
    let mut notes = notes.to_vec();
    notes.sort_by_key(|n| (n.start, std::cmp::Reverse(n.pitch)));
    let same_time = (tpb / 24).max(1);
    let held = (tpb / 8).max(1);

    let mut groups: Vec<Vec<u8>> = Vec::new();
    let mut i = 0;
    while i < notes.len() {
        let onset = notes[i].start;
        let mut j = i;
        while j < notes.len() && notes[j].start <= onset + same_time {
            j += 1;
        }
        let mut pitches: Vec<u8> = notes[i..j].iter().map(|n| n.pitch).collect();
        pitches.sort_unstable_by(|a, b| b.cmp(a));
        pitches.dedup();
        match mode {
            Mode::Melody => {
                let top = pitches[0];
                let covered = notes[..i].iter().any(|n| n.end > onset + held && n.pitch > top);
                if !covered {
                    groups.push(vec![top]);
                }
            }
            Mode::Chords => {
                if pitches.len() > MAX_CHORD {
                    let low = *pitches.last().unwrap();
                    pitches.truncate(MAX_CHORD - 1);
                    pitches.push(low);
                }
                groups.push(pitches);
            }
        }
        i = j;
    }
    groups
}

fn best_shift(pitches: &[u8], last: u8) -> i32 {
    (-6..=5)
        .min_by_key(|&s: &i32| {
            let black = pitches
                .iter()
                .filter(|&&p| is_black((i32::from(p) + s).rem_euclid(128) as u8))
                .count();
            let home = match (i32::from(last) + s).rem_euclid(12) {
                0 => 0,
                9 => 1,
                _ => 2,
            };
            (black, home, s.abs())
        })
        .unwrap_or(0)
}

fn best_octave(pitches: &[u8], shift: i32) -> i32 {
    let mut sorted: Vec<i32> = pitches.iter().map(|&p| i32::from(p) + shift).collect();
    sorted.sort_unstable();
    let median = sorted[sorted.len() / 2];
    (-5..=5)
        .min_by_key(|&o: &i32| {
            let outside = sorted
                .iter()
                .filter(|&&p| !(i32::from(LOWEST)..=i32::from(HIGHEST)).contains(&(p + o * 12)))
                .count();
            let off_centre = (median + o * 12 - 66).abs();
            (outside, off_centre)
        })
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn n(start: u64, end: u64, pitch: u8) -> Note {
        Note {
            start,
            end,
            pitch,
            track: 0,
            velocity: 90,
            channel: 0,
            program: 0,
        }
    }

    fn score(notes: Vec<Note>) -> Score {
        Score {
            notes,
            tracks: vec![],
            ticks_per_beat: 480,
            tempo_map: vec![TempoEvent {
                tick: 0,
                us_per_beat: 500_000,
            }],
            beats_per_bar: 4,
            beat_denominator: 4,
            pedal_events: Vec::new(),
        }
    }

    #[test]
    fn timeline_preserves_black_keys_in_chromatic36() {
        let notes = vec![
            n(0, 240, 76),
            n(240, 480, 75),
            n(480, 720, 76),
            n(720, 960, 75),
            n(960, 1200, 76),
        ];
        let mapped = map_timeline(
            &score(notes),
            &TimelineOptions {
                layout: KeyLayout::Chromatic36,
                tracks: None,
                keep_original_key: true,
            },
        );
        assert_eq!(mapped.snapped, 0);
        assert!(mapped.uses_black_keys);
        let mel: Vec<_> = mapped.notes.iter().filter(|n| n.role == NoteRole::Melody).collect();
        assert_eq!(mel[1].pitch, 75);
        assert_eq!(mel[1].sound_pitch, 75);
    }

    #[test]
    fn white21_keeps_authentic_88key_sound_pitch_for_accompaniment() {
        // Deep bass C2 (36) + melody C5 (72) + F#4 (66)
        let notes = vec![n(0, 960, 36), n(0, 480, 72), n(480, 960, 66)];
        let mapped = map_timeline(&score(notes), &TimelineOptions::default());
        let bass = mapped.notes.iter().find(|x| x.original_pitch == 36).unwrap();
        // Bass sound_pitch stays in deep bass register (not folded up into 48..=83!)
        assert!(bass.sound_pitch < 48, "bass got folded: {}", bass.sound_pitch);
    }

    #[test]
    fn drums_never_become_melody_and_never_transpose() {
        let mut drum = n(0, 120, 36);
        drum.channel = DRUM_CHANNEL;
        let mel = n(0, 480, 67);
        let mapped = map_timeline(&score(vec![drum, mel]), &TimelineOptions::default());
        let d = mapped.notes.iter().find(|x| x.is_drum).unwrap();
        assert_eq!(d.role, NoteRole::Accompaniment);
        assert_eq!(d.sound_pitch, 36);
    }

    #[test]
    fn flow_lanes_follow_ascending_contour_and_populate_harmony() {
        // C major ascending melody (solo, no accompaniment)
        let pitches = [60, 62, 64, 65, 67, 69, 71, 72];
        let notes: Vec<Note> = pitches
            .iter()
            .enumerate()
            .map(|(i, &p)| n(i as u64 * 480, (i as u64 + 1) * 480, p))
            .collect();
        let mapped = map_timeline(
            &score(notes),
            &TimelineOptions {
                layout: KeyLayout::Flow8,
                tracks: None,
                keep_original_key: true,
            },
        );
        // Auto-synthesized accompaniment for solo melody
        assert!(mapped.notes.iter().any(|x| x.role == NoteRole::Accompaniment));
        let mel: Vec<_> = mapped.notes.iter().filter(|x| x.role == NoteRole::Melody).collect();
        assert_eq!(mel.len(), 8);
        // Every melody note gets a valid 0..=7 flow_lane and consonant harmony_pitches
        assert!(mel.iter().all(|x| x.flow_lane <= 7));
        assert!(mel.iter().all(|x| !x.harmony_pitches.is_empty()));
        // Ascending melody moves rightward smoothly
        assert!(mel[1].flow_lane > mel[0].flow_lane);
        assert!(mel[2].flow_lane > mel[1].flow_lane);
    }

    #[test]
    fn smart_harmony_skips_fast_passing_notes_and_voice_leads_smoothly() {
        // 4/4 at 120 BPM (480 ticks = 500ms, 144 ticks = 150ms)
        let notes = vec![
            n(0, 480, 72),     // Beat 1 (strong, 500ms): C5 -> harmonize
            n(480, 624, 74),   // Off-beat passing (150ms): D5 -> solo
            n(624, 768, 76),   // Off-beat passing (150ms): E5 -> solo
            n(768, 912, 77),   // Off-beat passing (150ms): F5 -> solo
            n(960, 1920, 79),  // Beat 3 (strong, 1000ms): G5 -> harmonize
            n(1920, 2880, 77), // Bar 2 Beat 1 (strong, 1000ms): F5 -> harmonize
            n(2880, 3840, 76), // Bar 2 Beat 3 (strong, 1000ms): E5 -> harmonize
        ];
        let mapped = map_timeline(
            &score(notes),
            &TimelineOptions {
                layout: KeyLayout::Chromatic36,
                tracks: None,
                keep_original_key: true,
            },
        );
        let mel: Vec<_> = mapped.notes.iter().filter(|x| x.role == NoteRole::Melody).collect();
        assert_eq!(mel.len(), 7);

        // Fast off-beat passing notes must remain clean solo notes
        assert!(mel[1].harmony_pitches.is_empty(), "passing D5 should be solo");
        assert!(mel[2].harmony_pitches.is_empty(), "passing E5 should be solo");
        assert!(mel[3].harmony_pitches.is_empty(), "passing F5 should be solo");

        // Strong / sustained notes must be harmonized
        assert!(
            !mel[0].harmony_pitches.is_empty(),
            "strong beat 1 C5 should be harmonized"
        );
        assert!(
            !mel[4].harmony_pitches.is_empty(),
            "strong beat 3 G5 should be harmonized"
        );
        assert!(
            !mel[5].harmony_pitches.is_empty(),
            "bar 2 beat 1 F5 should be harmonized"
        );
        assert!(
            !mel[6].harmony_pitches.is_empty(),
            "bar 2 beat 3 E5 should be harmonized"
        );

        // Smooth voice leading: consecutive harmony pitches move by small intervals
        let harm_line: Vec<u8> = [0, 4, 5, 6].iter().map(|&i| mel[i].harmony_pitches[0]).collect();
        for w in harm_line.windows(2) {
            let jump = (i32::from(w[1]) - i32::from(w[0])).abs();
            assert!(
                jump <= 5,
                "voice leading jump too large between {:?} -> {:?} ({} semitones)",
                w[0],
                w[1],
                jump
            );
        }
    }

    #[test]
    fn auto_accompaniment_uses_open_1_5_10_smooth_bass_and_varied_velocities() {
        // 4/4 lyrical ballad at 84 BPM (us_per_beat = 714_286)
        // Outlines I (C) -> V (G) -> vi (Am) -> IV (F)
        let melody_bars: &[[u8; 4]] = &[
            [72, 76, 79, 76], // C major
            [71, 74, 79, 74], // G major (V)
            [69, 72, 76, 72], // A minor (vi)
            [65, 69, 72, 69], // F major (IV)
        ];
        let mut notes = Vec::new();
        for (bar, pitches) in melody_bars.iter().enumerate() {
            for (beat, &p) in pitches.iter().enumerate() {
                let start = (bar * 4 + beat) as u64 * 480;
                notes.push(n(start, start + 460, p));
            }
        }
        let mut ballad = score(notes.clone());
        ballad.tempo_map[0].us_per_beat = 714_286; // ~84 BPM

        let mapped = map_timeline(
            &ballad,
            &TimelineOptions {
                layout: KeyLayout::Chromatic36,
                tracks: None,
                keep_original_key: true,
            },
        );
        let accomp: Vec<_> = mapped
            .notes
            .iter()
            .filter(|x| x.role == NoteRole::Accompaniment)
            .collect();
        assert!(
            accomp.len() >= 12,
            "expected flowing 4-bar accompaniment, got {}",
            accomp.len()
        );

        // Check open 1-5-10 voicing in bar 0 (beats 0, 1, 2, 3): 10th is at least 15 semitones above root
        let bar0: Vec<_> = accomp.iter().filter(|x| x.beat < 3.9).collect();
        assert!(bar0.len() >= 4, "bar 0 should have 4 flowing arpeggio notes");
        let p1 = bar0[0].sound_pitch;
        let p5 = bar0[1].sound_pitch;
        let p10 = bar0[2].sound_pitch;
        assert!(
            p5 > p1 && p10 > p5,
            "expected ascending 1-5-10 arpeggio: {p1}, {p5}, {p10}"
        );
        assert!(
            p10 - p1 >= 15,
            "expected open 10th voicing (>= 15 semitones), got {} ({p1} -> {p10})",
            p10 - p1
        );

        // Varied dynamic curve (not flat 60/52/50)
        let mut vels: Vec<u8> = bar0.iter().map(|x| x.velocity).collect();
        assert!(
            bar0[0].velocity > bar0[1].velocity,
            "beat 1 should be warmer than beat 2"
        );
        assert!(
            bar0[2].velocity > bar0[3].velocity,
            "beat 3 lift should be stronger than delicate beat 4"
        );
        vels.sort_unstable();
        vels.dedup();
        assert!(vels.len() >= 4, "expected varied dynamic curve, got {:?}", vels);

        // Smooth bass line across bar downbeats (no huge jumps)
        let downbeat_basses: Vec<u8> = (0..4)
            .filter_map(|bar| {
                let target = (bar * 4) as f64;
                accomp
                    .iter()
                    .find(|x| (x.beat - target).abs() < 0.05)
                    .map(|x| x.sound_pitch)
            })
            .collect();
        assert_eq!(downbeat_basses.len(), 4);
        for w in downbeat_basses.windows(2) {
            let jump = (i32::from(w[1]) - i32::from(w[0])).abs();
            assert!(
                jump <= 5,
                "bass jumped too far: {:?} ({jump} semitones)",
                downbeat_basses
            );
        }

        // 3/4 waltz pattern: oom-pah-pah (1 bass on beat 1, 2-note chords on beats 2 & 3)
        let mut waltz = score(notes);
        waltz.beats_per_bar = 3;
        waltz.tempo_map[0].us_per_beat = 625_000; // 96 BPM
        let mapped_waltz = map_timeline(
            &waltz,
            &TimelineOptions {
                layout: KeyLayout::Chromatic36,
                tracks: None,
                keep_original_key: true,
            },
        );
        let waltz_bar0: Vec<_> = mapped_waltz
            .notes
            .iter()
            .filter(|x| x.role == NoteRole::Accompaniment && x.beat < 2.9)
            .collect();
        assert_eq!(
            waltz_bar0.len(),
            5,
            "3/4 waltz bar should have 1 bass + 2 + 2 chord notes"
        );
        assert!(waltz_bar0[0].velocity > waltz_bar0[1].velocity);
        assert!(waltz_bar0[1].velocity > waltz_bar0[3].velocity);
    }

    #[test]
    fn right_hand_chord_preservation_keeps_playable_triad_and_separates_bass() {
        // Single-track unsplit score:
        // Beat 0: LH bass C3 (48) + RH C major triad C4 (60), E4 (64), G4 (67)
        // Beat 1: Wide interval C4 (60) + D5 (74) (14 semitones > 10 -> C4 stays Accompaniment)
        let notes = vec![
            n(0, 480, 48),
            n(0, 480, 60),
            n(0, 480, 64),
            n(0, 480, 67),
            n(480, 960, 60),
            n(480, 960, 74),
        ];
        let mapped = map_timeline(
            &score(notes),
            &TimelineOptions {
                layout: KeyLayout::Chromatic36,
                tracks: None,
                keep_original_key: true,
            },
        );

        let beat0: Vec<_> = mapped.notes.iter().filter(|x| x.time_ms < 50.0).collect();
        let beat0_mel: Vec<u8> = beat0
            .iter()
            .filter(|x| x.role == NoteRole::Melody)
            .map(|x| x.original_pitch)
            .collect();
        let beat0_acc: Vec<u8> = beat0
            .iter()
            .filter(|x| x.role == NoteRole::Accompaniment)
            .map(|x| x.original_pitch)
            .collect();
        assert_eq!(beat0_mel, vec![60, 64, 67], "RH triad should be preserved as Melody");
        assert_eq!(beat0_acc, vec![48], "LH bass C3 should remain Accompaniment");

        let beat1: Vec<_> = mapped
            .notes
            .iter()
            .filter(|x| (x.time_ms - 500.0).abs() < 50.0)
            .collect();
        let beat1_mel: Vec<u8> = beat1
            .iter()
            .filter(|x| x.role == NoteRole::Melody)
            .map(|x| x.original_pitch)
            .collect();
        let beat1_acc: Vec<u8> = beat1
            .iter()
            .filter(|x| x.role == NoteRole::Accompaniment)
            .map(|x| x.original_pitch)
            .collect();
        assert_eq!(beat1_mel, vec![74]);
        assert_eq!(
            beat1_acc,
            vec![60],
            "wide interval (>10 semitones) should stay Accompaniment"
        );
    }

    #[test]
    fn white_chord_targets_are_unique_without_changing_sound_or_later_repeats() {
        let input = score(vec![n(0, 480, 60), n(0, 480, 61), n(0, 480, 62)]);
        for layout in [KeyLayout::White21, KeyLayout::Chromatic36, KeyLayout::Flow8] {
            let mapped = map_timeline(
                &input,
                &TimelineOptions {
                    layout,
                    ..Default::default()
                },
            );
            let melody: Vec<_> = mapped.notes.iter().filter(|n| n.role == NoteRole::Melody).collect();
            assert_eq!(melody.len(), 3);
            let mut keys = Vec::new();
            for n in melody {
                let key = if layout == KeyLayout::Flow8 {
                    n.flow_lane
                } else {
                    n.pitch
                };
                assert!(!keys.contains(&key));
                keys.push(key);
                if layout == KeyLayout::White21 {
                    assert!(!is_black(key));
                    assert_eq!(
                        (i32::from(n.sound_pitch) - i32::from(n.original_pitch) - mapped.transpose).rem_euclid(12),
                        0
                    );
                } else {
                    assert_eq!(n.sound_pitch, n.original_pitch);
                }
            }
        }
        let repeated = score(vec![n(0, 120, 60), n(120, 240, 60)]);
        let mapped = map_timeline(&repeated, &TimelineOptions::default());
        assert_eq!(mapped.notes[0].pitch, mapped.notes[1].pitch);
    }

    #[test]
    fn smart_harmony_avoids_played_chord_tones_and_their_neighbors() {
        for middle in [63, 64, 65] {
            let input = score(vec![n(0, 480, 60), n(12, 480, middle), n(0, 480, 67)]);
            let mapped = map_timeline(
                &input,
                &TimelineOptions {
                    layout: KeyLayout::Chromatic36,
                    ..Default::default()
                },
            );
            let top = mapped.notes.iter().find(|n| n.sound_pitch == 67).unwrap();
            assert!(top.harmony_pitches.contains(&55));
            for &h in &top.harmony_pitches {
                assert!([60, middle, 67].iter().all(|&p| h.abs_diff(p) > 1));
            }
        }
    }

    #[test]
    fn far_away_last_note_does_not_blow_up_chord_slots() {
        // A score built outside the MIDI parser (no length check) with one note ~1e9 beats in.
        let input = score(vec![
            n(0, 480, 72),
            n(480, 960, 76),
            n(960, 1440, 74),
            n(1440, 1920, 72),
            n(480_000_000_000, 480_000_000_480, 79),
        ]);
        let started = std::time::Instant::now();
        let mapped = map_timeline(&input, &TimelineOptions::default());
        let (chords, _) = estimate_chord_progression(&mapped.notes, 0, false, &input);
        assert_eq!(chords.len(), MAX_CHORD_SLOTS);
        assert!(mapped.beat_events.len() <= MAX_BEAT_EVENTS);
        assert!(started.elapsed() < std::time::Duration::from_secs(5));
    }

    #[test]
    fn accompaniment_and_chord_windows_follow_tempo_changes_and_slow_beats() {
        let mut input = score((0..8).map(|i| n(i * 480, i * 480 + 400, 72)).collect());
        input.tempo_map.push(TempoEvent {
            tick: 720,
            us_per_beat: 2_000_000,
        });
        for initial in [500_000, 2_000_000] {
            input.tempo_map[0].us_per_beat = initial;
            let mapped = map_timeline(&input, &TimelineOptions::default());
            let (chords, width) = estimate_chord_progression(&mapped.notes, 0, false, &input);
            assert_eq!((chords.len(), width), (4, 2.0));
            for beat in 0..8 {
                let note = mapped
                    .notes
                    .iter()
                    .find(|n| n.role == NoteRole::Accompaniment && n.beat == beat as f64)
                    .unwrap();
                assert_eq!(note.time_ms, input.tick_to_ms(beat * 480));
                assert!(note.time_ms + note.duration_ms <= mapped.total_ms);
            }
            if initial == 500_000 {
                let bass = mapped.notes.iter().find(|n| n.role == NoteRole::Accompaniment).unwrap();
                assert_eq!(bass.duration_ms, 1150.0); // 1.5 fast beats + 0.2 slow beats
            }
        }
    }

    #[test]
    fn midi_meter_drives_accompaniment_and_chord_boundaries() {
        for (num, power, step, slots) in [(6u8, 3u8, 240u64, 2), (5, 2, 480, 1)] {
            let notes: Vec<_> = (0..u64::from(num) * 2)
                .map(|i| n(i * step, (i + 1) * step, 72))
                .collect();
            let bytes = write_midi(&notes, 480);
            let mut smf = midly::Smf::parse(&bytes).unwrap();
            smf.tracks[0].insert(
                0,
                midly::TrackEvent {
                    delta: 0.into(),
                    kind: midly::TrackEventKind::Meta(midly::MetaMessage::TimeSignature(num, power, 24, 8)),
                },
            );
            let mut encoded = Vec::new();
            smf.write_std(&mut encoded).unwrap();
            let input = parse_midi(&encoded).unwrap();
            assert_eq!((input.beats_per_bar, input.beat_denominator), (num, 1 << power));
            let mapped = map_timeline(&input, &TimelineOptions::default());
            let acc: Vec<_> = mapped
                .notes
                .iter()
                .filter(|n| n.role == NoteRole::Accompaniment)
                .collect();
            assert_eq!(acc.len(), notes.len());
            for (a, n) in acc.iter().zip(notes) {
                assert_eq!(a.time_ms, input.tick_to_ms(n.start));
            }
            assert_eq!(acc[usize::from(num)].velocity, 66);
            let (chords, _) = estimate_chord_progression(&mapped.notes, 0, false, &input);
            assert_eq!(chords.len(), slots * 2);
            if num == 6 {
                assert!(is_strong_metric_beat(1.5, &input));
                assert!(!is_strong_metric_beat(2.0, &input));
                assert_eq!(acc[3].velocity, 58);
            }
        }
    }

    #[test]
    fn beat_events_handle_6_8_compound_meter_at_120_bpm() {
        // 2 measures of 6/8 at 120 BPM (quarter-note us_per_beat = 500_000 -> eighth = 250ms, bar = 1500ms)
        let notes: Vec<_> = (0..12).map(|i| n(i * 240, (i + 1) * 240, 72)).collect();
        let mut input = score(notes);
        input.beats_per_bar = 6;
        input.beat_denominator = 8;

        let mapped = map_timeline(&input, &TimelineOptions::default());
        assert!(mapped.beat_events.len() >= 13);
        let first_bar = &mapped.beat_events[..6];
        let times: Vec<f64> = first_bar.iter().map(|b| b.time_ms).collect();
        assert_eq!(times, vec![0.0, 250.0, 500.0, 750.0, 1000.0, 1250.0]);
        let accents: Vec<BeatAccent> = first_bar.iter().map(|b| b.accent).collect();
        assert_eq!(
            accents,
            vec![
                BeatAccent::Strong,
                BeatAccent::Weak,
                BeatAccent::Weak,
                BeatAccent::Medium,
                BeatAccent::Weak,
                BeatAccent::Weak,
            ]
        );
        assert!(first_bar
            .iter()
            .enumerate()
            .all(|(i, b)| b.bar_index == 0 && b.beat_in_bar == i as u8));

        // Second measure starts at 1500ms (measure duration = 1500ms), 4th eighth note at 2250ms is Medium.
        let bar2_start = &mapped.beat_events[6];
        assert_eq!(bar2_start.time_ms, 1500.0);
        assert_eq!(bar2_start.bar_index, 1);
        assert_eq!(bar2_start.beat_in_bar, 0);
        assert_eq!(bar2_start.accent, BeatAccent::Strong);
        assert_eq!(bar2_start.time_ms - mapped.beat_events[0].time_ms, 1500.0);
        assert_eq!(mapped.beat_events[9].time_ms, 2250.0);
        assert_eq!(mapped.beat_events[9].accent, BeatAccent::Medium);

        // Beat events align with synthesized accompaniment onsets.
        let acc: Vec<_> = mapped
            .notes
            .iter()
            .filter(|note| note.role == NoteRole::Accompaniment)
            .collect();
        assert_eq!(acc.len(), 12);
        for (a, b) in acc.iter().zip(&mapped.beat_events[..12]) {
            assert_eq!(a.time_ms, b.time_ms);
        }
    }

    #[test]
    fn beat_events_handle_5_4_and_simple_meters() {
        // 2 measures of 5/4 at 120 BPM (quarter = 500ms, bar = 2500ms)
        let notes: Vec<_> = (0..10).map(|i| n(i * 480, (i + 1) * 480, 72)).collect();
        let mut input = score(notes);
        input.beats_per_bar = 5;
        input.beat_denominator = 4;

        let mapped = map_timeline(&input, &TimelineOptions::default());
        assert!(mapped.beat_events.len() >= 10);
        let first_10: Vec<_> = mapped.beat_events[..10]
            .iter()
            .map(|b| (b.time_ms, b.bar_index, b.beat_in_bar, b.accent))
            .collect();
        assert_eq!(
            first_10,
            vec![
                (0.0, 0, 0, BeatAccent::Strong),
                (500.0, 0, 1, BeatAccent::Weak),
                (1000.0, 0, 2, BeatAccent::Weak),
                (1500.0, 0, 3, BeatAccent::Weak),
                (2000.0, 0, 4, BeatAccent::Weak),
                (2500.0, 1, 0, BeatAccent::Strong),
                (3000.0, 1, 1, BeatAccent::Weak),
                (3500.0, 1, 2, BeatAccent::Weak),
                (4000.0, 1, 3, BeatAccent::Weak),
                (4500.0, 1, 4, BeatAccent::Weak),
            ]
        );
        assert_eq!(mapped.beat_events[5].time_ms - mapped.beat_events[0].time_ms, 2500.0);

        // Verify 3/4 (beat 0 Strong, others Weak) and 4/4 (beat 0 Strong, beat 2 Medium).
        let mut waltz = score(vec![n(0, 480, 60)]);
        waltz.beats_per_bar = 3;
        waltz.beat_denominator = 4;
        let waltz_beats = map_timeline(&waltz, &TimelineOptions::default()).beat_events;
        assert_eq!(
            waltz_beats.iter().take(3).map(|b| b.accent).collect::<Vec<_>>(),
            vec![BeatAccent::Strong, BeatAccent::Weak, BeatAccent::Weak]
        );

        let common_beats = map_timeline(&score(vec![n(0, 480, 60)]), &TimelineOptions::default()).beat_events;
        assert_eq!(
            common_beats.iter().take(4).map(|b| b.accent).collect::<Vec<_>>(),
            vec![
                BeatAccent::Strong,
                BeatAccent::Weak,
                BeatAccent::Medium,
                BeatAccent::Weak
            ]
        );

        // Verify 9/8 compound triple (strong on 0, medium on 3 and 6).
        let mut nine_eight = score(vec![n(0, 240, 60)]);
        nine_eight.beats_per_bar = 9;
        nine_eight.beat_denominator = 8;
        let nine_beats = generate_beat_events(&nine_eight, 2250.0);
        assert_eq!(nine_beats.len(), 9);
        assert_eq!(
            nine_beats.iter().map(|b| b.accent).collect::<Vec<_>>(),
            vec![
                BeatAccent::Strong,
                BeatAccent::Weak,
                BeatAccent::Weak,
                BeatAccent::Medium,
                BeatAccent::Weak,
                BeatAccent::Weak,
                BeatAccent::Medium,
                BeatAccent::Weak,
                BeatAccent::Weak,
            ]
        );
    }

    #[test]
    fn beat_events_follow_tempo_change_and_align_with_accompaniment() {
        // 4/4, 2 bars: 120 BPM (500ms/beat) on bar 1, switching to 60 BPM (1000ms/beat) at bar 2 (tick 1920).
        let notes: Vec<_> = (0..8).map(|i| n(i * 480, i * 480 + 400, 72)).collect();
        let mut input = score(notes);
        input.tempo_map.push(TempoEvent {
            tick: 1920,
            us_per_beat: 1_000_000,
        });

        let mapped = map_timeline(&input, &TimelineOptions::default());
        let expected_times = [0.0, 500.0, 1000.0, 1500.0, 2000.0, 3000.0, 4000.0, 5000.0];
        for (beat, &expected_ms) in expected_times.iter().enumerate() {
            let ev = &mapped.beat_events[beat];
            assert_eq!(ev.time_ms, expected_ms, "beat {beat} timestamp mismatch");
            assert_eq!(ev.bar_index, beat / 4);
            assert_eq!(ev.beat_in_bar, (beat % 4) as u8);
            let acc = mapped
                .notes
                .iter()
                .find(|note| note.role == NoteRole::Accompaniment && note.beat == beat as f64)
                .unwrap();
            assert_eq!(ev.time_ms, acc.time_ms, "beat {beat} drifted from accompaniment");
        }
        assert_eq!(mapped.beat_events[4].accent, BeatAccent::Strong);

        // Also test a mid-beat tempo change (120 BPM -> 60 BPM at tick 720, beat 1.5).
        let mut mid = score((0..8).map(|i| n(i * 480, i * 480 + 400, 72)).collect());
        mid.tempo_map.push(TempoEvent {
            tick: 720,
            us_per_beat: 1_000_000,
        });
        let mapped_mid = map_timeline(&mid, &TimelineOptions::default());
        let expected_mid = [0.0, 500.0, 1250.0, 2250.0, 3250.0, 4250.0, 5250.0, 6250.0];
        for (beat, &expected_ms) in expected_mid.iter().enumerate() {
            let ev = &mapped_mid.beat_events[beat];
            assert_eq!(ev.time_ms, expected_ms, "mid-beat tempo change beat {beat} mismatch");
            let acc = mapped_mid
                .notes
                .iter()
                .find(|note| note.role == NoteRole::Accompaniment && note.beat == beat as f64)
                .unwrap();
            assert_eq!(
                ev.time_ms, acc.time_ms,
                "mid-beat beat {beat} drifted from accompaniment"
            );
        }
        assert_eq!(mapped_mid.beat_events[4].accent, BeatAccent::Strong);
    }

    #[test]
    fn beat_events_empty_score_and_zero_tempo_guard() {
        let empty = map_timeline(&score(vec![]), &TimelineOptions::default());
        assert!(empty.beat_events.is_empty());

        let mut zero_tempo = score(vec![n(0, 480, 60)]);
        zero_tempo.tempo_map[0].us_per_beat = 0;
        let events = generate_beat_events(&zero_tempo, 2000.0);
        assert_eq!(events.len(), 1);
        assert_eq!(events[0].time_ms, 0.0);
    }
}
