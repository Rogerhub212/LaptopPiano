//! A tiny text notation for built-in songs: space-separated notes such as
//! `C4 D#4 Bb3`, chords joined with `+` (`C3+E4`), and `|` as an ignored bar line.
//!
//! Each token lasts one beat unless it ends in `:beats` (`G4:2`, `E4:.5`, `C4+E4:1.5`).
//! `R` is a rest (`R:2`). A token `bpm=90` sets the tempo (default 120).

use crate::{Note, Score, TrackInfo};

const TICKS: u64 = 480;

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

/// Parse a whole song. Each token (other than bar lines and rests) is one step.
pub fn parse(text: &str) -> Result<Score, String> {
    let mut notes = Vec::new();
    let mut tick = 0u64;
    let mut tempo = Vec::new();
    for token in text.split_whitespace() {
        if token == "|" {
            continue;
        }
        if let Some(bpm) = token.strip_prefix("bpm=") {
            let bpm: f64 = bpm.parse().map_err(|_| format!("看不懂的速度：{token}"))?;
            tempo.push((tick, (60e6 / bpm) as u32));
            continue;
        }
        let (body, beats) = match token.split_once(':') {
            Some((body, beats)) => {
                let beats: f64 = beats.parse().map_err(|_| format!("看不懂的时值：{token}"))?;
                (body, beats)
            }
            None => (token, 1.0),
        };
        let len = ((beats * TICKS as f64).round() as u64).max(1);
        if body != "R" {
            for name in body.split('+') {
                let pitch = parse_pitch(name).ok_or_else(|| format!("看不懂的音名：{name}"))?;
                notes.push(Note {
                    start: tick,
                    end: tick + len,
                    pitch,
                    track: 0,
                    velocity: 80,
                });
            }
        }
        tick += len;
    }
    let tracks = vec![TrackInfo {
        index: 0,
        name: "旋律".into(),
        note_count: notes.len(),
    }];
    Ok(Score {
        notes,
        tracks,
        ticks_per_beat: TICKS as u32,
        tempo,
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
    fn durations_rests_and_tempo() {
        let s = parse("bpm=60 C4:2 R:.5 E4:.5 G4").unwrap();
        let starts: Vec<u64> = s.notes.iter().map(|n| n.start).collect();
        assert_eq!(starts, [0, 1200, 1440]);
        assert_eq!(s.notes[0].end, 960);
        assert_eq!(s.seconds(960), 2.0);
    }

    #[test]
    fn chords() {
        let s = parse("C4 | C3+E4 G4").unwrap();
        assert_eq!(s.notes.len(), 4);
        assert_eq!(s.notes[1].start, s.notes[2].start);
    }
}
