//! Built-in public-domain songs (traditional tunes and composers long dead), written out by
//! hand in [`crate::notation`]. Melodies only; the player supplies the rhythm.

pub struct BuiltinSong {
    pub title: &'static str,
    pub notes: &'static str,
}

pub const SONGS: &[BuiltinSong] = &[
    BuiltinSong {
        title: "小星星",
        notes: "C4 C4 G4 G4 A4 A4 G4 | F4 F4 E4 E4 D4 D4 C4 |
                G4 G4 F4 F4 E4 E4 D4 | G4 G4 F4 F4 E4 E4 D4 |
                C4 C4 G4 G4 A4 A4 G4 | F4 F4 E4 E4 D4 D4 C4",
    },
    BuiltinSong {
        title: "两只老虎",
        notes: "C4 D4 E4 C4 | C4 D4 E4 C4 | E4 F4 G4 | E4 F4 G4 |
                G4 A4 G4 F4 E4 C4 | G4 A4 G4 F4 E4 C4 | C4 G3 C4 | C4 G3 C4",
    },
    BuiltinSong {
        title: "欢乐颂",
        notes: "E4 E4 F4 G4 | G4 F4 E4 D4 | C4 C4 D4 E4 | E4 D4 D4 |
                E4 E4 F4 G4 | G4 F4 E4 D4 | C4 C4 D4 E4 | D4 C4 C4 |
                D4 D4 E4 C4 | D4 E4 F4 E4 C4 | D4 E4 F4 E4 D4 | C4 D4 G3 |
                E4 E4 F4 G4 | G4 F4 E4 D4 | C4 C4 D4 E4 | D4 C4 C4",
    },
    BuiltinSong {
        title: "致爱丽丝（开头）",
        notes: "E5 D#5 E5 D#5 E5 B4 D5 C5 | A4 C4 E4 A4 | B4 E4 G#4 B4 | C5 E4
                E5 D#5 E5 D#5 E5 B4 D5 C5 | A4 C4 E4 A4 | B4 E4 C5 B4 | A4",
    },
    BuiltinSong {
        title: "新年好",
        notes: "C4 C4 C4 G3 | E4 E4 E4 C4 | C4 E4 G4 G4 | F4 E4 D4 |
                D4 E4 F4 F4 | E4 D4 E4 C4 | C4 E4 D4 G3 | B3 D4 C4",
    },
    BuiltinSong {
        title: "生日快乐",
        notes: "G4 G4 A4 G4 C5 B4 | G4 G4 A4 G4 D5 C5 |
                G4 G4 G5 E5 C5 B4 A4 | F5 F5 E5 C5 D5 C5",
    },
    BuiltinSong {
        title: "铃儿响叮当",
        notes: "E4 E4 E4 | E4 E4 E4 | E4 G4 C4 D4 E4 |
                F4 F4 F4 F4 F4 E4 E4 E4 E4 D4 D4 E4 D4 G4 |
                E4 E4 E4 | E4 E4 E4 | E4 G4 C4 D4 E4 |
                F4 F4 F4 F4 F4 E4 E4 E4 G4 G4 F4 D4 C4",
    },
    BuiltinSong {
        title: "茉莉花（前半段）",
        notes: "E4 E4 G4 A4 C5 C5 A4 G4 G4 A4 G4 |
                E4 E4 G4 A4 C5 C5 A4 G4 G4 A4 G4 |
                G4 G4 G4 E4 G4 A4 A4 G4 |
                E4 D4 E4 G4 E4 D4 C4 C4 D4 C4",
    },
    BuiltinSong {
        title: "送别",
        notes: "G4 E4 G4 C5 | A4 C5 G4 | G4 C4 D4 E4 D4 C4 | D4 |
                G4 E4 G4 C5 B4 | A4 C5 G4 | G4 D4 E4 F4 B3 | C4 |
                A4 C5 C5 | B4 A4 B4 C5 | A4 B4 C5 A4 A4 G4 E4 C4 | D4 |
                G4 E4 G4 C5 B4 | A4 C5 G4 | G4 D4 E4 F4 B3 | C4",
    },
    BuiltinSong {
        title: "卡农（主题）",
        notes: "E5 D5 C5 B4 | A4 G4 A4 B4 | C5 B4 A4 G4 | F4 E4 F4 D4 |
                C4 E4 G4 F4 | E4 C4 E4 D4 | C4 A3 C4 G3 | F3 A3 G3 F3 |
                E5 D5 C5 B4 | A4 G4 A4 B4 | C5 B4 A4 G4 | F4 E4 F4 D4 | C4",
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
