//! Following along: which step you are on, and moving forward when you press the right keys.
//!
//! There is no clock. A step is done once every key in it has been pressed since the step
//! began (so a chord can be rolled). Wrong keys change nothing.

use std::collections::BTreeSet;

use crate::{Key, Step};

#[derive(Debug, Clone, Default)]
pub struct Practice {
    steps: Vec<Step>,
    pos: usize,
    pressed: BTreeSet<Key>,
}

impl Practice {
    pub fn new(steps: Vec<Step>) -> Practice {
        Practice {
            steps,
            pos: 0,
            pressed: BTreeSet::new(),
        }
    }

    pub fn len(&self) -> usize {
        self.steps.len()
    }

    pub fn is_empty(&self) -> bool {
        self.steps.is_empty()
    }

    /// Index of the current step (== len() when finished).
    pub fn position(&self) -> usize {
        self.pos
    }

    pub fn finished(&self) -> bool {
        self.pos >= self.steps.len()
    }

    pub fn current(&self) -> Option<&Step> {
        self.steps.get(self.pos)
    }

    /// Up to `n` steps after the current one.
    pub fn upcoming(&self, n: usize) -> &[Step] {
        let start = (self.pos + 1).min(self.steps.len());
        let end = (start + n).min(self.steps.len());
        &self.steps[start..end]
    }

    /// Keys of the current step already pressed (for chords).
    pub fn pressed(&self) -> &BTreeSet<Key> {
        &self.pressed
    }

    /// Register a key press. Returns true if this completed the step.
    pub fn press(&mut self, key: Key) -> bool {
        let Some(step) = self.steps.get(self.pos) else {
            return false;
        };
        if !step.keys.contains(&key) {
            return false;
        }
        self.pressed.insert(key);
        if step.keys.iter().all(|k| self.pressed.contains(k)) {
            self.pos += 1;
            self.pressed.clear();
            true
        } else {
            false
        }
    }

    pub fn back(&mut self) {
        self.pos = self.pos.saturating_sub(1);
        self.pressed.clear();
    }

    pub fn restart(&mut self) {
        self.seek(0);
    }

    pub fn seek(&mut self, pos: usize) {
        self.pos = pos.min(self.steps.len());
        self.pressed.clear();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn k(c: char) -> Key {
        Key::from_letter(c).unwrap()
    }

    fn practice() -> Practice {
        Practice::new(vec![
            Step {
                keys: vec![k('A')],
                ..Step::default()
            },
            Step {
                keys: vec![k('Z'), k('D')],
                ..Step::default()
            },
            Step {
                keys: vec![k('G')],
                ..Step::default()
            },
        ])
    }

    #[test]
    fn wrong_key_does_not_advance() {
        let mut p = practice();
        assert!(!p.press(k('S')));
        assert_eq!(p.position(), 0);
        assert!(p.press(k('A')));
        assert_eq!(p.position(), 1);
    }

    #[test]
    fn chord_needs_every_key() {
        let mut p = practice();
        p.press(k('A'));
        assert!(!p.press(k('D')));
        assert_eq!(p.position(), 1);
        assert!(p.press(k('Z')));
        assert_eq!(p.position(), 2);
        assert_eq!(p.upcoming(8).len(), 0);
        p.press(k('G'));
        assert!(p.finished());
        assert!(!p.press(k('G')));
    }

    #[test]
    fn back_and_restart() {
        let mut p = practice();
        p.press(k('A'));
        p.back();
        assert_eq!(p.position(), 0);
        p.back();
        assert_eq!(p.position(), 0);
        p.press(k('A'));
        p.restart();
        assert_eq!(p.position(), 0);
    }
}
