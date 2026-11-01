//! The window: song picker on top, the next key(s) to press in the middle, the keyboard below.

use std::collections::BTreeSet;
use std::path::Path;

use eframe::egui::{
    self, Align2, Color32, CornerRadius, FontId, Key as EKey, Pos2, Rect, Sense, Stroke, StrokeKind, Vec2,
};
use laptoppiano_mapper::{map, notation, parse_midi, songs::SONGS, Key, Mapped, Mode, Options, Practice, Row, Score};

use crate::audio::{Audio, Msg};

/// How many upcoming steps to list next to the current one.
const UPCOMING: usize = 8;

const BG: Color32 = Color32::from_rgb(0x1b, 0x1d, 0x23);
const KEY_IDLE: Color32 = Color32::from_rgb(0x2c, 0x2f, 0x38);
const KEY_TEXT: Color32 = Color32::from_rgb(0xe8, 0xe8, 0xec);
const DIM_TEXT: Color32 = Color32::from_rgb(0x8a, 0x8f, 0x9c);
const TARGET: Color32 = Color32::from_rgb(0xf5, 0x9e, 0x0b);
const TARGET_DONE: Color32 = Color32::from_rgb(0x7c, 0x55, 0x10);
const HELD: Color32 = Color32::from_rgb(0x3b, 0x82, 0xf6);
const NEXT_RING: Color32 = Color32::from_rgb(0x8a, 0x6a, 0x2a);

struct Song {
    title: String,
    score: Score,
    /// `None` = all tracks.
    track: Option<usize>,
    mapped: Mapped,
}

pub struct PianoApp {
    audio: Audio,
    held: BTreeSet<Key>,
    song: Option<Song>,
    mode: Mode,
    practice: Practice,
    error: Option<String>,
}

impl PianoApp {
    pub fn new(cc: &eframe::CreationContext<'_>) -> PianoApp {
        // Chinese IMEs swallow letter keys; we only need raw key presses.
        cc.egui_ctx.send_viewport_cmd(egui::ViewportCommand::IMEAllowed(false));
        let mut app = PianoApp {
            audio: Audio::start(),
            held: BTreeSet::new(),
            song: None,
            mode: Mode::Melody,
            practice: Practice::default(),
            error: None,
        };
        app.load_builtin(0);
        app
    }

    fn load_builtin(&mut self, index: usize) {
        let song = &SONGS[index];
        match notation::parse(song.notes) {
            Ok(score) => self.set_song(song.title.to_string(), score),
            Err(e) => self.error = Some(e),
        }
    }

    fn load_midi_bytes(&mut self, title: String, bytes: &[u8]) {
        match parse_midi(bytes) {
            Ok(score) => self.set_song(title, score),
            Err(e) => self.error = Some(e.to_string()),
        }
    }

    fn load_midi_path(&mut self, path: &Path) {
        let title = path
            .file_stem()
            .map(|s| s.to_string_lossy().into_owned())
            .unwrap_or_default();
        match std::fs::read(path) {
            Ok(bytes) => self.load_midi_bytes(title, &bytes),
            Err(e) => self.error = Some(format!("打不开文件：{e}")),
        }
    }

    fn set_song(&mut self, title: String, score: Score) {
        self.error = None;
        self.song = Some(Song {
            title,
            score,
            track: None,
            mapped: Mapped::default(),
        });
        self.remap();
    }

    /// Re-run the mapper after the song, mode or track changed. Starts from the beginning.
    fn remap(&mut self) {
        if let Some(song) = &mut self.song {
            let options = Options {
                mode: self.mode,
                tracks: song.track.map(|t| vec![t]),
            };
            song.mapped = map(&song.score, &options);
            self.practice = Practice::new(song.mapped.steps.clone());
        }
    }

    fn handle_input(&mut self, ctx: &egui::Context) {
        let events = ctx.input(|i| i.events.clone());
        for event in events {
            match event {
                egui::Event::Key {
                    key,
                    physical_key,
                    pressed,
                    repeat,
                    modifiers,
                } => {
                    if modifiers.command || modifiers.ctrl || modifiers.alt {
                        continue; // leave shortcuts alone
                    }
                    let key = physical_key.unwrap_or(key);
                    if let Some(note) = note_key(key) {
                        if pressed && !repeat {
                            self.audio.send(Msg::On(note.pitch()));
                            self.held.insert(note);
                            self.practice.press(note);
                        } else if !pressed {
                            self.audio.send(Msg::Off(note.pitch()));
                            self.held.remove(&note);
                        }
                    } else if pressed && !repeat {
                        match key {
                            EKey::Backspace => self.practice.back(),
                            EKey::F5 => self.practice.restart(),
                            _ => {}
                        }
                    }
                }
                egui::Event::WindowFocused(false) => {
                    // Key-ups are lost while unfocused; don't leave notes ringing.
                    self.audio.send(Msg::AllOff);
                    self.held.clear();
                }
                _ => {}
            }
        }
        let dropped = ctx.input(|i| i.raw.dropped_files.clone());
        if let Some(file) = dropped.into_iter().next() {
            let path = file.path().to_path_buf();
            self.load_midi_path(&path);
        }
    }

    fn top_bar(&mut self, ui: &mut egui::Ui) {
        ui.horizontal_wrapped(|ui| {
            ui.heading("LaptopPiano");
            ui.separator();

            let current = self
                .song
                .as_ref()
                .map(|s| s.title.clone())
                .unwrap_or_else(|| "选一首歌".into());
            let mut pick: Option<usize> = None;
            egui::ComboBox::from_id_salt("song")
                .selected_text(current)
                .width(170.0)
                .show_ui(ui, |ui| {
                    for (i, s) in SONGS.iter().enumerate() {
                        if ui.selectable_label(false, s.title).clicked() {
                            pick = Some(i);
                        }
                    }
                });
            if let Some(i) = pick {
                self.load_builtin(i);
            }
            if ui.button("打开 MIDI…").clicked() {
                if let Some(path) = rfd::FileDialog::new().add_filter("MIDI", &["mid", "midi"]).pick_file() {
                    self.load_midi_path(&path);
                }
            }
            ui.separator();

            let before = self.mode;
            ui.selectable_value(&mut self.mode, Mode::Melody, "只弹旋律");
            ui.selectable_value(&mut self.mode, Mode::Chords, "带和弦");
            let mut changed = before != self.mode;

            if let Some(song) = &mut self.song {
                let playable: Vec<_> = song.score.tracks.iter().filter(|t| t.note_count > 0).cloned().collect();
                if playable.len() > 1 {
                    let label = |t: Option<usize>| match t {
                        None => "全部音轨".to_string(),
                        Some(i) => playable
                            .iter()
                            .find(|t| t.index == i)
                            .map(|t| format!("{}（{} 音）", t.name, t.note_count))
                            .unwrap_or_default(),
                    };
                    let before = song.track;
                    egui::ComboBox::from_id_salt("track")
                        .selected_text(label(song.track))
                        .show_ui(ui, |ui| {
                            ui.selectable_value(&mut song.track, None, label(None));
                            for t in &playable {
                                ui.selectable_value(&mut song.track, Some(t.index), label(Some(t.index)));
                            }
                        });
                    changed |= before != song.track;
                }
            }
            if changed {
                self.remap();
            }

            ui.separator();
            if ui.button("⟲ 重新开始").on_hover_text("F5").clicked() {
                self.practice.restart();
            }
            if ui.button("← 退一步").on_hover_text("Backspace").clicked() {
                self.practice.back();
            }
        });
    }

    fn progress_bar(&mut self, ui: &mut egui::Ui) {
        let total = self.practice.len();
        if total == 0 {
            return;
        }
        ui.horizontal(|ui| {
            let mut pos = self.practice.position();
            ui.label(format!("第 {} / {} 步", (pos + 1).min(total), total));
            let slider = egui::Slider::new(&mut pos, 0..=total.saturating_sub(1)).show_value(false);
            if ui.add_sized([ui.available_width() - 8.0, 18.0], slider).changed() {
                self.practice.seek(pos);
            }
        });
        if let Some(song) = &self.song {
            let m = &song.mapped;
            let mut notes = Vec::new();
            if m.transpose != 0 {
                notes.push(format!("已移调 {:+} 个半音", m.transpose));
            }
            if m.snapped > 0 {
                notes.push(format!("{} 个半音归到了白键", m.snapped));
            }
            if m.folded > 0 {
                notes.push(format!("{} 个音挪了八度", m.folded));
            }
            if !notes.is_empty() {
                ui.label(egui::RichText::new(notes.join(" · ")).small().color(DIM_TEXT));
            }
        }
    }

    /// The big prompt: current step in large keys, then the next few.
    fn prompt(&self, ui: &mut egui::Ui, rect: Rect) {
        let painter = ui.painter_at(rect);
        let center = rect.center();
        if self.practice.is_empty() {
            painter.text(
                center,
                Align2::CENTER_CENTER,
                "随便按 Q–U、A–J、Z–M 试试，或者在上面选一首歌",
                FontId::proportional(22.0),
                DIM_TEXT,
            );
            return;
        }
        let Some(step) = self.practice.current() else {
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
            let done = self.practice.pressed().contains(key);
            painter.rect_filled(
                r,
                CornerRadius::same((big * 0.14) as u8),
                if done { TARGET_DONE } else { TARGET },
            );
            painter.text(
                r.center() - Vec2::new(0.0, big * 0.1),
                Align2::CENTER_CENTER,
                key.letter(),
                FontId::proportional(big * 0.55),
                Color32::BLACK,
            );
            draw_degree(
                &painter,
                r.center() + Vec2::new(0.0, big * 0.32),
                big * 0.16,
                *key,
                Color32::from_black_alpha(200),
            );
            x += big + gap;
        }

        // Upcoming steps.
        let upcoming = self.practice.upcoming(UPCOMING);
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
                    r.center() - Vec2::new(0.0, small * 0.1),
                    Align2::CENTER_CENTER,
                    key.letter(),
                    FontId::proportional(small * 0.5),
                    KEY_TEXT.gamma_multiply(fade),
                );
                draw_degree(
                    &painter,
                    r.center() + Vec2::new(0.0, small * 0.3),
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
    fn keyboard(&self, ui: &mut egui::Ui, rect: Rect) {
        let painter = ui.painter_at(rect);
        let targets: Vec<Key> = self.practice.current().map(|s| s.keys.clone()).unwrap_or_default();
        let next: Vec<Key> = self
            .practice
            .upcoming(1)
            .first()
            .map(|s| s.keys.clone())
            .unwrap_or_default();

        let size = (rect.width() / 8.6).min(rect.height() / 3.4).min(86.0);
        let gap = size * 0.1;
        let rows = [(Row::High, 0.0), (Row::Middle, 0.3), (Row::Low, 0.8)];
        let block_w = 7.0 * size + 6.0 * gap + 0.8 * size;
        let left = rect.center().x - block_w / 2.0;
        let top = rect.center().y - (3.0 * size + 2.0 * gap) / 2.0;
        for (r, (row, offset)) in rows.iter().enumerate() {
            let label = match row {
                Row::High => "高音",
                Row::Middle => "中音",
                Row::Low => "低音",
            };
            let y = top + r as f32 * (size + gap);
            painter.text(
                Pos2::new(left + offset * size - 12.0, y + size / 2.0),
                Align2::RIGHT_CENTER,
                label,
                FontId::proportional(14.0),
                DIM_TEXT,
            );
            for (i, key) in Key::all().filter(|k| k.row() == *row).enumerate() {
                let x = left + offset * size + i as f32 * (size + gap);
                let kr = Rect::from_min_size(Pos2::new(x, y), Vec2::splat(size));
                let held = self.held.contains(&key);
                let target = targets.contains(&key) && !self.practice.pressed().contains(&key);
                let fill = if held {
                    HELD
                } else if target {
                    TARGET
                } else {
                    KEY_IDLE
                };
                let text = if target && !held { Color32::BLACK } else { KEY_TEXT };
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
                    key.letter(),
                    FontId::proportional(size * 0.34),
                    text,
                );
                draw_degree(
                    &painter,
                    kr.center() + Vec2::new(size * 0.12, size * 0.14),
                    size * 0.17,
                    key,
                    if target && !held {
                        Color32::from_black_alpha(190)
                    } else {
                        DIM_TEXT
                    },
                );
            }
        }
    }
}

impl eframe::App for PianoApp {
    fn ui(&mut self, ui: &mut egui::Ui, _frame: &mut eframe::Frame) {
        let ctx = ui.ctx().clone();
        self.handle_input(&ctx);

        let frame = egui::Frame::new().fill(BG).inner_margin(12.0);
        egui::Panel::top("top").frame(frame).show(ui, |ui| {
            self.top_bar(ui);
            ui.add_space(4.0);
            self.progress_bar(ui);
            if let Some(err) = &self.error {
                ui.colored_label(Color32::from_rgb(0xf8, 0x71, 0x71), err);
            }
        });
        egui::Panel::bottom("status").frame(frame).show(ui, |ui| {
            ui.label(
                egui::RichText::new(format!(
                    "{} · 切到英文输入法效果最好 · Backspace 退一步 · F5 重新开始",
                    self.audio.status
                ))
                .small()
                .color(DIM_TEXT),
            );
        });
        egui::CentralPanel::default()
            .frame(egui::Frame::new().fill(BG))
            .show(ui, |ui| {
                let full = ui.available_rect_before_wrap();
                let split = full.top() + full.height() * 0.5;
                let prompt_rect = Rect::from_min_max(full.min, Pos2::new(full.right(), split));
                let keys_rect = Rect::from_min_max(Pos2::new(full.left(), split), full.max);
                ui.allocate_rect(full, Sense::hover());
                self.prompt(ui, prompt_rect);
                self.keyboard(ui, keys_rect);
            });
    }
}

/// Map a physical key to one of the 21 note keys.
fn note_key(key: EKey) -> Option<Key> {
    let name = key.name();
    let mut chars = name.chars();
    let c = chars.next()?;
    if chars.next().is_some() {
        return None;
    }
    Key::from_letter(c)
}

/// Jianpu number with octave dots: dot above = high row, dot below = low row.
fn draw_degree(painter: &egui::Painter, center: Pos2, size: f32, key: Key, color: Color32) {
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
