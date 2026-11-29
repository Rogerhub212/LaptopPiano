//! Visual feedback only: keys that sink when held, and a shake on a wrong key.
//! None of this touches practice progress. With system animations off, both jump
//! straight to their end state.

use eframe::egui::{Context, Id};
use laptoppiano_mapper::Key;

use crate::theme::motion::{PRESS_DOWN, PRESS_SCALE, PRESS_UP, SHAKE, SHAKE_KEYFRAMES};

/// Whether the system wants animations ("Show animations in Windows").
#[cfg(windows)]
pub fn enabled() -> bool {
    const SPI_GETCLIENTAREAANIMATION: u32 = 0x1042;
    #[link(name = "user32")]
    extern "system" {
        fn SystemParametersInfoW(action: u32, param: u32, value: *mut core::ffi::c_void, win_ini: u32) -> i32;
    }
    let mut on: i32 = 1;
    // SAFETY: SPI_GETCLIENTAREAANIMATION writes one BOOL (i32) to `value`.
    let ok = unsafe { SystemParametersInfoW(SPI_GETCLIENTAREAANIMATION, 0, (&mut on as *mut i32).cast(), 0) };
    ok == 0 || on != 0
}

/// Other systems: animate.
#[cfg(not(windows))]
pub fn enabled() -> bool {
    true
}

/// Scale of each of the 21 on-screen keys: `PRESS_SCALE` while held, eased back to 1
/// on release. Re-targets from wherever it is, so quick taps never jump.
pub fn key_scales(ctx: &Context, held: impl Fn(Key) -> bool, animate: bool) -> [f32; 21] {
    std::array::from_fn(|i| {
        let Some(key) = Key::from_index(i as u8) else {
            return 1.0;
        };
        let down = held(key);
        let target = if down { PRESS_SCALE } else { 1.0 };
        // A zero duration resets the animation to the target.
        let time = match (animate, down) {
            (false, _) => 0.0,
            (true, true) => PRESS_DOWN,
            (true, false) => PRESS_UP,
        };
        ctx.animate_value_with_time(Id::unique(("key-press", i)), target, time)
    })
}

/// Horizontal offset (px) of the shaking prompt, `elapsed` seconds after a wrong key.
/// Zero before and after the shake.
pub fn shake_offset(elapsed: f32) -> f32 {
    if !(0.0..SHAKE).contains(&elapsed) {
        return 0.0;
    }
    let t = elapsed / SHAKE;
    for pair in SHAKE_KEYFRAMES.windows(2) {
        let ((t0, x0), (t1, x1)) = (pair[0], pair[1]);
        if t <= t1 {
            return x0 + (x1 - x0) * (t - t0) / (t1 - t0);
        }
    }
    0.0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shake_hits_its_keyframes() {
        assert_eq!(shake_offset(-0.1), 0.0);
        assert_eq!(shake_offset(0.0), 0.0);
        for (t, x) in SHAKE_KEYFRAMES {
            if t < 1.0 {
                assert!((shake_offset(t * SHAKE) - x).abs() < 1e-4, "at {t}");
            }
        }
        assert_eq!(shake_offset(SHAKE), 0.0);
        assert_eq!(shake_offset(10.0), 0.0);
        // Between keyframes it moves linearly: halfway from -3 (15 %) to 3 (25 %) is 0.
        assert!(shake_offset(0.2 * SHAKE).abs() < 1e-4);
    }
}
