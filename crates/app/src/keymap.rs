//! Which physical key plays which of the 21 notes. Defaults to Q–U / A–J / Z–M.

use eframe::egui::Key as EKey;
use laptoppiano_mapper::Key;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Keymap {
    /// Indexed by `Key::index()` (lowest note first).
    keys: [EKey; 21],
}

impl Default for Keymap {
    fn default() -> Keymap {
        let keys = std::array::from_fn(|i| {
            let letter = Key::from_index(i as u8).expect("21 keys").letter();
            EKey::from_name(&letter.to_string()).expect("letter keys exist")
        });
        Keymap { keys }
    }
}

impl Keymap {
    /// Build from saved key names; anything missing or unknown falls back to the default.
    pub fn from_names(names: &[String]) -> Keymap {
        let mut map = Keymap::default();
        if names.len() == 21 {
            for (slot, name) in map.keys.iter_mut().zip(names) {
                if let Some(k) = EKey::from_name(name) {
                    *slot = k;
                }
            }
        }
        map
    }

    pub fn names(&self) -> Vec<String> {
        self.keys.iter().map(|k| k.name().to_string()).collect()
    }

    pub fn is_default(&self) -> bool {
        *self == Keymap::default()
    }

    /// The note a physical key plays, if any.
    pub fn note(&self, pressed: EKey) -> Option<Key> {
        self.keys
            .iter()
            .position(|k| *k == pressed)
            .and_then(|i| Key::from_index(i as u8))
    }

    /// What to print on screen for a note: the key the player has to press.
    pub fn label(&self, note: Key) -> &'static str {
        self.keys[note.index() as usize].symbol_or_name()
    }

    /// Bind `pressed` to `note`. If another note already used that key, the two swap.
    pub fn assign(&mut self, note: Key, pressed: EKey) {
        let i = note.index() as usize;
        if let Some(j) = self.keys.iter().position(|k| *k == pressed) {
            self.keys.swap(i, j);
        } else {
            self.keys[i] = pressed;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_layout() {
        let map = Keymap::default();
        assert_eq!(map.note(EKey::A).map(|k| k.pitch()), Some(60));
        assert_eq!(map.note(EKey::Q).map(|k| k.pitch()), Some(72));
        assert_eq!(map.note(EKey::Num1), None);
        assert_eq!(map.label(Key::from_letter('Z').unwrap()), "Z");
    }

    #[test]
    fn assign_swaps_duplicates() {
        let mut map = Keymap::default();
        let a = Key::from_letter('A').unwrap();
        let s = Key::from_letter('S').unwrap();
        map.assign(a, EKey::S);
        assert_eq!(map.note(EKey::S), Some(a));
        assert_eq!(map.note(EKey::A), Some(s));
        map.assign(a, EKey::Semicolon);
        assert_eq!(map.note(EKey::Semicolon), Some(a));
        assert_eq!(map.note(EKey::S), None);
    }

    #[test]
    fn names_round_trip() {
        let mut map = Keymap::default();
        map.assign(Key::from_letter('A').unwrap(), EKey::Num1);
        assert_eq!(Keymap::from_names(&map.names()), map);
        assert_eq!(Keymap::from_names(&[]), Keymap::default());
    }

    /// The `keymap` array of a 0.1 `state.json` after rebinding: 21 egui key names,
    /// lowest note first. Do 1 and Re 1 swapped (A/S), low Si moved to `;`, high Do to `1`.
    const LEGACY_CUSTOM_KEYMAP: [&str; 21] = [
        "Z",
        "X",
        "C",
        "V",
        "B",
        "N",
        "Semicolon", // low row
        "S",
        "A",
        "D",
        "F",
        "G",
        "H",
        "J", // middle row
        "1",
        "W",
        "E",
        "R",
        "T",
        "Y",
        "U", // high row
    ];

    #[test]
    fn legacy_custom_keymap_is_restored() {
        let names: Vec<String> = LEGACY_CUSTOM_KEYMAP.iter().map(|s| s.to_string()).collect();
        let map = Keymap::from_names(&names);
        let key = |c| Key::from_letter(c).unwrap();
        assert!(!map.is_default());
        assert_eq!(map.note(EKey::S), Some(key('A')));
        assert_eq!(map.note(EKey::A), Some(key('S')));
        assert_eq!(map.note(EKey::Semicolon), Some(key('M')));
        assert_eq!(map.note(EKey::M), None);
        assert_eq!(map.note(EKey::Num1), Some(key('Q')));
        assert_eq!(map.note(EKey::Q), None);
        assert_eq!(map.note(EKey::J), Some(key('J')));
        assert_eq!(map.label(key('M')), ";");
        // Written back exactly as read.
        assert_eq!(map.names(), names);
    }
}
