//! Built-in public-domain songs (traditional tunes and composers long dead), written out by
//! hand in [`crate::notation`]. Melodies only, with rhythm so they can be played back.

pub struct BuiltinSong {
    pub title: &'static str,
    pub notes: &'static str,
}

pub const SONGS: &[BuiltinSong] = &[
    BuiltinSong {
        title: "小星星",
        notes: "bpm=100
                C4 C4 G4 G4 | A4 A4 G4:2 | F4 F4 E4 E4 | D4 D4 C4:2 |
                G4 G4 F4 F4 | E4 E4 D4:2 | G4 G4 F4 F4 | E4 E4 D4:2 |
                C4 C4 G4 G4 | A4 A4 G4:2 | F4 F4 E4 E4 | D4 D4 C4:2",
    },
    BuiltinSong {
        title: "两只老虎",
        notes: "bpm=120
                C4 D4 E4 C4 | C4 D4 E4 C4 | E4 F4 G4:2 | E4 F4 G4:2 |
                G4:.5 A4:.5 G4:.5 F4:.5 E4 C4 | G4:.5 A4:.5 G4:.5 F4:.5 E4 C4 |
                C4 G3 C4:2 | C4 G3 C4:2",
    },
    BuiltinSong {
        title: "欢乐颂",
        notes: "bpm=120
                E4 E4 F4 G4 | G4 F4 E4 D4 | C4 C4 D4 E4 | E4:1.5 D4:.5 D4:2 |
                E4 E4 F4 G4 | G4 F4 E4 D4 | C4 C4 D4 E4 | D4:1.5 C4:.5 C4:2 |
                D4 D4 E4 C4 | D4 E4:.5 F4:.5 E4 C4 | D4 E4:.5 F4:.5 E4 D4 | C4 D4 G3:2 |
                E4 E4 F4 G4 | G4 F4 E4 D4 | C4 C4 D4 E4 | D4:1.5 C4:.5 C4:2",
    },
    BuiltinSong {
        title: "致爱丽丝（开头）",
        notes: "bpm=150
                E5:.5 D#5:.5 | E5:.5 D#5:.5 E5:.5 B4:.5 D5:.5 C5:.5 | A4 R:.5 C4:.5 E4:.5 A4:.5 |
                B4 R:.5 E4:.5 G#4:.5 B4:.5 | C5 R:.5 E4:.5 E5:.5 D#5:.5 |
                E5:.5 D#5:.5 E5:.5 B4:.5 D5:.5 C5:.5 | A4 R:.5 C4:.5 E4:.5 A4:.5 |
                B4 R:.5 E4:.5 C5:.5 B4:.5 | A4:3",
    },
    BuiltinSong {
        title: "新年好",
        notes: "bpm=132
                C4:.5 C4:.5 C4 G3 | E4:.5 E4:.5 E4 C4 | C4:.5 E4:.5 G4 G4 | F4:.5 E4:.5 D4:2 |
                D4:.5 E4:.5 F4 F4 | E4:.5 D4:.5 E4 C4 | C4:.5 E4:.5 D4 G3 | B3:.5 D4:.5 C4:2",
    },
    BuiltinSong {
        title: "生日快乐",
        notes: "bpm=100
                G4:.75 G4:.25 | A4 G4 C5 | B4:2 G4:.75 G4:.25 | A4 G4 D5 | C5:2 G4:.75 G4:.25 |
                G5 E5 C5 | B4 A4:2 | F5:.75 F5:.25 E5 C5 | D5 C5:2",
    },
    BuiltinSong {
        title: "铃儿响叮当",
        notes: "bpm=130
                E4 E4 E4:2 | E4 E4 E4:2 | E4 G4 C4:1.5 D4:.5 | E4:4 |
                F4 F4 F4:1.5 F4:.5 | F4 E4 E4 E4:.5 E4:.5 | E4 D4 D4 E4 | D4:2 G4:2 |
                E4 E4 E4:2 | E4 E4 E4:2 | E4 G4 C4:1.5 D4:.5 | E4:4 |
                F4 F4 F4 F4 | F4 E4 E4 E4 | G4 G4 F4 D4 | C4:4",
    },
    BuiltinSong {
        title: "茉莉花（前半段）",
        notes: "bpm=60
                E4:.5 E4:.25 G4:.25 A4:.25 C5:.25 C5:.25 A4:.25 | G4:.5 G4:.25 A4:.25 G4 |
                E4:.5 E4:.25 G4:.25 A4:.25 C5:.25 C5:.25 A4:.25 | G4:.5 G4:.25 A4:.25 G4 |
                G4:.5 G4:.5 G4:.5 E4:.25 G4:.25 | A4:.5 A4:.5 G4 |
                E4:.5 D4:.25 E4:.25 G4:.5 E4:.25 D4:.25 | C4:.5 C4:.25 D4:.25 C4",
    },
    BuiltinSong {
        title: "送别",
        notes: "bpm=80
                G4 E4:.5 G4:.5 C5:2 | A4 C5 G4:2 | G4 C4:.5 D4:.5 E4 D4:.5 C4:.5 | D4:4 |
                G4 E4:.5 G4:.5 C5:1.5 B4:.5 | A4 C5 G4:2 | G4 D4:.5 E4:.5 F4:1.5 B3:.5 | C4:4 |
                A4 C5 C5:2 | B4 A4:.5 B4:.5 C5:2 | A4:.5 B4:.5 C5:.5 A4:.5 A4:.5 G4:.5 E4:.5 C4:.5 | D4:4 |
                G4 E4:.5 G4:.5 C5:1.5 B4:.5 | A4 C5 G4:2 | G4 D4:.5 E4:.5 F4:1.5 B3:.5 | C4:4",
    },
    BuiltinSong {
        title: "卡农（主题）",
        notes: "bpm=72
                E5:2 D5:2 | C5:2 B4:2 | A4:2 G4:2 | A4:2 B4:2 |
                C5 B4 A4 G4 | F4 E4 F4 D4 | C4 E4 G4 F4 | E4 C4 E4 D4 |
                C4 A3 C4 G3 | F3 A3 G3 F3 |
                E5:2 D5:2 | C5:2 B4:2 | A4:2 G4:2 | A4:2 B4:2 | C5 B4 A4 G4 | F4 E4 F4 D4 | C4:4",
    },
];

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{map, notation, Options};

    #[test]
    fn all_songs_parse_and_map() {
        for song in SONGS {
            let score = notation::parse(song.notes).unwrap();
            let mapped = map(&score, &Options::default());
            assert_eq!(mapped.steps.len(), score.notes.len(), "{}", song.title);
        }
    }

    #[test]
    fn twinkle_starts_on_a() {
        let score = notation::parse(SONGS[0].notes).unwrap();
        let mapped = map(&score, &Options::default());
        let first: String = mapped.steps[..7].iter().map(|s| s.keys[0].letter()).collect();
        assert_eq!(first, "AAGGHHG");
    }
}
