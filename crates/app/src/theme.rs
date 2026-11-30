//! Design tokens: the one place the app's colours, radii, spacing, drawing proportions
//! and motion timings are defined.
//!
//! Two palettes follow the system light/dark setting. Neutral greys carry the layout;
//! amber is the only accent ("press this key"). Floating tools (the keymap window,
//! drop-down lists, tooltips) are dark on the light theme and one step lighter than the
//! background on the dark theme.

use eframe::egui::{self, Color32, Context, Response, Stroke, Style, Theme, ThemePreference, Visuals};

/// Every colour the app paints, for one theme.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Palette {
    /// Window and panel background.
    pub bg: Color32,
    /// A key that is neither a target nor held.
    pub key_idle: Color32,
    /// Text on an idle key, and body text.
    pub key_text: Color32,
    /// Secondary text: hints, labels, progress.
    pub dim_text: Color32,
    /// The key(s) to press now. The one accent colour.
    pub target: Color32,
    /// A key of the current chord that is already pressed.
    pub target_done: Color32,
    /// Text on a target key.
    pub on_target: Color32,
    /// Text on a chord key that is already pressed (`target_done`).
    pub on_target_done: Color32,
    /// The "finished!" headline on the page background (accent, darkened where needed).
    pub finished_text: Color32,
    /// Jianpu numbers on a target key (a softer `on_target`).
    pub on_target_soft: Color32,
    /// A key the player is holding down (neutral, so amber stays the only accent).
    pub held: Color32,
    /// Text on a held key.
    pub on_held: Color32,
    /// Outline on the keys of the step after the current one (accent, low opacity).
    pub next_ring: Color32,
    /// Error messages (bad MIDI, failed transcription, save errors).
    pub error: Color32,
    /// Selected list item / toggle background (accent tint) and its text.
    pub selection: Color32,
    pub on_selection: Color32,
    /// Floating tools: background, widget fill, hovered widget fill, text, outline.
    pub tool_bg: Color32,
    pub tool_widget: Color32,
    pub tool_widget_hover: Color32,
    pub tool_text: Color32,
    pub tool_stroke: Color32,
}

const AMBER: Color32 = Color32::from_rgb(0xf5, 0x9e, 0x0b);
/// `AMBER` at 55 % opacity (premultiplied).
const AMBER_RING: Color32 = Color32::from_rgba_premultiplied(0x86, 0x57, 0x06, 0x8c);

pub const LIGHT: Palette = Palette {
    bg: Color32::from_rgb(0xf4, 0xf4, 0xf5),
    key_idle: Color32::from_rgb(0xe4, 0xe4, 0xe7),
    key_text: Color32::from_rgb(0x18, 0x18, 0x1b),
    dim_text: Color32::from_rgb(0x52, 0x52, 0x5b),
    target: AMBER,
    target_done: Color32::from_rgb(0xfd, 0xe6, 0x8a),
    on_target: Color32::BLACK,
    on_target_done: Color32::from_rgb(0x18, 0x18, 0x1b),
    finished_text: Color32::from_rgb(0x92, 0x40, 0x0e),
    on_target_soft: Color32::from_black_alpha(200),
    held: Color32::from_rgb(0x3f, 0x3f, 0x46),
    on_held: Color32::from_rgb(0xfa, 0xfa, 0xfa),
    next_ring: AMBER_RING,
    error: Color32::from_rgb(0xb9, 0x1c, 0x1c),
    selection: Color32::from_rgb(0xfd, 0xe6, 0x8a),
    on_selection: Color32::from_rgb(0x18, 0x18, 0x1b),
    tool_bg: Color32::from_rgb(0x27, 0x27, 0x2a),
    tool_widget: Color32::from_rgb(0x3f, 0x3f, 0x46),
    tool_widget_hover: Color32::from_rgb(0x52, 0x52, 0x5b),
    tool_text: Color32::from_rgb(0xf4, 0xf4, 0xf5),
    tool_stroke: Color32::from_rgb(0x3f, 0x3f, 0x46),
};

pub const DARK: Palette = Palette {
    bg: Color32::from_rgb(0x1c, 0x1c, 0x1f),
    key_idle: Color32::from_rgb(0x2e, 0x2e, 0x33),
    key_text: Color32::from_rgb(0xec, 0xec, 0xef),
    dim_text: Color32::from_rgb(0xa1, 0xa1, 0xaa),
    target: AMBER,
    target_done: Color32::from_rgb(0x7c, 0x55, 0x10),
    on_target: Color32::BLACK,
    on_target_done: Color32::from_rgb(0xfe, 0xf3, 0xc7),
    finished_text: AMBER,
    on_target_soft: Color32::from_black_alpha(200),
    held: Color32::from_rgb(0xd4, 0xd4, 0xd8),
    on_held: Color32::from_rgb(0x18, 0x18, 0x1b),
    next_ring: AMBER_RING,
    error: Color32::from_rgb(0xf8, 0x71, 0x71),
    selection: Color32::from_rgb(0x6b, 0x4a, 0x0f),
    on_selection: Color32::from_rgb(0xfe, 0xf3, 0xc7),
    tool_bg: Color32::from_rgb(0x30, 0x30, 0x36),
    tool_widget: Color32::from_rgb(0x45, 0x45, 0x4c),
    tool_widget_hover: Color32::from_rgb(0x55, 0x55, 0x5d),
    tool_text: Color32::from_rgb(0xf4, 0xf4, 0xf5),
    tool_stroke: Color32::from_rgb(0x55, 0x55, 0x5d),
};

/// The palette for the theme `ui` / `ctx` is currently drawn in.
pub fn palette(dark_mode: bool) -> &'static Palette {
    if dark_mode {
        &DARK
    } else {
        &LIGHT
    }
}

/// Spacing (px) and corner radii.
pub mod space {
    pub const XS: f32 = 4.0;
    pub const S: f32 = 8.0;
    pub const M: f32 = 12.0;
    /// "Finished!" headline above the prompt centre, and its hint below it.
    pub const FINISHED_TITLE_LIFT: f32 = 20.0;
    pub const FINISHED_HINT_DROP: f32 = 40.0;
    /// "Last one!" below the big key.
    pub const LAST_STEP_HINT_DROP: f32 = 40.0;
    /// "Coming up" label above the row of upcoming keys.
    pub const UPCOMING_LABEL_GAP: f32 = 10.0;
    /// Corner radius of the small "coming up" keys.
    pub const UPCOMING_RADIUS: u8 = 8;
}

/// Fixed text sizes (px) on the practice page.
pub mod font {
    /// Empty-song hint, "finished!" headline and hint, "last one!", small labels.
    pub const EMPTY_HINT: f32 = 22.0;
    pub const FINISHED_TITLE: f32 = 56.0;
    pub const FINISHED_HINT: f32 = 20.0;
    pub const LAST_STEP_HINT: f32 = 18.0;
    pub const LABEL: f32 = 14.0;
}

/// Drawing proportions for the prompt and the keyboard picture, as fractions of a key's size.
pub mod size {
    /// Big prompt key: fraction of the prompt area's height, clamped.
    pub const PROMPT_KEY: f32 = 0.42;
    pub const PROMPT_KEY_MIN: f32 = 70.0;
    pub const PROMPT_KEY_MAX: f32 = 150.0;
    /// Top of the big key, as a fraction of the prompt area height.
    pub const PROMPT_TOP: f32 = 0.08;
    /// Gap between keys of a chord in the prompt.
    pub const PROMPT_GAP: f32 = 0.15;
    /// Corner radius of a prompt key / a keyboard key.
    pub const PROMPT_RADIUS: f32 = 0.14;
    pub const KEY_RADIUS: f32 = 0.12;
    /// "Coming up" keys relative to the big key, clamped.
    pub const UPCOMING_KEY: f32 = 0.42;
    pub const UPCOMING_KEY_MIN: f32 = 36.0;
    pub const UPCOMING_KEY_MAX: f32 = 60.0;
    /// Gap between "coming up" steps.
    pub const UPCOMING_GAP: f32 = 0.25;
    /// Key label above, jianpu number below the key centre.
    pub const LABEL_LIFT: f32 = 0.15;
    pub const DEGREE_DROP: f32 = 0.33;
    pub const DEGREE: f32 = 0.16;
    /// Keyboard picture: key size limits and offsets inside a key.
    pub const KEYBOARD_COLS: f32 = 8.6;
    pub const KEYBOARD_ROWS: f32 = 3.4;
    pub const KEYBOARD_KEY_MAX: f32 = 86.0;
    pub const KEYBOARD_GAP: f32 = 0.1;
    pub const KEYBOARD_LABEL: f32 = 0.34;
    pub const KEYBOARD_DEGREE: f32 = 0.17;
    /// Key label inset from the top-left corner; jianpu number offset from the centre.
    pub const KEY_INSET: (f32, f32) = (0.12, 0.08);
    pub const KEYBOARD_DEGREE_AT: (f32, f32) = (0.12, 0.14);
}

/// Motion timings. All of it is skipped when the system turns animations off.
pub mod motion {
    /// A held key shrinks to this scale.
    pub const PRESS_SCALE: f32 = 0.97;
    /// Seconds to shrink on press / to spring back on release.
    pub const PRESS_DOWN: f32 = 0.12;
    pub const PRESS_UP: f32 = 0.24;
    /// Wrong-key shake: total seconds, and (fraction of time, x offset in px) keyframes.
    pub const SHAKE: f32 = 0.45;
    pub const SHAKE_KEYFRAMES: [(f32, f32); 7] = [
        (0.0, 0.0),
        (0.15, -3.0),
        (0.25, 3.0),
        (0.45, -2.0),
        (0.65, 3.0),
        (0.85, -2.0),
        (1.0, 0.0),
    ];
}

/// Follow the system theme, with both themes set up from the palettes.
pub fn install(ctx: &Context) {
    ctx.set_theme(ThemePreference::System);
    ctx.set_visuals_of(Theme::Light, main_visuals(&LIGHT, false));
    ctx.set_visuals_of(Theme::Dark, main_visuals(&DARK, true));
}

fn main_visuals(p: &Palette, dark: bool) -> Visuals {
    let mut v = if dark { Visuals::dark() } else { Visuals::light() };
    v.panel_fill = p.bg;
    v.window_fill = p.tool_bg;
    v.error_fg_color = p.error;
    v.selection.bg_fill = p.selection;
    v.selection.stroke = Stroke::new(1.0, p.on_selection);
    v.widgets.noninteractive.fg_stroke.color = p.key_text;
    v.weak_text_color = Some(p.dim_text);
    v
}

fn tool_visuals(p: &Palette) -> Visuals {
    let mut v = Visuals::dark();
    v.panel_fill = p.tool_bg;
    v.window_fill = p.tool_bg;
    v.window_stroke = Stroke::new(1.0, p.tool_stroke);
    v.extreme_bg_color = p.tool_bg;
    // Tools are dark on both themes, so they use the dark theme's red.
    v.error_fg_color = DARK.error;
    v.selection.bg_fill = DARK.selection;
    v.selection.stroke = Stroke::new(1.0, DARK.on_selection);
    let w = &mut v.widgets;
    w.noninteractive.bg_fill = p.tool_bg;
    w.noninteractive.bg_stroke = Stroke::new(1.0, p.tool_stroke);
    for (state, fill) in [
        (&mut w.inactive, p.tool_widget),
        (&mut w.hovered, p.tool_widget_hover),
        (&mut w.active, p.tool_widget_hover),
        (&mut w.open, p.tool_widget),
    ] {
        state.bg_fill = fill;
        state.weak_bg_fill = fill;
    }
    for state in [
        &mut w.noninteractive,
        &mut w.inactive,
        &mut w.hovered,
        &mut w.active,
        &mut w.open,
    ] {
        state.fg_stroke.color = p.tool_text;
    }
    v
}

/// The current style with floating-tool colours.
pub fn tool_style(ctx: &Context) -> Style {
    let theme = ctx.theme();
    let mut style = (*ctx.style_of(theme)).clone();
    style.visuals = tool_visuals(palette(theme == Theme::Dark));
    style
}

/// Run `f` with the floating-tool style as the context's style (for windows and tooltips,
/// which take their look from the context rather than from the calling `Ui`).
pub fn with_tool_style<R>(ctx: &Context, f: impl FnOnce() -> R) -> R {
    let theme = ctx.theme();
    let saved = ctx.style_of(theme);
    ctx.set_style_of(theme, tool_style(ctx));
    let result = f();
    ctx.set_style_of(theme, saved);
    result
}

/// `response.on_hover_text(text)`, drawn as a floating tool.
pub fn tooltip(response: Response, text: &str) -> Response {
    let ctx = response.ctx.clone();
    with_tool_style(&ctx, || response.on_hover_text(text))
}

/// Style for drop-down lists (`ComboBox::popup_style`).
pub fn popup_style(ctx: &Context) -> egui::style::StyleModifier {
    egui::style::StyleModifier::from(tool_style(ctx))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// WCAG relative luminance.
    fn luminance(c: Color32) -> f64 {
        let channel = |v: u8| {
            let s = f64::from(v) / 255.0;
            if s <= 0.03928 {
                s / 12.92
            } else {
                ((s + 0.055) / 1.055).powf(2.4)
            }
        };
        0.2126 * channel(c.r()) + 0.7152 * channel(c.g()) + 0.0722 * channel(c.b())
    }

    /// WCAG contrast ratio of opaque `fg` on `bg`.
    fn contrast(fg: Color32, bg: Color32) -> f64 {
        let (a, b) = (luminance(fg), luminance(bg));
        (a.max(b) + 0.05) / (a.min(b) + 0.05)
    }

    #[test]
    fn text_contrast_is_at_least_aa() {
        for (name, p) in [("light", &LIGHT), ("dark", &DARK)] {
            let pairs = [
                ("error on bg", p.error, p.bg),
                ("text on bg", p.key_text, p.bg),
                ("dim text on bg", p.dim_text, p.bg),
                ("text on idle key", p.key_text, p.key_idle),
                ("dim text on idle key", p.dim_text, p.key_idle),
                ("text on target", p.on_target, p.target),
                ("text on pressed chord key", p.on_target_done, p.target_done),
                ("finished headline on bg", p.finished_text, p.bg),
                ("text on held", p.on_held, p.held),
                ("selected text", p.on_selection, p.selection),
                ("tool text", p.tool_text, p.tool_bg),
                ("tool text on widget", p.tool_text, p.tool_widget),
                ("tool text on hovered widget", p.tool_text, p.tool_widget_hover),
                ("error on tool", DARK.error, p.tool_bg),
            ];
            for (what, fg, bg) in pairs {
                let c = contrast(fg, bg);
                assert!(c >= 4.5, "{name}: {what} contrast {c:.2} < 4.5");
            }
        }
    }

    #[test]
    fn one_accent_and_tools_stand_out() {
        assert_eq!(LIGHT.target, DARK.target);
        // Held keys are neutral grey, not a second accent.
        for p in [&LIGHT, &DARK] {
            assert!(p.held.r() == p.held.g() || p.held.b().abs_diff(p.held.r()) <= 8);
        }
        // Light theme: dark tools on a light page. Dark theme: tools one step lighter.
        assert!(luminance(LIGHT.tool_bg) < luminance(LIGHT.bg));
        assert!(luminance(DARK.tool_bg) > luminance(DARK.bg));
    }

    #[test]
    fn shake_keyframes_start_and_end_at_rest() {
        let k = motion::SHAKE_KEYFRAMES;
        assert_eq!(k[0], (0.0, 0.0));
        assert_eq!(k[k.len() - 1], (1.0, 0.0));
        assert!(k.windows(2).all(|w| w[0].0 < w[1].0));
    }
}
