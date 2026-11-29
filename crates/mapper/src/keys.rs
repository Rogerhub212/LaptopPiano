//! The 3 × 7 white-key layout.
//!
//! | Row    | Keys          | Notes            | MIDI    |
//! |--------|---------------|------------------|---------|
//! | top    | Q W E R T Y U | high C D E F G A B | 72–83 |
//! | middle | A S D F G H J | middle C D E F G A B | 60–71 |
//! | bottom | Z X C V B N M | low C D E F G A B  | 48–59 |

/// Semitone offsets of the seven white keys inside an octave.
pub const WHITE_OFFSETS: [u8; 7] = [0, 2, 4, 5, 7, 9, 11];

/// Lowest playable MIDI pitch (C3).
pub const LOWEST: u8 = 48;
/// Highest playable MIDI pitch (B5).
pub const HIGHEST: u8 = 83;

const LETTERS: [[char; 7]; 3] = [
    ['Z', 'X', 'C', 'V', 'B', 'N', 'M'],
    ['A', 'S', 'D', 'F', 'G', 'H', 'J'],
    ['Q', 'W', 'E', 'R', 'T', 'Y', 'U'],
];

/// Which row of the keyboard (and which octave).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub enum Row {
    Low = 0,
    Middle = 1,
    High = 2,
}

impl Row {
    /// Chinese label shown next to the row: 高音 / 中音 / 低音.
    pub fn name(self) -> &'static str {
        match self {
            Row::High => "高音",
            Row::Middle => "中音",
            Row::Low => "低音",
        }
    }
}

/// One of the 21 note keys. Ordered from lowest to highest pitch.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct Key(u8);

impl Key {
    /// All 21 keys, lowest pitch first.
    pub fn all() -> impl Iterator<Item = Key> {
        (0..21).map(Key)
    }

    /// Key from its index 0..21 (0 = Z, 7 = A, 14 = Q).
    pub fn from_index(index: u8) -> Option<Key> {
        (index < 21).then_some(Key(index))
    }

    pub fn index(self) -> u8 {
        self.0
    }

    pub fn row(self) -> Row {
        match self.0 / 7 {
            0 => Row::Low,
            1 => Row::Middle,
            _ => Row::High,
        }
    }

    /// Scale degree 1..=7 (do re mi fa sol la si), as written in jianpu.
    pub fn degree(self) -> u8 {
        self.0 % 7 + 1
    }

    pub fn letter(self) -> char {
        LETTERS[(self.0 / 7) as usize][(self.0 % 7) as usize]
    }

    pub fn from_letter(c: char) -> Option<Key> {
        let c = c.to_ascii_uppercase();
        LETTERS.iter().flatten().position(|&l| l == c).map(|i| Key(i as u8))
    }

    /// The MIDI pitch this key plays.
    pub fn pitch(self) -> u8 {
        LOWEST + (self.0 / 7) * 12 + WHITE_OFFSETS[(self.0 % 7) as usize]
    }

    /// The key for a white-key pitch inside the playable range.
    pub fn from_pitch(pitch: u8) -> Option<Key> {
        if !(LOWEST..=HIGHEST).contains(&pitch) {
            return None;
        }
        let rel = pitch - LOWEST;
        let degree = WHITE_OFFSETS.iter().position(|&o| o == rel % 12)?;
        Some(Key((rel / 12) * 7 + degree as u8))
    }

    /// Solfège name, e.g. "do".
    pub fn solfege(self) -> &'static str {
        ["do", "re", "mi", "fa", "sol", "la", "si"][(self.0 % 7) as usize]
    }
}

/// True when the pitch class is a black key.
pub fn is_black(pitch: u8) -> bool {
    matches!(pitch % 12, 1 | 3 | 6 | 8 | 10)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn layout_round_trips() {
        for key in Key::all() {
            assert_eq!(Key::from_letter(key.letter()), Some(key));
            assert_eq!(Key::from_pitch(key.pitch()), Some(key));
        }
        assert_eq!(Key::from_letter('a').unwrap().pitch(), 60);
        assert_eq!(Key::from_letter('Z').unwrap().pitch(), 48);
        assert_eq!(Key::from_letter('U').unwrap().pitch(), 83);
        assert_eq!(Key::from_pitch(61), None);
    }

    #[test]
    fn row_names() {
        assert_eq!(Row::High.name(), "高音");
        assert_eq!(Row::Middle.name(), "中音");
        assert_eq!(Row::Low.name(), "低音");
        assert_eq!(Key::from_letter('Q').unwrap().row().name(), "高音");
        assert_eq!(Key::from_letter('Z').unwrap().row().name(), "低音");
    }
}
