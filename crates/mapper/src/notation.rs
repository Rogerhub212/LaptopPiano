//! Compact musical text notation for built-in songs.
//!
//! Syntax:
//! - Notes: `C4`, `D#5`, `Bb3` (default 1 beat)
//! - Explicit duration in beats: `C4:0.5` (eighth), `G4:2` (half), `A4:1.5` (dotted quarter)
//! - Chords: `C3+G3:2` or `C3+E3+G3:1`
//! - Rests: `R:0.5`, `R:1`, `R:2`
//! - Bar lines `|` are ignored visually.

use crate::{Note, Score, TempoEvent, TrackInfo};

pub const TICKS_PER_BEAT: u32 = 480;

/// Parse one note name like `C4`, `F#5` or `Bb3` to a MIDI pitch (C4 = 60).
pub fn parse_pitch(name: &str) -> Option<u8> {
    let mut chars = name.chars();
    let base: i32 = match chars.next()?.to_ascii_uppercase() {
        'C' => 0,
        'D' => 2,
        'E' => 4,
        'F' => 5,
        'G' => 7,
        'A' => 9,
        'B' => 11,
        _ => return None,
    };
    let rest: String = chars.collect();
    let (accidental, octave) = if let Some(r) = rest.strip_prefix('#') {
        (1, r)
    } else if let Some(r) = rest.strip_prefix('b') {
        (-1, r)
    } else {
        (0, rest.as_str())
    };
    let octave: i32 = octave.parse().ok()?;
    let pitch = (octave + 1) * 12 + base + accidental;
    u8::try_from(pitch).ok().filter(|p| *p < 128)
}

fn parse_voice(text: &str, track: usize, velocity: u8) -> Result<Vec<Note>, String> {
    let mut notes = Vec::new();
    let mut cursor_ticks: u64 = 0;

    for token in text.split_whitespace() {
        if token == "|" {
            continue;
        }
        let (body, beats) = match token.split_once(':') {
            Some((b, d)) => {
                let beats: f64 = d.parse().map_err(|_| format!("看不懂的音符时值：{token}"))?;
                if beats <= 0.0 {
                    return Err(format!("时值必须大于 0：{token}"));
                }
                (b, beats)
            }
            None => (token, 1.0),
        };
        let dur_ticks = ((beats * f64::from(TICKS_PER_BEAT)).round() as u64).max(1);
        if body.eq_ignore_ascii_case("R") || body == "-" {
            cursor_ticks += dur_ticks;
            continue;
        }
        // Leave a tiny articulation gap (5%) so repeated notes breathe naturally.
        let sounding = ((dur_ticks as f64) * 0.94).round().max(1.0) as u64;
        for name in body.split('+') {
            let pitch = parse_pitch(name).ok_or_else(|| format!("看不懂的音名：{name}"))?;
            notes.push(Note {
                start: cursor_ticks,
                end: cursor_ticks + sounding,
                pitch,
                track,
                velocity,
                channel: if track == 0 { 0 } else { 1 },
                program: 0,
            });
        }
        cursor_ticks += dur_ticks;
    }
    Ok(notes)
}

/// Parse a single-voice song (backward-compatible helper).
pub fn parse(text: &str) -> Result<Score, String> {
    parse_song(text, "", 100.0, 4)
}

/// Shape built-in notation velocities with natural musical phrasing:
/// metric accents (downbeats vs off-beats), 4-bar phrase arches, duration weight,
/// and chord voicing (top melody note sings, inner harmony notes sit softly underneath).
fn apply_musical_dynamics(notes: &mut [Note], beats_per_bar: u8) {
    let tpb = f64::from(TICKS_PER_BEAT);
    let bpb = f64::from(beats_per_bar.max(1));
    let bar_ticks = tpb * bpb;
    let phrase_ticks = bar_ticks * 4.0;

    // Group indices by (track, start) so simultaneous chord tones can be voiced properly.
    let mut i = 0;
    while i < notes.len() {
        let start = notes[i].start;
        let track = notes[i].track;
        let mut j = i + 1;
        while j < notes.len() && notes[j].start == start && notes[j].track == track {
            j += 1;
        }

        let pos_in_bar = (start as f64 % bar_ticks) / tpb;
        let beat_frac = pos_in_bar.fract();
        let metric_delta: f64 = if pos_in_bar < 0.05 {
            if track == 0 {
                8.0
            } else {
                6.0
            }
        } else if (beats_per_bar == 4 && (pos_in_bar - 2.0).abs() < 0.05)
            || (beats_per_bar == 6 && (pos_in_bar - 3.0).abs() < 0.05)
        {
            if track == 0 {
                3.0
            } else {
                2.0
            }
        } else if beat_frac > 0.15 && beat_frac < 0.85 {
            if track == 0 {
                -7.0
            } else {
                -6.0
            }
        } else {
            -2.0
        };

        // Gentle 4-bar phrase arch (swell toward the middle of each 4-bar phrase).
        let phrase_phase = (start as f64 % phrase_ticks) / phrase_ticks;
        let phrase_delta = (phrase_phase * std::f64::consts::PI).sin() * 6.5 - 2.0;

        let chord_len = j - i;
        for (idx_in_chord, note) in notes[i..j].iter_mut().enumerate() {
            let dur_beats = (note.end.saturating_sub(note.start)) as f64 / tpb;
            let dur_delta = if dur_beats >= 1.5 {
                5.0
            } else if dur_beats <= 0.55 {
                -4.0
            } else {
                0.0
            };

            // Slight melodic contour lift for higher melody notes.
            let contour_delta = if track == 0 {
                ((f64::from(note.pitch) - 67.0) * 0.28).clamp(-5.0, 6.0)
            } else {
                0.0
            };

            // Notes within a (start, track) slice are sorted ascending by pitch.
            let voicing_delta = if chord_len > 1 {
                if track == 0 {
                    if idx_in_chord == chord_len - 1 {
                        4.0
                    } else {
                        -9.0 - ((chord_len - 1 - idx_in_chord) as f64) * 2.0
                    }
                } else if idx_in_chord == 0 {
                    4.0
                } else {
                    -6.0
                }
            } else if track == 1 && note.pitch < 50 {
                3.0
            } else {
                0.0
            };

            let base = f64::from(note.velocity);
            let shaped = (base + metric_delta + phrase_delta + dur_delta + contour_delta + voicing_delta).round();
            let (lo, hi) = if track == 0 { (62.0, 114.0) } else { (44.0, 82.0) };
            note.velocity = shaped.clamp(lo, hi) as u8;
        }

        i = j;
    }
}

/// Parse a two-hand built-in song (melody on track 0, optional accompaniment on track 1)
/// with explicit BPM and time signature.
pub fn parse_song(melody: &str, accompaniment: &str, bpm: f32, beats_per_bar: u8) -> Result<Score, String> {
    let mut notes = parse_voice(melody, 0, 92)?;
    let melody_count = notes.len();
    let mut tracks = vec![TrackInfo {
        index: 0,
        name: "主旋律".into(),
        note_count: melody_count,
        program: Some(0),
        is_drum: false,
    }];

    if !accompaniment.trim().is_empty() {
        let acc = parse_voice(accompaniment, 1, 64)?;
        let acc_count = acc.len();
        notes.extend(acc);
        tracks.push(TrackInfo {
            index: 1,
            name: "左手伴奏".into(),
            note_count: acc_count,
            program: Some(0),
            is_drum: false,
        });
    }

    notes.sort_by_key(|n| (n.start, n.track, n.pitch));
    apply_musical_dynamics(&mut notes, beats_per_bar);
    let us_per_beat = (60_000_000.0 / bpm.clamp(30.0, 240.0)).round() as u32;
    Ok(Score {
        notes,
        tracks,
        ticks_per_beat: TICKS_PER_BEAT,
        tempo_map: vec![TempoEvent { tick: 0, us_per_beat }],
        beats_per_bar,
        beat_denominator: 4,
        pedal_events: Vec::new(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pitches() {
        assert_eq!(parse_pitch("C4"), Some(60));
        assert_eq!(parse_pitch("A4"), Some(69));
        assert_eq!(parse_pitch("D#5"), Some(75));
        assert_eq!(parse_pitch("Bb3"), Some(58));
        assert_eq!(parse_pitch("H4"), None);
    }

    #[test]
    fn durations_rests_and_chords() {
        let s = parse_song("C4:0.5 R:0.5 C3+E4:2 G4:1", "C3:2 G3:2", 90.0, 4).unwrap();
        assert_eq!(s.tracks.len(), 2);
        assert_eq!(s.tracks[0].note_count, 4);
        assert_eq!(s.tracks[1].note_count, 2);
        let melody: Vec<_> = s.notes.iter().filter(|n| n.track == 0).collect();
        assert_eq!(melody[0].start, 0);
        // After C4:0.5 (240) + R:0.5 (240) -> chord starts at 480
        assert_eq!(melody[1].start, 480);
        assert_eq!(melody[2].start, 480);
        // After chord:2 (960) -> G4 starts at 1440
        assert_eq!(melody[3].start, 1440);
        assert!((s.initial_bpm() - 90.0).abs() < 0.2);
        // Verify musical dynamics vary across downbeats, off-beats, and chord voices.
        assert!(
            melody[2].velocity > melody[1].velocity,
            "top melody note should voice above lower chord tone"
        );
        assert!(melody[0].velocity != melody[3].velocity || melody[0].velocity != melody[1].velocity);
    }
}
