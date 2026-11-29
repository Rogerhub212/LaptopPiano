//! Colour tokens: the one place the app's colours are defined.

use eframe::egui::Color32;

/// Window and panel background.
pub const BG: Color32 = Color32::from_rgb(0x1b, 0x1d, 0x23);
/// A key that is neither a target nor held.
pub const KEY_IDLE: Color32 = Color32::from_rgb(0x2c, 0x2f, 0x38);
/// Text on an idle key.
pub const KEY_TEXT: Color32 = Color32::from_rgb(0xe8, 0xe8, 0xec);
/// Secondary text: hints, labels, progress.
pub const DIM_TEXT: Color32 = Color32::from_rgb(0x8a, 0x8f, 0x9c);
/// The key(s) to press now.
pub const TARGET: Color32 = Color32::from_rgb(0xf5, 0x9e, 0x0b);
/// A key of the current chord that is already pressed.
pub const TARGET_DONE: Color32 = Color32::from_rgb(0x7c, 0x55, 0x10);
/// A key the player is holding down.
pub const HELD: Color32 = Color32::from_rgb(0x3b, 0x82, 0xf6);
/// Outline on the keys of the step after the current one.
pub const NEXT_RING: Color32 = Color32::from_rgb(0x8a, 0x6a, 0x2a);
/// Error messages (bad MIDI, failed transcription, save errors).
pub const ERROR: Color32 = Color32::from_rgb(0xf8, 0x71, 0x71);
/// Text on a target key.
pub const ON_TARGET: Color32 = Color32::BLACK;
