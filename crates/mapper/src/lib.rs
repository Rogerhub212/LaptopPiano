//! LaptopPiano mapper: turns a MIDI or notation [`Score`] into either:
//! - A rich [`TimelineMapped`] with exact millisecond timing, durations, BPM, 21/36-key layout,
//!   88-key authentic `sound_pitch`, GM programs/drums, MIDI sustain pedal events,
//!   and Melody vs. Accompaniment separation (used by LaptopPiano 2.x Tauri Studio).
//! - Legacy step-only [`Mapped`] (kept for backward compatibility).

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
        KeyLayout::Chromatic36 | KeyLayout::Flow8 => 0,
        KeyLayout::White21 => best_shift_weighted(&melody_pitches),
    };
    let octave_shift = if all_pitches_only.is_empty()
        || (matches!(options.layout, KeyLayout::Chromatic36 | KeyLayout::Flow8)
            && options.keep_original_key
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

    let (scale_tonic, scale_is_minor, detected_key) = detect_key(&out_notes);
    let has_accomp = out_notes.iter().any(|n| n.role == NoteRole::Accompaniment);
    if !has_accomp {
        synthesize_solo_accompaniment(
            &mut out_notes,
            scale_tonic,
            scale_is_minor,
            score.initial_bpm(),
            score.beats_per_bar,
        );
        out_notes.sort_by(|a, b| a.time_ms.total_cmp(&b.time_ms).then_with(|| a.pitch.cmp(&b.pitch)));
    }
    populate_smart_harmony(&mut out_notes, scale_tonic, scale_is_minor);
    assign_flow_lanes(&mut out_notes);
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

    TimelineMapped {
        notes: out_notes,
        bpm: score.initial_bpm(),
        beats_per_bar: score.beats_per_bar,
        total_ms: total_ms + 1200.0,
        transpose: melody_transpose,
        snapped,
        folded,
        uses_black_keys,
        tracks: score.tracks.clone(),
        pedal_events,
        has_band_instruments,
        detected_key,
        scale_tonic,
        scale_is_minor,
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

/// Populate consonant diatonic harmony pitches (`[soft_3rd_or_6th, rich_lower_octave]`) for every melody note.
fn populate_smart_harmony(notes: &mut [TimelineNote], tonic: u8, is_minor: bool) {
    let scale = if is_minor { &MINOR_SCALE } else { &MAJOR_SCALE };
    let in_scale = |pitch: u8| -> bool {
        let rel = (pitch + 12 - tonic) % 12;
        scale.contains(&rel)
    };

    // Snapshot accompaniment intervals so we avoid minor-2nd clashes with active chords.
    let accomp_spans: Vec<(f64, f64, u8)> = notes
        .iter()
        .filter(|n| n.role == NoteRole::Accompaniment && !n.is_drum)
        .map(|n| (n.time_ms, n.time_ms + n.duration_ms, n.sound_pitch % 12))
        .collect();

    for n in notes.iter_mut() {
        if n.role != NoteRole::Melody || n.is_drum {
            continue;
        }
        let sp = n.sound_pitch;
        let active_pcs: Vec<u8> = accomp_spans
            .iter()
            .filter(|&&(s, e, _)| s <= n.time_ms + 30.0 && e >= n.time_ms + 10.0)
            .map(|&(_, _, pc)| pc)
            .collect();

        let clashes = |cand: u8| -> bool {
            let cpc = cand % 12;
            active_pcs.iter().any(|&apc| {
                let d = (cpc + 12 - apc) % 12;
                d == 1 || d == 11
            })
        };

        // Preferred consonant intervals below melody: diatonic 3rd (-3/-4), 6th (-8/-9), or 5th (-7).
        let candidates: [i32; 5] = [-3, -4, -8, -9, -7];
        let mut soft_harm: Option<u8> = None;
        for delta in candidates {
            let cand = i32::from(sp) + delta;
            if !(43..=96).contains(&cand) {
                continue;
            }
            let c = cand as u8;
            if in_scale(c) && !clashes(c) {
                soft_harm = Some(c);
                break;
            }
        }
        if soft_harm.is_none() && sp >= 52 {
            // Fallback: gentle diatonic 3rd/4th even if outside strict scale (chromatic passing tone)
            let c = sp - 4;
            if !clashes(c) {
                soft_harm = Some(c);
            }
        }

        let mut harms = Vec::with_capacity(2);
        if let Some(h) = soft_harm {
            harms.push(h);
        }
        // Rich mode second voice: warm lower octave (only when melody is C4 or above so bass stays clear)
        if sp >= 60 {
            let oct = sp - 12;
            if !harms.contains(&oct) {
                harms.push(oct);
            }
        }
        n.harmony_pitches = harms;
    }
}

/// For solo-melody scores with zero accompaniment, generate a gentle broken-chord piano bass per bar.
fn synthesize_solo_accompaniment(
    notes: &mut Vec<TimelineNote>,
    tonic: u8,
    is_minor: bool,
    bpm: f32,
    beats_per_bar: u8,
) {
    let melody: Vec<(f64, u8)> = notes
        .iter()
        .filter(|n| n.role == NoteRole::Melody && !n.is_drum)
        .map(|n| (n.time_ms, n.sound_pitch))
        .collect();
    if melody.len() < 4 {
        return;
    }
    let scale = if is_minor { &MINOR_SCALE } else { &MAJOR_SCALE };
    let beat_ms = 60_000.0 / f64::from(bpm.max(40.0));
    let bar_ms = beat_ms * f64::from(beats_per_bar.max(2));
    let last_ms = melody.last().map(|m| m.0).unwrap_or(0.0);
    let num_bars = ((last_ms / bar_ms).floor() as usize) + 1;

    // Candidate diatonic triads (scale degrees I, IV, V, vi, ii)
    let chord_roots: [usize; 5] = [0, 3, 4, 5, 1];
    let mut generated = Vec::new();

    for bar in 0..num_bars {
        let bar_start = bar as f64 * bar_ms;
        let bar_end = bar_start + bar_ms;
        let bar_pcs: Vec<u8> = melody
            .iter()
            .filter(|&&(t, _)| t >= bar_start - 20.0 && t < bar_end - 20.0)
            .map(|&(_, p)| p % 12)
            .collect();
        if bar_pcs.is_empty() {
            continue;
        }
        // Pick diatonic triad with the most melody-note matches in this bar
        let mut best_deg = 0usize;
        let mut best_hits = 0usize;
        for &deg in &chord_roots {
            let r = (tonic + scale[deg % 7]) % 12;
            let t = (tonic + scale[(deg + 2) % 7]) % 12;
            let f = (tonic + scale[(deg + 4) % 7]) % 12;
            let hits = bar_pcs.iter().filter(|&&pc| pc == r || pc == t || pc == f).count();
            if hits > best_hits {
                best_hits = hits;
                best_deg = deg;
            }
        }

        let root_pc = (tonic + scale[best_deg % 7]) % 12;
        let fifth_pc = (tonic + scale[(best_deg + 4) % 7]) % 12;
        let third_pc = (tonic + scale[(best_deg + 2) % 7]) % 12;
        let root_p = 48 + root_pc; // C3..B3
        let fifth_p = if fifth_pc > root_pc {
            48 + fifth_pc
        } else {
            60 + fifth_pc
        };
        let third_p = if third_pc > root_pc {
            48 + third_pc
        } else {
            60 + third_pc
        };

        // Gentle arpeggio: root on beat 1, fifth on beat 2, third on beat 3 (if 4/4)
        let pattern: &[(f64, u8, u8)] = if beats_per_bar >= 4 {
            &[(0.0, root_p, 60), (1.0, fifth_p, 52), (2.0, third_p, 50)]
        } else {
            &[(0.0, root_p, 60), (1.0, fifth_p, 52)]
        };
        for &(beat_off, pitch, vel) in pattern {
            let t = bar_start + beat_off * beat_ms;
            if t > last_ms + beat_ms {
                break;
            }
            let lane_p = pitch.clamp(LOWEST, HIGHEST);
            generated.push(TimelineNote {
                id: 0,
                time_ms: t,
                duration_ms: (beat_ms * 1.8).min(bar_end - t).max(200.0),
                beat: t / beat_ms,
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
        let mut j = i;
        while j < sorted.len() && sorted[j].start <= onset + same_time {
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

        for (k, &n) in slice.iter().enumerate() {
            let role = if chosen == Some(k) {
                prev_melody_pitch = Some(f32::from(n.pitch));
                active_melody_end = n.end;
                active_melody_pitch = n.pitch;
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
}
