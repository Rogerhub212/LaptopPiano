//! Reading .mid files into a [`Score`].

use std::collections::{HashMap, VecDeque};

use midly::{MetaMessage, MidiMessage, Smf, Timing, TrackEventKind};

use crate::{Note, Score, TrackInfo};

/// MIDI channel 10 (index 9) is drums by convention; it has no pitches to play.
const DRUM_CHANNEL: u8 = 9;

#[derive(Debug)]
pub enum MidiError {
    Parse(midly::Error),
    NoNotes,
}

impl std::fmt::Display for MidiError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            MidiError::Parse(e) => write!(f, "不是有效的 MIDI 文件：{e}"),
            MidiError::NoNotes => write!(f, "这个 MIDI 文件里没有可弹的音符"),
        }
    }
}

impl std::error::Error for MidiError {}

/// Parse a Standard MIDI File. Drum notes are skipped.
pub fn parse_midi(bytes: &[u8]) -> Result<Score, MidiError> {
    let smf = Smf::parse(bytes).map_err(MidiError::Parse)?;
    let ticks_per_beat = match smf.header.timing {
        Timing::Metrical(t) => u32::from(t.as_int()),
        Timing::Timecode(..) => 480,
    };

    let mut notes = Vec::new();
    let mut tracks = Vec::new();
    for (index, track) in smf.tracks.iter().enumerate() {
        let mut tick: u64 = 0;
        let mut name = String::new();
        let mut open: HashMap<(u8, u8), VecDeque<u64>> = HashMap::new();
        let before = notes.len();
        for event in track {
            tick += u64::from(event.delta.as_int());
            match event.kind {
                TrackEventKind::Meta(MetaMessage::TrackName(raw)) if name.is_empty() => {
                    name = String::from_utf8_lossy(raw).trim().to_string();
                }
                TrackEventKind::Midi { channel, message } => {
                    let ch = channel.as_int();
                    if ch == DRUM_CHANNEL {
                        continue;
                    }
                    match message {
                        MidiMessage::NoteOn { key, vel } if vel.as_int() > 0 => {
                            open.entry((ch, key.as_int())).or_default().push_back(tick);
                        }
                        MidiMessage::NoteOn { key, .. } | MidiMessage::NoteOff { key, .. } => {
                            // Overlapping presses of one key pair up first-in, first-out.
                            if let Some(start) = open.get_mut(&(ch, key.as_int())).and_then(VecDeque::pop_front) {
                                notes.push(Note {
                                    start,
                                    end: tick.max(start + 1),
                                    pitch: key.as_int(),
                                    track: index,
                                });
                            }
                        }
                        _ => {}
                    }
                }
                _ => {}
            }
        }
        // Notes never switched off end at the end of the track.
        for ((_, pitch), starts) in open {
            for start in starts {
                notes.push(Note {
                    start,
                    end: tick.max(start + 1),
                    pitch,
                    track: index,
                });
            }
        }
        let note_count = notes.len() - before;
        if name.is_empty() {
            name = format!("音轨 {}", index + 1);
        }
        tracks.push(TrackInfo {
            index,
            name,
            note_count,
        });
    }

    if notes.is_empty() {
        return Err(MidiError::NoNotes);
    }
    notes.sort_by_key(|n| (n.start, n.pitch));
    Ok(Score {
        notes,
        tracks,
        ticks_per_beat,
    })
}

/// Write notes as a format-1 MIDI file (one track). Used by tests and to export built-in songs.
pub fn write_midi(notes: &[Note], ticks_per_beat: u16) -> Vec<u8> {
    use midly::num::{u15, u28, u4, u7};
    use midly::{Format, Header, TrackEvent};

    let mut events: Vec<(u64, bool, u8)> = Vec::new();
    for n in notes {
        events.push((n.start, true, n.pitch));
        events.push((n.end, false, n.pitch));
    }
    // Note-offs before note-ons at the same tick.
    events.sort_by_key(|&(t, on, p)| (t, on, p));
    let mut track = Vec::new();
    let mut last = 0;
    for (t, on, p) in events {
        let message = if on {
            MidiMessage::NoteOn {
                key: u7::new(p),
                vel: u7::new(80),
            }
        } else {
            MidiMessage::NoteOff {
                key: u7::new(p),
                vel: u7::new(0),
            }
        };
        track.push(TrackEvent {
            delta: u28::new((t - last) as u32),
            kind: TrackEventKind::Midi {
                channel: u4::new(0),
                message,
            },
        });
        last = t;
    }
    track.push(TrackEvent {
        delta: u28::new(0),
        kind: TrackEventKind::Meta(MetaMessage::EndOfTrack),
    });
    let smf = Smf {
        header: Header::new(Format::SingleTrack, Timing::Metrical(u15::new(ticks_per_beat))),
        tracks: vec![track],
    };
    let mut out = Vec::new();
    smf.write_std(&mut out).expect("writing to a Vec cannot fail");
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trip() {
        let notes = vec![
            Note {
                start: 0,
                end: 480,
                pitch: 60,
                track: 0,
            },
            Note {
                start: 480,
                end: 960,
                pitch: 64,
                track: 0,
            },
        ];
        let bytes = write_midi(&notes, 480);
        let score = parse_midi(&bytes).unwrap();
        assert_eq!(score.notes, notes);
        assert_eq!(score.ticks_per_beat, 480);
        assert_eq!(score.tracks[0].note_count, 2);
    }

    #[test]
    fn overlapping_presses_of_one_key_pair_first_in_first_out() {
        // on@0, on@100, off@200, off@400 on the same key: the first off closes the first on.
        let notes = vec![
            Note {
                start: 0,
                end: 200,
                pitch: 60,
                track: 0,
            },
            Note {
                start: 100,
                end: 400,
                pitch: 60,
                track: 0,
            },
        ];
        let score = parse_midi(&write_midi(&notes, 480)).unwrap();
        assert_eq!(score.notes, notes);
    }

    #[test]
    fn garbage_is_an_error() {
        assert!(parse_midi(b"not a midi").is_err());
    }
}
