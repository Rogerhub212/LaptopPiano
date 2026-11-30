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

/// Scale of each of the 21 on-screen keys: shrinks towards `PRESS_SCALE` while held and
/// grows back to 1 on release, always moving on from the scale it shows right now, so
/// a press or release mid-way never jumps. The scales live in egui's memory between
/// frames.
pub fn key_scales(ctx: &Context, held: impl Fn(Key) -> bool, animate: bool) -> [f32; 21] {
    let id = Id::unique("key-press-scales");
    // Long pauses (the app sleeps when idle) count as one normal frame.
    let dt = ctx.input(|i| i.stable_dt).clamp(0.0, MAX_FRAME_DT);
    let previous: [f32; 21] = ctx.data(|d| d.get_temp(id)).unwrap_or([1.0; 21]);
    let mut moving = false;
    let scales = std::array::from_fn(|i| {
        let down = Key::from_index(i as u8).is_some_and(&held);
        let next = press_step(previous[i], down, dt, animate);
        moving |= next != target(down);
        next
    });
    ctx.data_mut(|d| d.insert_temp(id, scales));
    if moving {
        ctx.request_repaint();
    }
    scales
}

/// Longest frame time (s) one animation step may cover.
const MAX_FRAME_DT: f32 = 1.0 / 30.0;

fn target(down: bool) -> f32 {
    if down {
        PRESS_SCALE
    } else {
        1.0
    }
}

/// One frame of a key's press scale: from `current`, move `dt` seconds towards the
/// target at a constant speed (the full 1 -> `PRESS_SCALE` trip takes `PRESS_DOWN`,
/// the way back `PRESS_UP`). Without animation it jumps to the target.
pub fn press_step(current: f32, down: bool, dt: f32, animate: bool) -> f32 {
    let goal = target(down);
    if !animate {
        return goal;
    }
    let duration = if down { PRESS_DOWN } else { PRESS_UP };
    let step = (1.0 - PRESS_SCALE) / duration * dt.max(0.0);
    if current > goal {
        (current - step).max(goal)
    } else {
        (current + step).min(goal)
    }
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

    const DT: f32 = 1.0 / 60.0;

    /// Press for `down_frames`, release for `up_frames`, press again until settled; the
    /// scale must move by at most one frame's step each frame and never turn back
    /// except when the key changes direction.
    #[test]
    fn press_interrupted_both_ways_never_jumps() {
        let down_step = (1.0 - PRESS_SCALE) / PRESS_DOWN * DT;
        let up_step = (1.0 - PRESS_SCALE) / PRESS_UP * DT;
        // ~80 ms held, ~100 ms released (both stop mid-way), then held to the end.
        let plan: Vec<bool> = std::iter::repeat_n(true, 5)
            .chain(std::iter::repeat_n(false, 6))
            .chain(std::iter::repeat_n(true, 20))
            .collect();
        let mut value = 1.0;
        let mut was_down = None;
        for (frame, &down) in plan.iter().enumerate() {
            let next = press_step(value, down, DT, true);
            let delta = next - value;
            let max = if down { down_step } else { up_step };
            assert!(delta.abs() <= max + 1e-6, "frame {frame}: {value} -> {next}");
            // Pressed: never grows. Released: never shrinks.
            if down {
                assert!(delta <= 0.0, "frame {frame}: grew while held, {value} -> {next}");
            } else {
                assert!(delta >= 0.0, "frame {frame}: shrank after release, {value} -> {next}");
            }
            assert!(
                (PRESS_SCALE..=1.0).contains(&next),
                "frame {frame}: {next} out of range"
            );
            if was_down.is_some_and(|w| w != down) {
                // The change of direction starts from where the key was, not from an end.
                assert!(delta.abs() > 0.0 && delta.abs() <= max + 1e-6);
            }
            was_down = Some(down);
            value = next;
        }
        assert_eq!(value, PRESS_SCALE);
        // The case from review: released mid-shrink, the next frame is right next to it.
        let mid = (0..5).fold(1.0, |v, _| press_step(v, true, DT, true));
        assert!(mid > PRESS_SCALE && mid < 1.0);
        assert!((press_step(mid, false, DT, true) - mid).abs() <= up_step + 1e-6);
    }

    #[test]
    fn press_reaches_its_ends_on_time() {
        let frames = |down: bool, from: f32| {
            let mut v = from;
            let mut n = 0;
            while v != target(down) {
                v = press_step(v, down, DT, true);
                n += 1;
                assert!(n < 1000);
            }
            n
        };
        assert_eq!(frames(true, 1.0), (PRESS_DOWN / DT).ceil() as usize);
        assert_eq!(frames(false, PRESS_SCALE), (PRESS_UP / DT).ceil() as usize);
    }

    #[test]
    fn reduced_motion_jumps_to_the_end() {
        assert_eq!(press_step(1.0, true, DT, false), PRESS_SCALE);
        assert_eq!(press_step(0.98, false, DT, false), 1.0);
        assert_eq!(press_step(0.98, true, 0.0, true), 0.98);
    }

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
