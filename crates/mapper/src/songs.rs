//! Built-in public-domain songs with authentic rhythms, durations, tempos, and left-hand accompaniment.

pub struct BuiltinSong {
    pub title: &'static str,
    pub subtitle: &'static str,
    pub bpm: f32,
    pub beats_per_bar: u8,
    /// Right-hand melody with explicit beat durations (`C4:1`, `D4:0.5`, `R:0.5`).
    pub notes: &'static str,
    /// Optional left-hand accompaniment aligned to the same beat grid.
    pub accompaniment: &'static str,
}

pub const SONGS: &[BuiltinSong] = &[
    BuiltinSong {
        title: "卡农（主题）",
        subtitle: "C 大调 · 抒情慢板 · 适合体验延音踏板",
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
        title: "致爱丽丝（开头）",
        subtitle: "A 小调 · 3/8 拍 · 含 D# / G# 半音",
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
        subtitle: "C 大调 · 纯白键零门槛入门",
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
    BuiltinSong {
        title: "送别",
        subtitle: "C 大调 · 抒情慢板 · 长短拍对比明显",
        bpm: 78.0,
        beats_per_bar: 4,
        notes: "G4:1 E4:0.5 G4:0.5 C5:2 | A4:1 C5:1 G4:2 |
                G4:1 C4:0.5 D4:0.5 E4:1 D4:0.5 C4:0.5 | D4:4 |
                G4:1 E4:0.5 G4:0.5 C5:1.5 B4:0.5 | A4:1 C5:1 G4:2 |
                G4:1 D4:0.5 E4:0.5 F4:1.5 B3:0.5 | C4:4",
        accompaniment: "C3:2 E3:2 | F3:2 C3:2 |
                        C3:2 A3:2 | G3:4 |
                        C3:2 E3:2 | F3:2 C3:2 |
                        G3:2 G3:2 | C3+G3:4",
    },
    BuiltinSong {
        title: "欢乐颂",
        subtitle: "C 大调 · 贝多芬第九交响曲主题",
        bpm: 100.0,
        beats_per_bar: 4,
        notes: "E4:1 E4:1 F4:1 G4:1 | G4:1 F4:1 E4:1 D4:1 |
                C4:1 C4:1 D4:1 E4:1 | E4:1.5 D4:0.5 D4:2 |
                E4:1 E4:1 F4:1 G4:1 | G4:1 F4:1 E4:1 D4:1 |
                C4:1 C4:1 D4:1 E4:1 | D4:1.5 C4:0.5 C4:2",
        accompaniment: "C3:2 G3:2 | G3:2 G3:2 |
                        C3:2 G3:2 | G3:4 |
                        C3:2 G3:2 | G3:2 G3:2 |
                        C3:2 G3:2 | G3:2 C3+G3:2",
    },
    BuiltinSong {
        title: "茉莉花（前半段）",
        subtitle: "C 五声调式 · 悠扬东方旋律",
        bpm: 86.0,
        beats_per_bar: 4,
        notes: "E4:1 E4:0.5 G4:0.5 A4:0.5 C5:0.5 C5:0.5 A4:0.5 | G4:1 G4:0.5 A4:0.5 G4:2 |
                E4:1 E4:0.5 G4:0.5 A4:0.5 C5:0.5 C5:0.5 A4:0.5 | G4:1 G4:0.5 A4:0.5 G4:2 |
                G4:1 G4:1 G4:1 E4:0.5 G4:0.5 | A4:1 A4:1 G4:2 |
                E4:1 D4:0.5 E4:0.5 G4:1 E4:0.5 D4:0.5 | C4:1 C4:0.5 D4:0.5 C4:2",
        accompaniment: "C3:2 A3:2 | G3:2 C3:2 |
                        C3:2 A3:2 | G3:2 C3:2 |
                        C3:2 E3:2 | F3:2 C3:2 |
                        G3:2 G3:2 | C3+G3:4",
    },
    BuiltinSong {
        title: "两只老虎",
        subtitle: "C 大调 · 欢快四拍",
        bpm: 104.0,
        beats_per_bar: 4,
        notes: "C4:1 D4:1 E4:1 C4:1 | C4:1 D4:1 E4:1 C4:1 |
                E4:1 F4:1 G4:2 | E4:1 F4:1 G4:2 |
                G4:0.5 A4:0.5 G4:0.5 F4:0.5 E4:1 C4:1 |
                G4:0.5 A4:0.5 G4:0.5 F4:0.5 E4:1 C4:1 |
                C4:1 G3:1 C4:2 | C4:1 G3:1 C4:2",
        accompaniment: "C3:2 G3:2 | C3:2 G3:2 |
                        C3:2 G3:2 | C3:2 G3:2 |
                        C3:2 C3:2 | C3:2 C3:2 |
                        C3:2 C3:2 | C3:2 C3+G3:2",
    },
    BuiltinSong {
        title: "生日快乐",
        subtitle: "C 大调 · 3/4 拍三拍子律动",
        bpm: 96.0,
        beats_per_bar: 3,
        notes: "G4:0.75 G4:0.25 | A4:1 G4:1 C5:1 | B4:2 G4:0.75 G4:0.25 |
                A4:1 G4:1 D5:1 | C5:2 G4:0.75 G4:0.25 |
                G5:1 E5:1 C5:1 | B4:1 A4:1 F5:0.75 F5:0.25 |
                E5:1 C5:1 D5:1 | C5:2",
        accompaniment: "R:1 | C3+G3:3 | G3:3 |
                        G3:3 | C3+G3:3 |
                        C3+G3:3 | F3+C4:3 |
                        G3:3 | C3+G3:2",
    },
    BuiltinSong {
        title: "铃儿响叮当",
        subtitle: "C 大调 · 轻快附点与八分音符",
        bpm: 112.0,
        beats_per_bar: 4,
        notes: "E4:1 E4:1 E4:2 | E4:1 E4:1 E4:2 |
                E4:1 G4:1 C4:1.5 D4:0.5 | E4:4 |
                F4:1 F4:1 F4:1.5 F4:0.5 | F4:1 E4:1 E4:1 E4:0.5 E4:0.5 |
                E4:1 D4:1 D4:1 E4:1 | D4:2 G4:2 |
                E4:1 E4:1 E4:2 | E4:1 E4:1 E4:2 |
                E4:1 G4:1 C4:1.5 D4:0.5 | E4:4 |
                F4:1 F4:1 F4:1.5 F4:0.5 | F4:1 E4:1 E4:1 E4:0.5 E4:0.5 |
                G4:1 G4:1 F4:1 D4:1 | C4:4",
        accompaniment: "C3:2 G3:2 | C3:2 G3:2 |
                        C3:2 G3:2 | C3:4 |
                        F3:2 F3:2 | C3:2 C3:2 |
                        D3:2 G3:2 | G3:4 |
                        C3:2 G3:2 | C3:2 G3:2 |
                        C3:2 G3:2 | C3:4 |
                        F3:2 F3:2 | C3:2 C3:2 |
                        G3:2 G3:2 | C3+G3:4",
    },
    BuiltinSong {
        title: "新年好",
        subtitle: "C 大调 · 3/4 拍圆舞曲节奏",
        bpm: 102.0,
        beats_per_bar: 3,
        notes: "C4:0.5 C4:0.5 C4:1 G3:1 | E4:0.5 E4:0.5 E4:1 C4:1 |
                C4:0.5 E4:0.5 G4:1 G4:1 | F4:0.5 E4:0.5 D4:2 |
                D4:0.5 E4:0.5 F4:1 F4:1 | E4:0.5 D4:0.5 E4:1 C4:1 |
                C4:0.5 E4:0.5 D4:1 G3:1 | B3:0.5 D4:0.5 C4:2",
        accompaniment: "C3:3 | C3:3 | C3:3 | G3:3 |
                        F3:3 | C3:3 | G3:3 | C3+G3:3",
    },
];

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{map_timeline, notation, KeyLayout, TimelineOptions};

    #[test]
    fn all_songs_parse_and_map_to_timeline() {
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
}
