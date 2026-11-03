//! A tiny text notation for built-in songs: space-separated notes such as
//! `C4 D#4 Bb3`, chords joined with `+` (`C3+E4`), and `|` as an ignored bar line.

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

/// Parse a whole song. Each token is one step.
pub fn parse(text: &str) -> Result<Score, String> {
    let mut notes = Vec::new();
    let mut step = 0u64;
    for token in text.split_whitespace() {
        if token == "|" {
            continue;
        }
        for name in token.split('+') {
            let pitch = parse_pitch(name).ok_or_else(|| format!("看不懂的音名：{name}"))?;
            notes.push(Note {
                start: step * TICKS,
                end: step * TICKS + TICKS,
                pitch,
                track: 0,
            });
        }
        step += 1;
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
    fn chords() {
        let s = parse("C4 | C3+E4 G4").unwrap();
        assert_eq!(s.notes.len(), 4);
        assert_eq!(s.notes[1].start, s.notes[2].start);
    }
}
