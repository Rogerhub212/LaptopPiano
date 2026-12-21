//! Reading and writing Standard MIDI Files (.mid) with tempo, time signature,
//! velocity, GM program changes, drums, and sustain pedal (CC 64).

use std::collections::{HashMap, VecDeque};

use midly::{MetaMessage, MidiMessage, Smf, Timing, TrackEventKind};

use crate::{Note, PedalEvent, Score, TempoEvent, TrackInfo};

/// MIDI channel 10 (index 9) is drums by GM convention.
pub const DRUM_CHANNEL: u8 = 9;
/// Default tempo: 120 BPM = 500,000 µs per quarter note.
pub const DEFAULT_US_PER_BEAT: u32 = 500_000;
/// Longest song accepted from a MIDI file.
pub const MAX_SONG_MS: f64 = 30.0 * 60.0 * 1000.0;
/// Most notes accepted from one MIDI file.
pub const MAX_NOTES: usize = 200_000;
/// Fastest tempo kept (600 BPM); slower tempos are clamped to this when parsing.
const MIN_US_PER_BEAT: u32 = 100_000;
/// Beats that fit in [`MAX_SONG_MS`] at the fastest tempo: no playable event can be later.
const MAX_BEATS: u64 = (MAX_SONG_MS as u64 * 1000) / MIN_US_PER_BEAT as u64;

#[derive(Debug)]
pub enum MidiError {
    Parse(midly::Error),
    NoNotes,
    /// Longer than [`MAX_SONG_MS`].
    TooLong,
    /// More than [`MAX_NOTES`] notes.
    TooManyNotes,
}

impl std::fmt::Display for MidiError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            MidiError::Parse(e) => write!(f, "不是有效的 MIDI 文件：{e}"),
            MidiError::NoNotes => write!(f, "这个 MIDI 文件里没有可弹的音符"),
            MidiError::TooLong => write!(f, "这个 MIDI 文件太长了，最长支持 30 分钟"),
            MidiError::TooManyNotes => write!(f, "这个 MIDI 文件音符太多了，最多支持 {MAX_NOTES} 个"),
        }
    }
}

impl std::error::Error for MidiError {}

/// Parse a Standard MIDI File. Preserves tempo map, time signature, velocity,
/// GM program per channel, drum channel (ch 9), and sustain pedal (CC 64).
/// Rejects files longer than [`MAX_SONG_MS`] or with more than [`MAX_NOTES`] notes.
pub fn parse_midi(bytes: &[u8]) -> Result<Score, MidiError> {
    let smf = Smf::parse(bytes).map_err(MidiError::Parse)?;
    let ticks_per_beat = match smf.header.timing {
        Timing::Metrical(t) => u32::from(t.as_int()),
        Timing::Timecode(..) => 480,
    };
    let max_tick = MAX_BEATS * u64::from(ticks_per_beat.max(1));
    let mut started_notes = 0usize;

    let mut notes = Vec::new();
    let mut tracks = Vec::new();
    let mut tempo_map: Vec<TempoEvent> = Vec::new();
    let mut pedal_events: Vec<PedalEvent> = Vec::new();
    let mut beats_per_bar: u8 = 4;
    let mut beat_denominator = 4;
    let mut found_time_sig = false;

    for (index, track) in smf.tracks.iter().enumerate() {
        let mut tick: u64 = 0;
        // Tick of the last event within the length limit: where the track really ends.
        let mut track_end: u64 = 0;
        let mut name = String::new();
        let mut channel_programs: [u8; 16] = [0; 16];
        let mut first_program: Option<u8> = None;
        let mut drum_notes = 0usize;
        type OpenNotes = HashMap<(u8, u8), VecDeque<(u64, u8, u8)>>;
        let mut open: OpenNotes = HashMap::new();
        let before = notes.len();

        for event in track {
            tick += u64::from(event.delta.as_int());
            if tick > max_tick {
                // Anything audible this late is past the length limit; a stray
                // end-of-track or text event is skipped and does not stretch the track.
                match event.kind {
                    TrackEventKind::Midi { .. } | TrackEventKind::Meta(MetaMessage::Tempo(_)) => {
                        return Err(MidiError::TooLong)
                    }
                    _ => continue,
                }
            }
            track_end = tick;
            match event.kind {
                TrackEventKind::Meta(MetaMessage::TrackName(raw)) if name.is_empty() => {
                    name = String::from_utf8_lossy(raw).trim().to_string();
                }
                TrackEventKind::Meta(MetaMessage::Tempo(us)) => {
                    let us_val = us.as_int().clamp(MIN_US_PER_BEAT, 3_000_000);
                    tempo_map.push(TempoEvent {
                        tick,
                        us_per_beat: us_val,
                    });
                }
                TrackEventKind::Meta(MetaMessage::TimeSignature(num, power, _, _)) if !found_time_sig => {
                    if (2..=12).contains(&num) && power <= 7 {
                        beat_denominator = 1u8 << power;
                        beats_per_bar = num;
                        found_time_sig = true;
                    }
                }
                TrackEventKind::Midi { channel, message } => {
                    let ch = channel.as_int();
                    match message {
                        MidiMessage::ProgramChange { program } => {
                            let prog = program.as_int();
                            channel_programs[ch as usize] = prog;
                            if ch != DRUM_CHANNEL && first_program.is_none() {
                                first_program = Some(prog);
                            }
                        }
                        MidiMessage::Controller { controller, value } if controller.as_int() == 64 => {
                            if ch != DRUM_CHANNEL {
                                pedal_events.push(PedalEvent {
                                    tick,
                                    down: value.as_int() >= 64,
                                });
                            }
                        }
                        MidiMessage::NoteOn { key, vel } if vel.as_int() > 0 => {
                            started_notes += 1;
                            if started_notes > MAX_NOTES {
                                return Err(MidiError::TooManyNotes);
                            }
                            let prog = channel_programs[ch as usize];
                            open.entry((ch, key.as_int()))
                                .or_default()
                                .push_back((tick, vel.as_int(), prog));
                        }
                        MidiMessage::NoteOn { key, .. } | MidiMessage::NoteOff { key, .. } => {
                            if let Some((start, velocity, program)) =
                                open.get_mut(&(ch, key.as_int())).and_then(VecDeque::pop_front)
                            {
                                if ch == DRUM_CHANNEL {
                                    drum_notes += 1;
                                }
                                notes.push(Note {
                                    start,
                                    end: tick.max(start + 1),
                                    pitch: key.as_int(),
                                    track: index,
                                    velocity,
                                    channel: ch,
                                    program,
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
        for ((ch, pitch), starts) in open {
            for (start, velocity, program) in starts {
                if ch == DRUM_CHANNEL {
                    drum_notes += 1;
                }
                notes.push(Note {
                    start,
                    end: track_end.max(start + 1),
                    pitch,
                    track: index,
                    velocity,
                    channel: ch,
                    program,
                });
            }
        }
        let note_count = notes.len() - before;
        let is_drum = note_count > 0 && drum_notes * 2 >= note_count;
        if name.is_empty() {
            name = if is_drum {
                "鼓组".to_string()
            } else {
                format!("音轨 {}", index + 1)
            };
        }
        tracks.push(TrackInfo {
            index,
            name,
            note_count,
            program: first_program,
            is_drum,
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

    pedal_events.sort_by_key(|p| p.tick);
    pedal_events.dedup_by(|b, a| a.tick == b.tick && a.down == b.down);

    notes.sort_by_key(|n| (n.start, n.channel, n.pitch));
    let score = Score {
        notes,
        tracks,
        ticks_per_beat,
        tempo_map,
        beats_per_bar,
        beat_denominator,
        pedal_events,
    };
    let last_end = score.notes.iter().map(|n| n.end).max().unwrap_or(0);
    if score.tick_to_ms(last_end) > MAX_SONG_MS {
        return Err(MidiError::TooLong);
    }
    Ok(score)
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
                channel: 0,
                program: 0,
            },
            Note {
                start: 480,
                end: 960,
                pitch: 64,
                track: 0,
                velocity: 74,
                channel: 0,
                program: 0,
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
                channel: 0,
                program: 0,
            },
            Note {
                start: 100,
                end: 400,
                pitch: 60,
                track: 0,
                velocity: 80,
                channel: 0,
                program: 0,
            },
        ];
        let score = parse_midi(&write_midi(&notes, 480)).unwrap();
        assert_eq!(score.notes, notes);
    }

    #[test]
    fn garbage_is_an_error() {
        assert!(parse_midi(b"not a midi").is_err());
    }

    fn note(start: u64, end: u64) -> Note {
        Note {
            start,
            end,
            pitch: 60,
            track: 0,
            velocity: 80,
            channel: 0,
            program: 0,
        }
    }

    /// One track: a note at tick 0, then a note after `gaps` maximum-size deltas.
    fn midi_with_huge_gaps(gaps: usize) -> Vec<u8> {
        use midly::num::{u15, u28, u4, u7};
        use midly::{Format, Header, TrackEvent};
        let on = |delta: u32| TrackEvent {
            delta: u28::new(delta),
            kind: TrackEventKind::Midi {
                channel: u4::new(0),
                message: MidiMessage::NoteOn {
                    key: u7::new(60),
                    vel: u7::new(80),
                },
            },
        };
        let off = |delta: u32| TrackEvent {
            delta: u28::new(delta),
            kind: TrackEventKind::Midi {
                channel: u4::new(0),
                message: MidiMessage::NoteOff {
                    key: u7::new(60),
                    vel: u7::new(0),
                },
            },
        };
        let text = |delta: u32| TrackEvent {
            delta: u28::new(delta),
            kind: TrackEventKind::Meta(MetaMessage::Text(b"gap")),
        };
        let mut track = vec![on(0), off(480)];
        for _ in 1..gaps {
            track.push(text(u28::max_value().as_int()));
        }
        track.push(on(u28::max_value().as_int()));
        track.push(off(480));
        track.push(TrackEvent {
            delta: u28::new(0),
            kind: TrackEventKind::Meta(MetaMessage::EndOfTrack),
        });
        let smf = Smf {
            header: Header::new(Format::SingleTrack, Timing::Metrical(u15::new(480))),
            tracks: vec![track],
        };
        let mut out = Vec::new();
        smf.write_std(&mut out).unwrap();
        out
    }

    #[test]
    fn huge_delta_is_rejected_quickly() {
        let started = std::time::Instant::now();
        for gaps in [1, 1000] {
            let err = parse_midi(&midi_with_huge_gaps(gaps)).unwrap_err();
            assert!(matches!(err, MidiError::TooLong), "{err:?}");
            assert!(err.to_string().contains("30 分钟"));
        }
        assert!(started.elapsed() < std::time::Duration::from_secs(2));
    }

    #[test]
    fn trailing_huge_end_of_track_does_not_reject_or_stretch_open_notes() {
        use midly::num::{u15, u28, u4, u7};
        use midly::{Format, Header, TrackEvent};
        let track = vec![
            TrackEvent {
                delta: u28::new(0),
                kind: TrackEventKind::Midi {
                    channel: u4::new(0),
                    message: MidiMessage::NoteOn {
                        key: u7::new(60),
                        vel: u7::new(80),
                    },
                },
            },
            TrackEvent {
                delta: u28::max_value(),
                kind: TrackEventKind::Meta(MetaMessage::EndOfTrack),
            },
        ];
        let smf = Smf {
            header: Header::new(Format::SingleTrack, Timing::Metrical(u15::new(480))),
            tracks: vec![track],
        };
        let mut bytes = Vec::new();
        smf.write_std(&mut bytes).unwrap();
        let score = parse_midi(&bytes).unwrap();
        assert_eq!(score.notes[0].end, 1);
    }

    #[test]
    fn length_limit_follows_the_tempo_map() {
        // At 30 BPM (2 s per beat), 1000 beats is 33 minutes: well under the tick cap,
        // so only the real-time check can catch it.
        let slow = write_midi_with_tempo(&[note(0, 480), note(999 * 480, 1000 * 480)], 480, 30.0);
        assert!(matches!(parse_midi(&slow), Err(MidiError::TooLong)));
        // 30 minutes at 120 BPM is exactly at the limit and still accepted.
        let at_limit = write_midi(&[note(0, 480), note(3599 * 480, 3600 * 480)], 480);
        assert!(parse_midi(&at_limit).is_ok());
        let past_limit = write_midi(&[note(0, 480), note(3599 * 480, 3601 * 480)], 480);
        assert!(matches!(parse_midi(&past_limit), Err(MidiError::TooLong)));
    }

    #[test]
    fn too_many_notes_is_rejected() {
        let notes: Vec<Note> = (0..=MAX_NOTES as u64).map(|i| note(i * 2, i * 2 + 1)).collect();
        let err = parse_midi(&write_midi(&notes, 480)).unwrap_err();
        assert!(matches!(err, MidiError::TooManyNotes), "{err:?}");
    }
}
