//! Look and feel: colours, widget style, and the keycap drawing shared by the prompt and keyboard.

use eframe::egui::{
    self, Align2, Color32, CornerRadius, FontFamily, FontId, Painter, Pos2, Rect, Shadow, Stroke, StrokeKind,
    TextStyle, Vec2,
};

// A deep blue-black night with warm amber for "press this" and teal for "sounding".
pub const BG: Color32 = Color32::from_rgb(0x0f, 0x11, 0x17);
pub const PANEL: Color32 = Color32::from_rgb(0x16, 0x19, 0x21);
pub const CARD: Color32 = Color32::from_rgb(0x1b, 0x1f, 0x29);
pub const BORDER: Color32 = Color32::from_rgb(0x27, 0x2c, 0x38);
pub const TEXT: Color32 = Color32::from_rgb(0xec, 0xed, 0xf2);
pub const DIM: Color32 = Color32::from_rgb(0x8b, 0x91, 0xa3);
pub const FAINT: Color32 = Color32::from_rgb(0x55, 0x5b, 0x6c);
pub const AMBER: Color32 = Color32::from_rgb(0xf7, 0xb1, 0x3c);
pub const AMBER_DEEP: Color32 = Color32::from_rgb(0xc9, 0x7f, 0x14);
pub const TEAL: Color32 = Color32::from_rgb(0x34, 0xd3, 0xb6);
pub const TEAL_DEEP: Color32 = Color32::from_rgb(0x15, 0x8f, 0x7b);
pub const RED: Color32 = Color32::from_rgb(0xf8, 0x71, 0x71);

pub const CAP: Color32 = Color32::from_rgb(0x25, 0x2a, 0x36);
pub const CAP_EDGE: Color32 = Color32::from_rgb(0x12, 0x14, 0x1b);
pub const CAP_TOP: Color32 = Color32::from_rgb(0x2e, 0x34, 0x42);

pub fn install(ctx: &egui::Context) {
    ctx.all_styles_mut(|style| {
        style.text_styles = [
            (TextStyle::Small, FontId::new(12.5, FontFamily::Proportional)),
            (TextStyle::Body, FontId::new(15.0, FontFamily::Proportional)),
            (TextStyle::Button, FontId::new(15.0, FontFamily::Proportional)),
            (TextStyle::Heading, FontId::new(22.0, FontFamily::Proportional)),
            (TextStyle::Monospace, FontId::new(14.0, FontFamily::Monospace)),
        ]
        .into();
        style.spacing.button_padding = Vec2::new(12.0, 6.0);
        style.spacing.item_spacing = Vec2::new(8.0, 8.0);
        style.spacing.interact_size.y = 30.0;

        let v = &mut style.visuals;
        *v = egui::Visuals::dark();
        v.panel_fill = PANEL;
        v.window_fill = CARD;
        v.extreme_bg_color = BG;
        v.faint_bg_color = CARD;
        v.override_text_color = Some(TEXT);
        v.window_stroke = Stroke::new(1.0, BORDER);
        v.window_corner_radius = CornerRadius::same(14);
        v.window_shadow = Shadow {
            offset: [0, 10],
            blur: 30,
            spread: 0,
            color: Color32::from_black_alpha(140),
        };
        v.popup_shadow = v.window_shadow;
        v.selection.bg_fill = AMBER.gamma_multiply(0.35);
        v.selection.stroke = Stroke::new(1.0, AMBER);
        v.slider_trailing_fill = true;

        let radius = CornerRadius::same(8);
        let w = &mut v.widgets;
        w.noninteractive.bg_fill = CARD;
        w.noninteractive.bg_stroke = Stroke::new(1.0, BORDER);
        w.noninteractive.fg_stroke = Stroke::new(1.0, DIM);
        w.inactive.bg_fill = CAP;
        w.inactive.weak_bg_fill = CAP;
        w.inactive.bg_stroke = Stroke::new(1.0, BORDER);
        w.inactive.fg_stroke = Stroke::new(1.0, TEXT);
        w.hovered.bg_fill = CAP_TOP;
        w.hovered.weak_bg_fill = CAP_TOP;
        w.hovered.bg_stroke = Stroke::new(1.0, FAINT);
        w.hovered.fg_stroke = Stroke::new(1.0, TEXT);
        w.active.bg_fill = AMBER_DEEP;
        w.active.weak_bg_fill = AMBER_DEEP;
        w.active.bg_stroke = Stroke::new(1.0, AMBER);
        w.open.bg_fill = CAP_TOP;
        w.open.weak_bg_fill = CAP_TOP;
        for state in [
            &mut w.noninteractive,
            &mut w.inactive,
            &mut w.hovered,
            &mut w.active,
            &mut w.open,
        ] {
            state.corner_radius = radius;
            state.expansion = 0.0;
        }
    });
}

/// A rounded card behind a section of the window.
pub fn card() -> egui::Frame {
    egui::Frame::new()
        .fill(CARD)
        .stroke(Stroke::new(1.0, BORDER))
        .corner_radius(CornerRadius::same(14))
        .inner_margin(egui::Margin::symmetric(14, 12))
}

/// How a keycap should look.
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Cap {
    Idle,
    /// Press this now.
    Target,
    /// Part of a chord you already pressed.
    Done,
    /// Sounding (you are holding it, or the playback is playing it).
    Sounding,
}

/// Draw a keycap with a lit face and a darker front edge; pressed caps sink into the edge.
pub fn keycap(painter: &Painter, rect: Rect, cap: Cap, fade: f32) {
    let r = CornerRadius::same((rect.height() * 0.16).clamp(4.0, 24.0) as u8);
    let edge = (rect.height() * 0.07).clamp(2.0, 8.0);
    let (face, side) = match cap {
        Cap::Idle => (CAP, CAP_EDGE),
        Cap::Target => (AMBER, AMBER_DEEP),
        Cap::Done => (AMBER_DEEP.gamma_multiply(0.55), CAP_EDGE),
        Cap::Sounding => (TEAL, TEAL_DEEP),
    };
    let (face, side) = (face.gamma_multiply(fade), side.gamma_multiply(fade));
    if cap == Cap::Target {
        // Soft glow so the target is the first thing the eye finds.
        for i in 1..=4 {
            let g = i as f32 * rect.height() * 0.035;
            painter.rect_filled(rect.expand(g), r, AMBER.gamma_multiply(0.07 * fade));
        }
    }
    let sunk = matches!(cap, Cap::Sounding | Cap::Done);
    let body = Rect::from_min_max(rect.min, rect.max);
    painter.rect_filled(body, r, side);
    let face_rect = if sunk {
        Rect::from_min_max(rect.min + Vec2::new(0.0, edge * 0.7), rect.max)
    } else {
        Rect::from_min_max(rect.min, rect.max - Vec2::new(0.0, edge))
    };
    painter.rect_filled(face_rect, r, face);
    if cap == Cap::Idle {
        painter.rect_stroke(
            face_rect,
            r,
            Stroke::new(1.0, CAP_TOP.gamma_multiply(fade)),
            StrokeKind::Inside,
        );
    }
}

/// Text colour on top of a keycap.
pub fn cap_text(cap: Cap) -> Color32 {
    match cap {
        Cap::Target | Cap::Sounding => Color32::from_rgb(0x1a, 0x14, 0x08),
        Cap::Done => Color32::from_white_alpha(140),
        Cap::Idle => TEXT,
    }
}

/// The face area of a keycap (where to put its label).
pub fn cap_face(rect: Rect, cap: Cap) -> Rect {
    let edge = (rect.height() * 0.07).clamp(2.0, 8.0);
    if matches!(cap, Cap::Sounding | Cap::Done) {
        Rect::from_min_max(rect.min + Vec2::new(0.0, edge * 0.7), rect.max)
    } else {
        Rect::from_min_max(rect.min, rect.max - Vec2::new(0.0, edge))
    }
}

/// Small caps label like "接下来".
pub fn caption(painter: &Painter, pos: Pos2, align: Align2, text: &str) {
    painter.text(pos, align, text, FontId::proportional(13.0), DIM);
}
