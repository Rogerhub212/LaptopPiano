//! Pure drawing: the big prompt, the keyboard picture and jianpu numbers.
//! Nothing here changes app state; everything it shows is passed in.

use std::collections::BTreeSet;

use eframe::egui::{Align2, Color32, CornerRadius, FontId, Painter, Pos2, Rect, Stroke, StrokeKind, Vec2};
use laptoppiano_mapper::{Key, Practice, Row};

use crate::keymap::Keymap;
use crate::theme::{font, size, space, Palette};

/// How many upcoming steps to list next to the current one.
const UPCOMING: usize = 8;

/// The big prompt: current step in large keys, then the next few.
/// `shake_x` shifts the current step sideways (wrong-key feedback).
pub fn prompt(painter: &Painter, rect: Rect, practice: &Practice, keymap: &Keymap, p: &Palette, shake_x: f32) {
    let center = rect.center();
    if practice.is_empty() {
        painter.text(
            center,
            Align2::CENTER_CENTER,
            "随便按 Q–U、A–J、Z–M 试试，或者在左边选一首歌",
            FontId::proportional(font::EMPTY_HINT),
            p.dim_text,
        );
        return;
    }
    let Some(step) = practice.current() else {
        painter.text(
            center - Vec2::new(0.0, space::FINISHED_TITLE_LIFT),
            Align2::CENTER_CENTER,
            "弹完啦！",
            FontId::proportional(font::FINISHED_TITLE),
            p.finished_text,
        );
        painter.text(
            center + Vec2::new(0.0, space::FINISHED_HINT_DROP),
            Align2::CENTER_CENTER,
            "按 F5 或点「重新开始」再来一遍",
            FontId::proportional(font::FINISHED_HINT),
            p.dim_text,
        );
        return;
    };

    // Current step.
    let big = (rect.height() * size::PROMPT_KEY).clamp(size::PROMPT_KEY_MIN, size::PROMPT_KEY_MAX);
    let gap = big * size::PROMPT_GAP;
    let n = step.keys.len() as f32;
    let total_w = n * big + (n - 1.0) * gap;
    let top = rect.top() + rect.height() * size::PROMPT_TOP;
    let mut x = center.x - total_w / 2.0 + shake_x;
    for key in &step.keys {
        let r = Rect::from_min_size(Pos2::new(x, top), Vec2::splat(big));
        let done = practice.pressed().contains(key);
        let (fill, text, degree) = if done {
            (p.target_done, p.on_target_done, p.on_target_done)
        } else {
            (p.target, p.on_target, p.on_target_soft)
        };
        painter.rect_filled(r, CornerRadius::same((big * size::PROMPT_RADIUS) as u8), fill);
        painter.text(
            r.center() - Vec2::new(0.0, big * size::LABEL_LIFT),
            Align2::CENTER_CENTER,
            keymap.label(*key),
            FontId::proportional(big * 0.5),
            text,
        );
        draw_degree(
            painter,
            r.center() + Vec2::new(0.0, big * size::DEGREE_DROP),
            big * size::DEGREE,
            *key,
            degree,
        );
        x += big + gap;
    }

    // Upcoming steps.
    let upcoming = practice.upcoming(UPCOMING);
    if upcoming.is_empty() {
        painter.text(
            Pos2::new(center.x, top + big + space::LAST_STEP_HINT_DROP),
            Align2::CENTER_CENTER,
            "最后一个！",
            FontId::proportional(font::LAST_STEP_HINT),
            p.dim_text,
        );
        return;
    }
    let small = (big * size::UPCOMING_KEY).clamp(size::UPCOMING_KEY_MIN, size::UPCOMING_KEY_MAX);
    let sgap = small * size::UPCOMING_GAP;
    let widths: Vec<f32> = upcoming
        .iter()
        .map(|s| s.keys.len() as f32 * small + (s.keys.len() as f32 - 1.0) * space::XS)
        .collect();
    let row_w: f32 = widths.iter().sum::<f32>() + sgap * (widths.len() as f32 - 1.0);
    let y = top + big + small * 0.9;
    painter.text(
        Pos2::new(center.x - row_w / 2.0, y - space::UPCOMING_LABEL_GAP),
        Align2::LEFT_BOTTOM,
        "接下来",
        FontId::proportional(font::LABEL),
        p.dim_text,
    );
    let mut x = center.x - row_w / 2.0;
    for (i, (s, w)) in upcoming.iter().zip(&widths).enumerate() {
        let fade = 1.0 - i as f32 / (UPCOMING as f32 + 2.0);
        let mut kx = x;
        for key in &s.keys {
            let r = Rect::from_min_size(Pos2::new(kx, y), Vec2::splat(small));
            painter.rect_filled(
                r,
                CornerRadius::same(space::UPCOMING_RADIUS),
                p.key_idle.gamma_multiply(fade.max(0.5)),
            );
            painter.text(
                r.center() - Vec2::new(0.0, small * size::LABEL_LIFT),
                Align2::CENTER_CENTER,
                keymap.label(*key),
                FontId::proportional(small * 0.42),
                p.key_text.gamma_multiply(fade),
            );
            draw_degree(
                painter,
                r.center() + Vec2::new(0.0, small * size::DEGREE_DROP),
                small * size::DEGREE,
                *key,
                p.dim_text.gamma_multiply(fade),
            );
            kx += small + space::XS;
        }
        x += w + sgap;
    }
}

/// Picture of the three keyboard rows, staggered like a real keyboard.
/// `scales` sizes each key (indexed by `Key::index()`), so held keys can sink.
pub fn keyboard(
    painter: &Painter,
    rect: Rect,
    practice: &Practice,
    keymap: &Keymap,
    held: &BTreeSet<Key>,
    scales: &[f32; 21],
    p: &Palette,
) {
    let targets: Vec<Key> = practice.current().map(|s| s.keys.clone()).unwrap_or_default();
    let next: Vec<Key> = practice.upcoming(1).first().map(|s| s.keys.clone()).unwrap_or_default();

    let side = (rect.width() / size::KEYBOARD_COLS)
        .min(rect.height() / size::KEYBOARD_ROWS)
        .min(size::KEYBOARD_KEY_MAX);
    let gap = side * size::KEYBOARD_GAP;
    let rows = [(Row::High, 0.0), (Row::Middle, 0.3), (Row::Low, 0.8)];
    let block_w = 7.0 * side + 6.0 * gap + 0.8 * side;
    let left = rect.center().x - block_w / 2.0;
    let top = rect.center().y - (3.0 * side + 2.0 * gap) / 2.0;
    for (r, (row, offset)) in rows.iter().enumerate() {
        let y = top + r as f32 * (side + gap);
        painter.text(
            Pos2::new(left + offset * side - space::M, y + side / 2.0),
            Align2::RIGHT_CENTER,
            row.name(),
            FontId::proportional(font::LABEL),
            p.dim_text,
        );
        for (i, key) in Key::all().filter(|k| k.row() == *row).enumerate() {
            let x = left + offset * side + i as f32 * (side + gap);
            let k = side * scales[key.index() as usize];
            let kr = Rect::from_center_size(Pos2::new(x + side / 2.0, y + side / 2.0), Vec2::splat(k));
            let is_held = held.contains(&key);
            let target = targets.contains(&key) && !practice.pressed().contains(&key);
            let (fill, text, degree) = if is_held {
                (p.held, p.on_held, p.on_held)
            } else if target {
                (p.target, p.on_target, p.on_target_soft)
            } else {
                (p.key_idle, p.key_text, p.dim_text)
            };
            let radius = CornerRadius::same((k * size::KEY_RADIUS) as u8);
            painter.rect_filled(kr, radius, fill);
            if next.contains(&key) && !target {
                painter.rect_stroke(kr, radius, Stroke::new(2.0, p.next_ring), StrokeKind::Inside);
            }
            painter.text(
                kr.left_top() + Vec2::new(k * size::KEY_INSET.0, k * size::KEY_INSET.1),
                Align2::LEFT_TOP,
                keymap.label(key),
                FontId::proportional(k * size::KEYBOARD_LABEL),
                text,
            );
            draw_degree(
                painter,
                kr.center() + Vec2::new(k * size::KEYBOARD_DEGREE_AT.0, k * size::KEYBOARD_DEGREE_AT.1),
                k * size::KEYBOARD_DEGREE,
                key,
                degree,
            );
        }
    }
}

/// Jianpu number with octave dots: dot above = high row, dot below = low row.
fn draw_degree(painter: &Painter, center: Pos2, size: f32, key: Key, color: Color32) {
    painter.text(
        center,
        Align2::CENTER_CENTER,
        key.degree().to_string(),
        FontId::proportional(size * 1.6),
        color,
    );
    let dot = size * 0.16;
    match key.row() {
        Row::High => {
            painter.circle_filled(center - Vec2::new(0.0, size * 1.05), dot, color);
        }
        Row::Low => {
            painter.circle_filled(center + Vec2::new(0.0, size * 1.05), dot, color);
        }
        Row::Middle => {}
    }
}
