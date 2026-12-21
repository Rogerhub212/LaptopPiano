//! Curated built-in piano repertoire: 5 public-domain classics with authentic rhythms,
//! expressive durations, tempos, and left-hand piano accompaniment.

pub struct BuiltinSong {
    pub title: &'static str,
    pub subtitle: &'static str,
    pub bpm: f32,
    pub beats_per_bar: u8,
    /// Right-hand melody with explicit beat durations (`C4:1`, `D4:0.5`, `R:0.5`).
    pub notes: &'static str,
    /// Left-hand piano accompaniment aligned to the same beat grid.
    pub accompaniment: &'static str,
}

pub const SONGS: &[BuiltinSong] = &[
    BuiltinSong {
        title: "月光奏鸣曲",
        subtitle: "Beethoven · C# Minor · 56 BPM",
        bpm: 56.0,
        beats_per_bar: 4,
        notes: "R:4 | R:4 | R:3 G#4:0.75 G#4:0.25 | G#4:3 G#4:0.75 G#4:0.25 |
                G#4:2 A4:2 | G#4:1 F#4:1 B4:1 A4:1 | G#4:3 G#4:0.75 G#4:0.25 |
                G#4:2 A4:1.5 A4:0.5 | G#4:2 F#4:2 | E4:4",
        accompaniment: "C#3:0.33 G#3:0.33 C#4:0.34 C#3:0.33 G#3:0.33 C#4:0.34 C#3:0.33 G#3:0.33 C#4:0.34 C#3:0.33 G#3:0.33 C#4:0.34 |
                        B2:0.33 G#3:0.33 C#4:0.34 B2:0.33 G#3:0.33 C#4:0.34 B2:0.33 G#3:0.33 C#4:0.34 B2:0.33 G#3:0.33 C#4:0.34 |
                        A2:0.33 E3:0.33 A3:0.34 A2:0.33 E3:0.33 A3:0.34 F#2:0.33 D3:0.33 A3:0.34 F#2:0.33 D3:0.33 A3:0.34 |
                        G#2:0.33 C#3:0.33 G#3:0.34 G#2:0.33 C#3:0.33 G#3:0.34 G#2:0.33 D#3:0.33 F#3:0.34 G#2:0.33 D#3:0.33 F#3:0.34 |
                        C#3:0.33 E3:0.33 G#3:0.34 C#3:0.33 E3:0.33 G#3:0.34 A2:0.33 E3:0.33 A3:0.34 A2:0.33 E3:0.33 A3:0.34 |
                        B2:0.33 E3:0.33 G#3:0.34 B2:0.33 D#3:0.33 F#3:0.34 B2:0.33 E3:0.33 G#3:0.34 B2:0.33 D#3:0.33 F#3:0.34 |
                        E3:0.33 G#3:0.33 B3:0.34 E3:0.33 G#3:0.33 B3:0.34 E3:0.33 G#3:0.33 B3:0.34 E3:0.33 G#3:0.33 B3:0.34 |
                        C#3:0.33 G#3:0.33 C#4:0.34 C#3:0.33 G#3:0.33 C#4:0.34 F#2:0.33 C#3:0.33 A3:0.34 F#2:0.33 C#3:0.33 A3:0.34 |
                        G#2:0.33 C#3:0.33 G#3:0.34 G#2:0.33 C#3:0.33 G#3:0.34 G#2:0.33 D#3:0.33 F#3:0.34 G#2:0.33 D#3:0.33 F#3:0.34 |
                        C#3+G#3+C#4:4",
    },
    BuiltinSong {
        title: "G 大调小步舞曲",
        subtitle: "Petzold (attr. J. S. Bach) · G Major · 112 BPM",
        bpm: 112.0,
        beats_per_bar: 3,
        notes: "D5:1 G4:0.5 A4:0.5 B4:0.5 C5:0.5 | D5:1 G4:1 G4:1 |
                E5:1 C5:0.5 D5:0.5 E5:0.5 F#5:0.5 | G5:1 G4:1 G4:1 |
                C5:1 D5:0.5 C5:0.5 B4:0.5 A4:0.5 | B4:1 C5:0.5 B4:0.5 A4:0.5 G4:0.5 |
                F#4:1 G4:0.5 A4:0.5 B4:0.5 G4:0.5 | A4:3 |
                D5:1 G4:0.5 A4:0.5 B4:0.5 C5:0.5 | D5:1 G4:1 G4:1 |
                E5:1 C5:0.5 D5:0.5 E5:0.5 F#5:0.5 | G5:1 G4:1 G4:1 |
                C5:1 D5:0.5 C5:0.5 B4:0.5 A4:0.5 | B4:1 C5:0.5 B4:0.5 A4:0.5 G4:0.5 |
                A4:1 B4:0.5 A4:0.5 G4:0.5 F#4:0.5 | G4:3",
        // Left hand follows the Bach-Gesellschaft text (Mutopia, anna-magdalena-04.ly).
        accompaniment: "G3+B3+D4:2 A3:1 | B3:3 | C4:3 | B3:3 |
                        A3:3 | G3:3 | D4:1 B3:1 G3:1 | D4:1 D3:0.5 C4:0.5 B3:0.5 A3:0.5 |
                        B3:2 A3:1 | G3:1 B3:1 G3:1 | C4:3 | B3:1 C4:0.5 B3:0.5 A3:0.5 G3:0.5 |
                        A3:2 F#3:1 | G3:2 B3:1 | C4:1 D4:1 D3:1 | G3:2 G2:1",
    },
    BuiltinSong {
        title: "卡农",
        subtitle: "Pachelbel · C Major · 72 BPM",
        bpm: 72.0,
        beats_per_bar: 4,
        notes: "E5:1 D5:1 C5:1 B4:1 | A4:1 G4:1 A4:1 B4:1 |
                C5:0.5 B4:0.5 C5:0.5 C4:0.5 B3:0.5 G4:0.5 D4:0.5 E4:0.5 |
                F4:0.5 A4:0.5 G4:0.5 F4:0.5 E4:0.5 D4:0.5 E4:0.5 G4:0.5 |
                E5:1 D5:1 C5:1 B4:1 | A4:1 G4:1 A4:1 B4:1 | C5:3",
        accompaniment: "C3:1 G3:1 G3:1 D4:1 | A3:1 E4:1 E3:1 B3:1 |
                        F3:1 C4:1 C3:1 G3:1 | F3:1 C4:1 G3:1 D4:1 |
                        C3:1 G3:1 G3:1 D4:1 | A3:1 E4:1 E3:1 B3:1 | C3+G3+C4:3",
    },
    BuiltinSong {
        title: "致爱丽丝",
        subtitle: "Beethoven · A Minor · 92 BPM",
        bpm: 92.0,
        beats_per_bar: 3,
        notes: "E5:0.5 D#5:0.5 | E5:0.5 D#5:0.5 E5:0.5 B4:0.5 D5:0.5 C5:0.5 |
                A4:1.5 C4:0.5 E4:0.5 A4:0.5 | B4:1.5 E4:0.5 G#4:0.5 B4:0.5 | C5:1.5 E4:0.5
                E5:0.5 D#5:0.5 | E5:0.5 D#5:0.5 E5:0.5 B4:0.5 D5:0.5 C5:0.5 |
                A4:1.5 C4:0.5 E4:0.5 A4:0.5 | B4:1.5 E4:0.5 C5:0.5 B4:0.5 | A4:2.5",
        accompaniment: "R:1 | R:3 |
                        A3:0.5 E3:0.5 A3:0.5 R:1.5 | E3:0.5 G#3:0.5 B3:0.5 R:1.5 | A3:0.5 E3:0.5 A3:0.5 R:1.5 |
                        R:3 |
                        A3:0.5 E3:0.5 A3:0.5 R:1.5 | E3:0.5 G#3:0.5 B3:0.5 R:1.5 | A3+C4:2.5",
    },
    BuiltinSong {
        title: "小星星",
        subtitle: "Mozart · C Major · 96 BPM",
        bpm: 96.0,
        beats_per_bar: 4,
        notes: "C4:1 C4:1 G4:1 G4:1 | A4:1 A4:1 G4:2 |
                F4:1 F4:1 E4:1 E4:1 | D4:1 D4:1 C4:2 |
                G4:1 G4:1 F4:1 F4:1 | E4:1 E4:1 D4:2 |
                G4:1 G4:1 F4:1 F4:1 | E4:1 E4:1 D4:2 |
                C4:1 C4:1 G4:1 G4:1 | A4:1 A4:1 G4:2 |
                F4:1 F4:1 E4:1 E4:1 | D4:1 D4:1 C4:2",
        accompaniment: "C3:2 G3:2 | F3:2 C3:2 |
                        F3:2 C3:2 | G3:2 C3:2 |
                        C3:2 F3:2 | C3:2 G3:2 |
                        C3:2 F3:2 | C3:2 G3:2 |
                        C3:2 G3:2 | F3:2 C3:2 |
                        F3:2 C3:2 | G3:2 C3+E3:2",
    },
];

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{map_timeline, notation, KeyLayout, TimelineOptions};

    #[test]
    fn all_songs_parse_and_map_to_timeline() {
        assert_eq!(SONGS.len(), 5);
        for song in SONGS {
            let score =
                notation::parse_song(song.notes, song.accompaniment, song.bpm, song.beats_per_bar).expect(song.title);
            let mapped = map_timeline(
                &score,
                &TimelineOptions {
                    layout: KeyLayout::Chromatic36,
                    tracks: None,
                    keep_original_key: true,
                },
            );
            assert!(!mapped.notes.is_empty(), "{}", song.title);
            assert!(mapped.total_ms > 1000.0, "{}", song.title);
        }
    }

    #[test]
    fn minuet_in_g_fills_every_three_four_bar_in_both_hands() {
        let song = SONGS.iter().find(|s| s.title == "G 大调小步舞曲").unwrap();
        assert_eq!(song.beats_per_bar, 3);
        for part in [song.notes, song.accompaniment] {
            let bars: Vec<f32> = part
                .split('|')
                .map(|bar| {
                    bar.split_whitespace()
                        .map(|tok| tok.rsplit(':').next().unwrap().parse::<f32>().unwrap())
                        .sum()
                })
                .collect();
            assert_eq!(bars.len(), 16);
            for (i, beats) in bars.iter().enumerate() {
                assert!((beats - 3.0).abs() < 1e-6, "bar {} has {beats} beats", i + 1);
            }
        }
    }

    /// Pitches of each bar, durations dropped: `"D4:1 D3:0.5"` -> `"D4 D3"`.
    fn bar_pitches(part: &str) -> Vec<String> {
        part.split('|')
            .map(|bar| {
                bar.split_whitespace()
                    .map(|tok| tok.split(':').next().unwrap())
                    .collect::<Vec<_>>()
                    .join(" ")
            })
            .collect()
    }

    #[test]
    fn minuet_in_g_matches_the_bach_gesellschaft_text_bar_by_bar() {
        // Mutopia "Menuet in G", BWV Anh. 114 (anna-magdalena-04.ly), first half, grace note omitted.
        let song = SONGS.iter().find(|s| s.title == "G 大调小步舞曲").unwrap();
        let right = [
            "D5 G4 A4 B4 C5",
            "D5 G4 G4",
            "E5 C5 D5 E5 F#5",
            "G5 G4 G4",
            "C5 D5 C5 B4 A4",
            "B4 C5 B4 A4 G4",
            "F#4 G4 A4 B4 G4",
            "A4",
            "D5 G4 A4 B4 C5",
            "D5 G4 G4",
            "E5 C5 D5 E5 F#5",
            "G5 G4 G4",
            "C5 D5 C5 B4 A4",
            "B4 C5 B4 A4 G4",
            "A4 B4 A4 G4 F#4",
            "G4",
        ];
        let left = [
            "G3+B3+D4 A3",
            "B3",
            "C4",
            "B3",
            "A3",
            "G3",
            "D4 B3 G3",
            "D4 D3 C4 B3 A3",
            "B3 A3",
            "G3 B3 G3",
            "C4",
            "B3 C4 B3 A3 G3",
            "A3 F#3",
            "G3 B3",
            "C4 D4 D3",
            "G3 G2",
        ];
        assert_eq!(bar_pitches(song.notes), right);
        assert_eq!(bar_pitches(song.accompaniment), left);
    }
}
