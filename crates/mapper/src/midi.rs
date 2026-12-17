//! Reading and writing Standard MIDI Files (.mid) with tempo, time signature, and velocity.

use std::collections::{HashMap, VecDeque};

use midly::{MetaMessage, MidiMessage, Smf, Timing, TrackEventKind};

use crate::{Note, Score, TempoEvent, TrackInfo};

/// MIDI channel 10 (index 9) is drums by convention; it has no pitches to play.
const DRUM_CHANNEL: u8 = 9;
/// Default tempo: 120 BPM = 500,000 µs per quarter note.
pub const DEFAULT_US_PER_BEAT: u32 = 500_000;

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

/// Parse a Standard MIDI File. Drum notes are skipped. Preserves tempo map, time signature, and velocity.
pub fn parse_midi(bytes: &[u8]) -> Result<Score, MidiError> {
    let smf = Smf::parse(bytes).map_err(MidiError::Parse)?;
    let ticks_per_beat = match smf.header.timing {
        Timing::Metrical(t) => u32::from(t.as_int()),
        Timing::Timecode(..) => 480,
    };

    let mut notes = Vec::new();
    let mut tracks = Vec::new();
    let mut tempo_map: Vec<TempoEvent> = Vec::new();
    let mut beats_per_bar: u8 = 4;
    let mut found_time_sig = false;

    for (index, track) in smf.tracks.iter().enumerate() {
        let mut tick: u64 = 0;
        let mut name = String::new();
        let mut open: HashMap<(u8, u8), VecDeque<(u64, u8)>> = HashMap::new();
        let before = notes.len();
        for event in track {
            tick += u64::from(event.delta.as_int());
            match event.kind {
                TrackEventKind::Meta(MetaMessage::TrackName(raw)) if name.is_empty() => {
                    name = String::from_utf8_lossy(raw).trim().to_string();
                }
                TrackEventKind::Meta(MetaMessage::Tempo(us)) => {
                    let us_val = us.as_int().clamp(100_000, 3_000_000);
                    tempo_map.push(TempoEvent {
                        tick,
                        us_per_beat: us_val,
                    });
                }
                TrackEventKind::Meta(MetaMessage::TimeSignature(num, _den, _, _)) if !found_time_sig => {
                    if (2..=12).contains(&num) {
                        beats_per_bar = num;
                        found_time_sig = true;
                    }
                }
                TrackEventKind::Midi { channel, message } => {
                    let ch = channel.as_int();
                    if ch == DRUM_CHANNEL {
                        continue;
                    }
                    match message {
                        MidiMessage::NoteOn { key, vel } if vel.as_int() > 0 => {
                            open.entry((ch, key.as_int()))
                                .or_default()
                                .push_back((tick, vel.as_int()));
                        }
                        MidiMessage::NoteOn { key, .. } | MidiMessage::NoteOff { key, .. } => {
                            if let Some((start, velocity)) =
                                open.get_mut(&(ch, key.as_int())).and_then(VecDeque::pop_front)
                            {
                                notes.push(Note {
                                    start,
                                    end: tick.max(start + 1),
                                    pitch: key.as_int(),
                                    track: index,
                                    velocity,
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
            for (start, velocity) in starts {
                notes.push(Note {
                    start,
                    end: tick.max(start + 1),
                    pitch,
                    track: index,
                    velocity,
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

    tempo_map.sort_by_key(|t| t.tick);
    tempo_map.dedup_by(|b, a| {
        if a.tick == b.tick {
            a.us_per_beat = b.us_per_beat;
            true
        } else {
            false
        }
    });
    if tempo_map.is_empty() || tempo_map[0].tick > 0 {
        tempo_map.insert(
            0,
            TempoEvent {
                tick: 0,
                us_per_beat: DEFAULT_US_PER_BEAT,
            },
        );
    }

    notes.sort_by_key(|n| (n.start, n.pitch));
    Ok(Score {
        notes,
        tracks,
        ticks_per_beat,
        tempo_map,
        beats_per_bar,
    })
}

/// Write notes as a single-track MIDI file at 120 BPM.
pub fn write_midi(notes: &[Note], ticks_per_beat: u16) -> Vec<u8> {
    write_midi_with_tempo(notes, ticks_per_beat, 120.0)
}

/// Write notes as a single-track MIDI file with an explicit BPM tempo meta event.
pub fn write_midi_with_tempo(notes: &[Note], ticks_per_beat: u16, bpm: f32) -> Vec<u8> {
    use midly::num::{u15, u24, u28, u4, u7};
    use midly::{Format, Header, TrackEvent};

    let bpm = bpm.clamp(30.0, 260.0);
    let us_per_beat = (60_000_000.0 / bpm).round() as u32;

    let mut events: Vec<(u64, bool, u8, u8)> = Vec::new();
    for n in notes {
        let vel = n.velocity.clamp(1, 127);
        events.push((n.start, true, n.pitch, vel));
        events.push((n.end, false, n.pitch, 0));
    }
    // Note-offs before note-ons at the same tick.
    events.sort_by_key(|&(t, on, p, _)| (t, on, p));

    let mut track = Vec::new();
    track.push(TrackEvent {
        delta: u28::new(0),
        kind: TrackEventKind::Meta(MetaMessage::Tempo(u24::new(us_per_beat))),
    });

    let mut last = 0;
    for (t, on, p, vel) in events {
        let message = if on {
            MidiMessage::NoteOn {
                key: u7::new(p),
                vel: u7::new(vel),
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
    fn round_trip_with_tempo_and_velocity() {
        let notes = vec![
            Note {
                start: 0,
                end: 480,
                pitch: 60,
                track: 0,
                velocity: 92,
            },
            Note {
                start: 480,
                end: 960,
                pitch: 64,
                track: 0,
                velocity: 74,
            },
        ];
        let bytes = write_midi_with_tempo(&notes, 480, 96.0);
        let score = parse_midi(&bytes).unwrap();
        assert_eq!(score.notes, notes);
        assert_eq!(score.ticks_per_beat, 480);
        assert_eq!(score.tracks[0].note_count, 2);
        assert!((score.initial_bpm() - 96.0).abs() < 0.2);
    }

    #[test]
    fn overlapping_presses_of_one_key_pair_first_in_first_out() {
        let notes = vec![
            Note {
                start: 0,
                end: 200,
                pitch: 60,
                track: 0,
                velocity: 80,
            },
            Note {
                start: 100,
                end: 400,
                pitch: 60,
                track: 0,
                velocity: 80,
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
