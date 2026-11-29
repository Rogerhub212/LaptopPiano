//! Pure drawing: the big prompt, the keyboard picture and jianpu numbers.
//! Nothing here changes app state; everything it shows is passed in.

use std::collections::BTreeSet;

use eframe::egui::{Align2, Color32, CornerRadius, FontId, Painter, Pos2, Rect, Stroke, StrokeKind, Vec2};
use laptoppiano_mapper::{Key, Practice, Row};

use crate::keymap::Keymap;
use crate::theme::{DIM_TEXT, HELD, KEY_IDLE, KEY_TEXT, NEXT_RING, ON_TARGET, TARGET, TARGET_DONE};

/// How many upcoming steps to list next to the current one.
const UPCOMING: usize = 8;

/// The big prompt: current step in large keys, then the next few.
pub fn prompt(painter: &Painter, rect: Rect, practice: &Practice, keymap: &Keymap) {
    let center = rect.center();
    if practice.is_empty() {
        painter.text(
            center,
            Align2::CENTER_CENTER,
            "随便按 Q–U、A–J、Z–M 试试，或者在左边选一首歌",
            FontId::proportional(22.0),
            DIM_TEXT,
        );
        return;
    }
    let Some(step) = practice.current() else {
        painter.text(
            center - Vec2::new(0.0, 20.0),
            Align2::CENTER_CENTER,
            "弹完啦！",
            FontId::proportional(56.0),
            TARGET,
        );
        painter.text(
            center + Vec2::new(0.0, 40.0),
            Align2::CENTER_CENTER,
            "按 F5 或点「重新开始」再来一遍",
            FontId::proportional(20.0),
            DIM_TEXT,
        );
        return;
    };

    // Current step.
    let big = (rect.height() * 0.42).clamp(70.0, 150.0);
    let gap = big * 0.15;
    let n = step.keys.len() as f32;
    let total_w = n * big + (n - 1.0) * gap;
    let top = rect.top() + rect.height() * 0.08;
    let mut x = center.x - total_w / 2.0;
    for key in &step.keys {
        let r = Rect::from_min_size(Pos2::new(x, top), Vec2::splat(big));
        let done = practice.pressed().contains(key);
        painter.rect_filled(
            r,
            CornerRadius::same((big * 0.14) as u8),
            if done { TARGET_DONE } else { TARGET },
        );
        painter.text(
            r.center() - Vec2::new(0.0, big * 0.15),
            Align2::CENTER_CENTER,
            keymap.label(*key),
            FontId::proportional(big * 0.5),
            ON_TARGET,
        );
        draw_degree(
            painter,
            r.center() + Vec2::new(0.0, big * 0.33),
            big * 0.16,
            *key,
            Color32::from_black_alpha(200),
        );
        x += big + gap;
    }

    // Upcoming steps.
    let upcoming = practice.upcoming(UPCOMING);
    if upcoming.is_empty() {
        painter.text(
            Pos2::new(center.x, top + big + 40.0),
            Align2::CENTER_CENTER,
            "最后一个！",
            FontId::proportional(18.0),
            DIM_TEXT,
        );
        return;
    }
    let small = (big * 0.42).clamp(36.0, 60.0);
    let sgap = small * 0.25;
    let widths: Vec<f32> = upcoming
        .iter()
        .map(|s| s.keys.len() as f32 * small + (s.keys.len() as f32 - 1.0) * 4.0)
        .collect();
    let row_w: f32 = widths.iter().sum::<f32>() + sgap * (widths.len() as f32 - 1.0);
    let y = top + big + small * 0.9;
    painter.text(
        Pos2::new(center.x - row_w / 2.0, y - 10.0),
        Align2::LEFT_BOTTOM,
        "接下来",
        FontId::proportional(14.0),
        DIM_TEXT,
    );
    let mut x = center.x - row_w / 2.0;
    for (i, (s, w)) in upcoming.iter().zip(&widths).enumerate() {
        let fade = 1.0 - i as f32 / (UPCOMING as f32 + 2.0);
        let mut kx = x;
        for key in &s.keys {
            let r = Rect::from_min_size(Pos2::new(kx, y), Vec2::splat(small));
            painter.rect_filled(r, CornerRadius::same(8), KEY_IDLE.gamma_multiply(fade.max(0.5)));
            painter.text(
                r.center() - Vec2::new(0.0, small * 0.15),
                Align2::CENTER_CENTER,
                keymap.label(*key),
                FontId::proportional(small * 0.42),
                KEY_TEXT.gamma_multiply(fade),
            );
            draw_degree(
                painter,
                r.center() + Vec2::new(0.0, small * 0.33),
                small * 0.16,
                *key,
                DIM_TEXT.gamma_multiply(fade),
            );
            kx += small + 4.0;
        }
        x += w + sgap;
    }
}

/// Picture of the three keyboard rows, staggered like a real keyboard.
pub fn keyboard(painter: &Painter, rect: Rect, practice: &Practice, keymap: &Keymap, held: &BTreeSet<Key>) {
    let targets: Vec<Key> = practice.current().map(|s| s.keys.clone()).unwrap_or_default();
    let next: Vec<Key> = practice.upcoming(1).first().map(|s| s.keys.clone()).unwrap_or_default();

    let size = (rect.width() / 8.6).min(rect.height() / 3.4).min(86.0);
    let gap = size * 0.1;
    let rows = [(Row::High, 0.0), (Row::Middle, 0.3), (Row::Low, 0.8)];
    let block_w = 7.0 * size + 6.0 * gap + 0.8 * size;
    let left = rect.center().x - block_w / 2.0;
    let top = rect.center().y - (3.0 * size + 2.0 * gap) / 2.0;
    for (r, (row, offset)) in rows.iter().enumerate() {
        let y = top + r as f32 * (size + gap);
        painter.text(
            Pos2::new(left + offset * size - 12.0, y + size / 2.0),
            Align2::RIGHT_CENTER,
            row.name(),
            FontId::proportional(14.0),
            DIM_TEXT,
        );
        for (i, key) in Key::all().filter(|k| k.row() == *row).enumerate() {
            let x = left + offset * size + i as f32 * (size + gap);
            let kr = Rect::from_min_size(Pos2::new(x, y), Vec2::splat(size));
            let is_held = held.contains(&key);
            let target = targets.contains(&key) && !practice.pressed().contains(&key);
            let fill = if is_held {
                HELD
            } else if target {
                TARGET
            } else {
                KEY_IDLE
            };
            let text = if target && !is_held { ON_TARGET } else { KEY_TEXT };
            painter.rect_filled(kr, CornerRadius::same((size * 0.12) as u8), fill);
            if next.contains(&key) && !target {
                painter.rect_stroke(
                    kr,
                    CornerRadius::same((size * 0.12) as u8),
                    Stroke::new(2.0, NEXT_RING),
                    StrokeKind::Inside,
                );
            }
            painter.text(
                kr.left_top() + Vec2::new(size * 0.12, size * 0.08),
                Align2::LEFT_TOP,
                keymap.label(key),
                FontId::proportional(size * 0.34),
                text,
            );
            draw_degree(
                painter,
                kr.center() + Vec2::new(size * 0.12, size * 0.14),
                size * 0.17,
                key,
                if target && !is_held {
                    Color32::from_black_alpha(190)
                } else {
                    DIM_TEXT
                },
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
