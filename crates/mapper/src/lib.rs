//! LaptopPiano mapper: turns a MIDI file into the sequence of laptop keys to press.
//!
//! There is no timeline: the output is just an ordered list of [`Step`]s. Each step is
//! one key, or a few keys pressed together (a chord).
//!
//! Pipeline (see the spec):
//! 1. pick notes: melody = the highest note at each moment; chords = up to 3 notes
//! 2. transpose the whole song to the key with the fewest black notes
//! 3. snap remaining black notes to a neighbouring white key
//! 4. fold notes outside the three octaves in by whole octaves

pub mod keys;
pub mod midi;
pub mod notation;
pub mod practice;
pub mod songs;

pub use keys::{Key, Row};
pub use midi::{parse_midi, MidiError};
pub use practice::Practice;

use keys::{is_black, HIGHEST, LOWEST};

/// A note from the source score. Times are in ticks; only their order matters.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Note {
    pub start: u64,
    pub end: u64,
    pub pitch: u8,
    pub track: usize,
}

/// Information about one track of a MIDI file, for the track picker.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TrackInfo {
    pub index: usize,
    pub name: String,
    pub note_count: usize,
}

/// A parsed score.
#[derive(Debug, Clone, Default)]
pub struct Score {
    pub notes: Vec<Note>,
    pub tracks: Vec<TrackInfo>,
    /// Ticks per quarter note. Used to decide what counts as "at the same time".
    pub ticks_per_beat: u32,
    /// Tempo changes as (tick, microseconds per beat), sorted by tick. Empty = 120 bpm.
    pub tempo: Vec<(u64, u32)>,
}

/// MIDI's default tempo: 120 beats per minute.
pub const DEFAULT_TEMPO: u32 = 500_000;

impl Score {
    /// Seconds from the start of the score to `tick`, following tempo changes.
    pub fn seconds(&self, tick: u64) -> f64 {
        let tpb = f64::from(self.ticks_per_beat.max(1));
        let mut seconds = 0.0;
        let (mut at, mut tempo) = (0u64, DEFAULT_TEMPO);
        for &(t, us) in &self.tempo {
            if t >= tick {
                break;
            }
            seconds += (t - at) as f64 / tpb * f64::from(tempo) / 1e6;
            (at, tempo) = (t, us);
        }
        seconds + (tick - at) as f64 / tpb * f64::from(tempo) / 1e6
    }
}

/// How much of the score the player plays.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum Mode {
    /// One key per step: the highest note at each moment.
    #[default]
    Melody,
    /// Up to three keys per step: all notes that start together.
    Chords,
}

#[derive(Debug, Clone, Default)]
pub struct Options {
    pub mode: Mode,
    /// Tracks to use. `None` = every track.
    pub tracks: Option<Vec<usize>>,
}

/// One prompt: the keys to press together. Never empty; sorted low to high.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct Step {
    pub keys: Vec<Key>,
    /// When the step's notes start and stop in the original score, in ticks. Only used to
    /// play the song back and to show rhythm; practising ignores time.
    pub start: u64,
    pub end: u64,
}

/// The result of mapping a score.
#[derive(Debug, Clone, Default)]
pub struct Mapped {
    pub steps: Vec<Step>,
    /// Semitones the song was shifted by (including whole octaves).
    pub transpose: i32,
    /// How many notes were black keys after transposing and got snapped.
    pub snapped: usize,
    /// How many notes were outside the three octaves and got folded in.
    pub folded: usize,
}

/// Maximum keys in one chord step (cheap laptop keyboards drop more).
pub const MAX_CHORD: usize = 3;

/// Map a score to key steps.
pub fn map(score: &Score, options: &Options) -> Mapped {
    let notes: Vec<Note> = score
        .notes
        .iter()
        .filter(|n| options.tracks.as_ref().is_none_or(|t| t.contains(&n.track)))
        .copied()
        .collect();
    let tpb = u64::from(score.ticks_per_beat.max(1));
    let groups = pick(&notes, options.mode, tpb);
    if groups.is_empty() {
        return Mapped::default();
    }

    let all: Vec<u8> = groups.iter().flat_map(|g| g.pitches.iter()).copied().collect();
    let last = *groups
        .last()
        .and_then(|g| g.pitches.last())
        .expect("groups is not empty");
    let shift = best_shift(&all, last);
    let octave = best_octave(&all, shift);
    let transpose = shift + octave * 12;

    let mut mapped = Mapped {
        transpose,
        ..Mapped::default()
    };
    let mut prev_top: Option<u8> = None;
    for group in groups {
        let mut keys: Vec<Key> = Vec::with_capacity(group.pitches.len());
        for &pitch in &group.pitches {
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
                // Snap down by default; snap up if down would just repeat the previous note.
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
        mapped.steps.push(Step {
            keys,
            start: group.start,
            end: group.end,
        });
    }
    mapped
}

/// Pitches chosen at one onset, highest first, with when they sound.
struct Group {
    pitches: Vec<u8>,
    start: u64,
    end: u64,
}

/// Group notes by onset and choose which pitches to play at each onset.
fn pick(notes: &[Note], mode: Mode, tpb: u64) -> Vec<Group> {
    let mut notes = notes.to_vec();
    notes.sort_by_key(|n| (n.start, std::cmp::Reverse(n.pitch)));
    // Onsets this close together are one chord (a 1/96 note at most).
    let same_time = (tpb / 24).max(1);
    // A higher note still held this long past an onset means the onset is accompaniment.
    let held = (tpb / 8).max(1);

    let mut groups: Vec<Group> = Vec::new();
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
        let end_of = |kept: &[u8]| {
            notes[i..j]
                .iter()
                .filter(|n| kept.contains(&n.pitch))
                .map(|n| n.end)
                .max()
                .unwrap_or(onset + 1)
        };
        match mode {
            Mode::Melody => {
                let top = pitches[0];
                let covered = notes[..i].iter().any(|n| n.end > onset + held && n.pitch > top);
                if !covered {
                    groups.push(Group {
                        end: end_of(&[top]),
                        pitches: vec![top],
                        start: onset,
                    });
                }
            }
            Mode::Chords => {
                if pitches.len() > MAX_CHORD {
                    // Keep the top (melody), the bottom (bass) and the next one down from the top.
                    let low = *pitches.last().unwrap();
                    pitches.truncate(MAX_CHORD - 1);
                    pitches.push(low);
                }
                groups.push(Group {
                    end: end_of(&pitches),
                    pitches,
                    start: onset,
                });
            }
        }
        i = j;
    }
    groups
}

/// Semitone shift in -6..=5 that leaves the fewest black notes.
///
/// Ties (common: a melody that never uses its key's sharp fits two keys equally) go to the
/// shift that makes the final note `do` (major) or else `la` (minor), since songs usually
/// end on their home note; after that, the smallest shift.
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

/// Whole-octave shift that fits the most notes in range, centred on the middle row.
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
            // Prefer the melody sitting around the middle row (A–J, MIDI 60–71).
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
        }
    }

    fn letters(m: &Mapped) -> String {
        m.steps
            .iter()
            .map(|s| s.keys.iter().map(|k| k.letter()).collect::<String>())
            .collect::<Vec<_>>()
            .join(" ")
    }

    fn score(notes: Vec<Note>) -> Score {
        Score {
            notes,
            tracks: vec![],
            ticks_per_beat: 480,
            tempo: vec![],
        }
    }

    #[test]
    fn c_major_scale_maps_to_middle_row() {
        let pitches = [60, 62, 64, 65, 67, 69, 71];
        let notes = pitches
            .iter()
            .enumerate()
            .map(|(i, &p)| n(i as u64 * 480, i as u64 * 480 + 480, p))
            .collect();
        let m = map(&score(notes), &Options::default());
        assert_eq!(letters(&m), "A S D F G H J");
        assert_eq!(m.transpose, 0);
    }

    #[test]
    fn g_major_is_transposed_to_c() {
        // G A B C D E F# G
        let pitches = [67, 69, 71, 72, 74, 76, 78, 79];
        let notes = pitches
            .iter()
            .enumerate()
            .map(|(i, &p)| n(i as u64 * 480, i as u64 * 480 + 480, p))
            .collect();
        let m = map(&score(notes), &Options::default());
        assert_eq!(m.snapped, 0);
        assert_eq!(letters(&m), "A S D F G H J Q");
    }

    #[test]
    fn ties_prefer_ending_on_do() {
        // Ode to Joy in G without any F#: both "no shift" and "G -> C" have no black keys.
        let pitches = [71, 71, 72, 74, 74, 72, 71, 69, 67, 67, 69, 71, 71, 69, 69, 67];
        let notes = pitches
            .iter()
            .enumerate()
            .map(|(i, &p)| n(i as u64 * 480, i as u64 * 480 + 480, p))
            .collect();
        let m = map(&score(notes), &Options::default());
        assert_eq!(letters(&m), "D D F G G F D S A A S D D S S A");
    }

    #[test]
    fn melody_takes_the_top_note_and_skips_notes_under_a_held_one() {
        let notes = vec![
            n(0, 480, 72),   // melody C5, held a beat
            n(0, 480, 48),   // bass together with it -> dropped (lower)
            n(120, 240, 55), // inner note while C5 is held -> dropped
            n(480, 960, 74), // D5
        ];
        let m = map(&score(notes), &Options::default());
        assert_eq!(m.steps.len(), 2);
    }

    #[test]
    fn chords_keep_at_most_three_keys() {
        let notes = vec![
            n(0, 480, 48),
            n(0, 480, 52),
            n(0, 480, 55),
            n(0, 480, 60),
            n(0, 480, 64),
        ];
        let m = map(
            &score(notes),
            &Options {
                mode: Mode::Chords,
                tracks: None,
            },
        );
        assert_eq!(m.steps.len(), 1);
        assert_eq!(m.steps[0].keys.len(), 3);
    }

    #[test]
    fn far_notes_fold_into_range() {
        let notes = vec![n(0, 480, 60), n(480, 960, 62), n(960, 1440, 64), n(1440, 1920, 108)];
        let m = map(&score(notes), &Options::default());
        assert_eq!(m.folded, 1);
        assert!(m
            .steps
            .iter()
            .all(|s| s.keys.iter().all(|k| (48..=83).contains(&k.pitch()))));
    }

    #[test]
    fn steps_keep_their_timing() {
        let notes = vec![n(0, 480, 60), n(480, 1440, 62)];
        let m = map(&score(notes), &Options::default());
        assert_eq!((m.steps[1].start, m.steps[1].end), (480, 1440));
    }

    #[test]
    fn seconds_follow_tempo_changes() {
        let mut s = score(vec![]);
        assert_eq!(s.seconds(960), 1.0);
        s.tempo = vec![(480, 1_000_000)];
        assert_eq!(s.seconds(960), 1.5);
    }

    #[test]
    fn track_filter() {
        let notes = vec![
            Note {
                start: 0,
                end: 1,
                pitch: 60,
                track: 0,
            },
            Note {
                start: 480,
                end: 960,
                pitch: 62,
                track: 1,
            },
        ];
        let m = map(
            &score(notes),
            &Options {
                mode: Mode::Melody,
                tracks: Some(vec![1]),
            },
        );
        assert_eq!(m.steps.len(), 1);
    }
}
