//! The window: song picker on top, the next key(s) to press in the middle, the keyboard below.

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::mpsc::{channel, Receiver};
use std::sync::Arc;

use eframe::egui::{
    self, Align2, Color32, CornerRadius, FontId, Key as EKey, Pos2, Rect, Sense, Stroke, StrokeKind, Vec2,
};
use laptoppiano_mapper::{map, notation, parse_midi, songs::SONGS, Key, Mapped, Mode, Options, Practice, Row, Score};

use crate::audio::{Audio, Msg};
use crate::keymap::Keymap;
use crate::storage::{now, Entry, Source, State, Storage};

/// Audio files that can be transcribed into a song.
const AUDIO_EXTENSIONS: &[&str] = &["mp3", "wav", "flac", "ogg", "m4a", "aac"];

/// A transcription running on a background thread.
struct Job {
    title: String,
    /// Progress 0..=1000.
    progress: Arc<AtomicU32>,
    result: Receiver<Result<Vec<u8>, String>>,
}

/// Save at most this often while playing (seconds); always saved on exit.
const SAVE_INTERVAL: f64 = 1.0;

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
    /// Library id, e.g. `builtin:小星星` or `midi:<hash>.mid`.
    id: String,
    title: String,
    score: Score,
    /// `None` = all tracks.
    track: Option<usize>,
    mapped: Mapped,
}

pub struct PianoApp {
    audio: Audio,
    storage: Storage,
    state: State,
    keymap: Keymap,
    held: BTreeSet<Key>,
    song: Option<Song>,
    mode: Mode,
    practice: Practice,
    error: Option<String>,
    /// The keymap window is open.
    keymap_open: bool,
    /// Waiting for a key press to bind to this note.
    capturing: Option<Key>,
    dirty: bool,
    last_save: f64,
    job: Option<Job>,
}

fn mode_name(mode: Mode) -> &'static str {
    match mode {
        Mode::Melody => "melody",
        Mode::Chords => "chords",
    }
}

fn mode_from_name(name: &str) -> Mode {
    if name == "chords" {
        Mode::Chords
    } else {
        Mode::Melody
    }
}

impl PianoApp {
    /// `open` is a MIDI or audio file passed on the command line (e.g. "Open with" on Windows).
    pub fn new(cc: &eframe::CreationContext<'_>, open: Option<std::path::PathBuf>) -> PianoApp {
        // Chinese IMEs swallow letter keys; we only need raw key presses.
        cc.egui_ctx.send_viewport_cmd(egui::ViewportCommand::IMEAllowed(false));
        let mut app = PianoApp::with_storage(Storage::user());
        if let Some(path) = open {
            app.import_any(&path, &cc.egui_ctx);
        }
        app
    }

    fn with_storage(storage: Storage) -> PianoApp {
        let state = storage.load();
        let keymap = Keymap::from_names(&state.keymap);
        let mut app = PianoApp {
            audio: Audio::start(),
            storage,
            state,
            keymap,
            held: BTreeSet::new(),
            song: None,
            mode: Mode::Melody,
            practice: Practice::default(),
            error: None,
            keymap_open: false,
            capturing: None,
            dirty: false,
            last_save: 0.0,
            job: None,
        };
        // Pick up where you left off, or start with the first built-in song.
        let last = app
            .state
            .entries
            .iter()
            .max_by_key(|e| e.last_played)
            .map(|e| e.id.clone());
        match last {
            Some(id) => app.open_entry(&id),
            None => app.open_builtin(SONGS[0].title),
        }
        if app.song.is_none() {
            app.open_builtin(SONGS[0].title);
        }
        app
    }

    fn entry(&self, id: &str) -> Option<&Entry> {
        self.state.entries.iter().find(|e| e.id == id)
    }

    fn open_builtin(&mut self, title: &str) {
        let id = format!("builtin:{title}");
        if self.entry(&id).is_none() {
            self.state.entries.push(Entry {
                id: id.clone(),
                title: title.to_string(),
                source: Source::Builtin {
                    title: title.to_string(),
                },
                mode: "melody".into(),
                track: None,
                position: 0,
                total: 0,
                last_played: now(),
            });
        }
        self.open_entry(&id);
    }

    /// Open a dropped or chosen file: MIDI goes straight in, audio gets transcribed first.
    fn import_any(&mut self, path: &Path, ctx: &egui::Context) {
        let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("").to_lowercase();
        if AUDIO_EXTENSIONS.contains(&ext.as_str()) {
            self.start_transcription(path.to_path_buf(), ctx);
        } else {
            self.import_midi(path);
        }
    }

    /// Transcribe an audio file on a background thread; the result is added to the library.
    fn start_transcription(&mut self, path: PathBuf, ctx: &egui::Context) {
        if self.job.is_some() {
            self.error = Some("正在扒另一首，等它完成再来".into());
            return;
        }
        let title = path
            .file_stem()
            .map(|s| s.to_string_lossy().into_owned())
            .unwrap_or_default();
        let progress = Arc::new(AtomicU32::new(0));
        let (tx, rx) = channel();
        let (p, ctx) = (progress.clone(), ctx.clone());
        std::thread::spawn(move || {
            let result = laptoppiano_transcribe::transcribe_file(&path, |f| {
                p.store((f * 1000.0) as u32, Ordering::Relaxed);
                ctx.request_repaint();
            })
            .map_err(|e| e.to_string());
            let _ = tx.send(result);
            ctx.request_repaint();
        });
        self.error = None;
        self.job = Some(Job {
            title,
            progress,
            result: rx,
        });
    }

    /// Pick up a finished transcription.
    fn poll_job(&mut self) {
        let Some(job) = &self.job else { return };
        let Ok(result) = job.result.try_recv() else { return };
        let title = format!("{}（扒谱）", job.title);
        self.job = None;
        match result {
            Ok(midi) => self.import_bytes(title, &midi),
            Err(e) => self.error = Some(e),
        }
    }

    /// Copy a MIDI file into the library and open it.
    fn import_midi(&mut self, path: &Path) {
        let bytes = match std::fs::read(path) {
            Ok(b) => b,
            Err(e) => return self.error = Some(format!("打不开文件：{e}")),
        };
        if let Err(e) = parse_midi(&bytes) {
            return self.error = Some(e.to_string());
        }
        let title = path
            .file_stem()
            .map(|s| s.to_string_lossy().into_owned())
            .unwrap_or_default();
        self.import_bytes(title, &bytes);
    }

    /// Add MIDI bytes to the library under `title` and open them.
    pub(crate) fn import_bytes(&mut self, title: String, bytes: &[u8]) {
        let file = match self.storage.store_midi(bytes) {
            Ok(f) => f,
            Err(e) => return self.error = Some(format!("存不进曲库：{e}")),
        };
        let id = format!("midi:{file}");
        if self.entry(&id).is_none() {
            self.state.entries.push(Entry {
                id: id.clone(),
                title,
                source: Source::Midi { file },
                mode: "melody".into(),
                track: None,
                position: 0,
                total: 0,
                last_played: now(),
            });
            self.dirty = true;
        }
        self.open_entry(&id);
    }

    /// Load a library song and jump to where you left off.
    fn open_entry(&mut self, id: &str) {
        let Some(entry) = self.entry(id).cloned() else { return };
        let score = match &entry.source {
            Source::Builtin { title } => match SONGS.iter().find(|s| s.title == title) {
                Some(song) => notation::parse(song.notes),
                None => Err(format!("找不到内置曲目「{title}」")),
            },
            Source::Midi { file } => match self.storage.read_midi(file) {
                Ok(bytes) => parse_midi(&bytes).map_err(|e| e.to_string()),
                Err(e) => Err(format!("曲库里的文件丢了：{e}")),
            },
        };
        let score = match score {
            Ok(s) => s,
            Err(e) => return self.error = Some(e),
        };
        self.error = None;
        self.mode = mode_from_name(&entry.mode);
        let track = entry.track.filter(|t| score.tracks.iter().any(|x| x.index == *t));
        self.song = Some(Song {
            id: entry.id.clone(),
            title: entry.title.clone(),
            score,
            track,
            mapped: Mapped::default(),
        });
        self.remap();
        self.practice.seek(entry.position);
        self.sync_entry();
    }

    fn delete_entry(&mut self, id: &str) {
        if let Some(i) = self.state.entries.iter().position(|e| e.id == id) {
            let entry = self.state.entries.remove(i);
            if let Source::Midi { file } = &entry.source {
                self.storage.delete_midi(file);
            }
            self.dirty = true;
            if self.song.as_ref().is_some_and(|s| s.id == id) {
                self.open_builtin(SONGS[0].title);
            }
        }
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

    /// Copy the current song's position, mode and track into its library entry.
    fn sync_entry(&mut self) {
        let Some(song) = &self.song else { return };
        let (mode, track, position, total) = (
            mode_name(self.mode),
            song.track,
            self.practice.position(),
            self.practice.len(),
        );
        if let Some(entry) = self.state.entries.iter_mut().find(|e| e.id == song.id) {
            if entry.mode != mode || entry.track != track || entry.position != position || entry.total != total {
                entry.mode = mode.to_string();
                entry.track = track;
                entry.position = position;
                entry.total = total;
                entry.last_played = now();
                self.dirty = true;
            }
        }
    }

    fn save(&mut self) {
        self.state.keymap = if self.keymap.is_default() {
            Vec::new()
        } else {
            self.keymap.names()
        };
        if let Err(e) = self.storage.save(&self.state) {
            self.error = Some(format!("保存进度失败：{e}"));
        }
        self.dirty = false;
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
                    if let Some(note) = self.capturing {
                        if pressed && !repeat {
                            if key != EKey::Escape {
                                self.keymap.assign(note, key);
                                self.dirty = true;
                            }
                            self.capturing = None;
                        }
                        continue;
                    }
                    if let Some(note) = self.keymap.note(key) {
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
            self.import_any(&path, ctx);
        }
    }

    fn top_bar(&mut self, ui: &mut egui::Ui) {
        ui.horizontal_wrapped(|ui| {
            ui.heading("LaptopPiano");
            ui.separator();

            if let Some(song) = &self.song {
                ui.label(egui::RichText::new(&song.title).strong().size(18.0));
                ui.separator();
            }
            if ui.button("打开 MIDI…").clicked() {
                if let Some(path) = rfd::FileDialog::new().add_filter("MIDI", &["mid", "midi"]).pick_file() {
                    self.import_midi(&path);
                }
            }
            let busy = self.job.is_some();
            if ui
                .add_enabled(!busy, egui::Button::new("🎧 扒谱…"))
                .on_hover_text("选一首 mp3 / wav 等音频，在本机用 AI 转成可弹的谱")
                .clicked()
            {
                if let Some(path) = rfd::FileDialog::new().add_filter("音频", AUDIO_EXTENSIONS).pick_file() {
                    let ctx = ui.ctx().clone();
                    self.start_transcription(path, &ctx);
                }
            }
            if ui.button("⌨ 键位").clicked() {
                self.keymap_open = !self.keymap_open;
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

    /// Left side: built-in songs and imported MIDI files, with how far you got.
    fn library(&mut self, ui: &mut egui::Ui) {
        let current = self.song.as_ref().map(|s| s.id.clone()).unwrap_or_default();
        let mut open: Option<String> = None;
        let mut open_builtin: Option<&'static str> = None;
        let mut delete: Option<String> = None;

        let progress = |entry: Option<&Entry>| -> String {
            match entry {
                Some(e) if e.total > 0 && e.position >= e.total => "弹完".into(),
                Some(e) if e.total > 0 && e.position > 0 => format!("{}%", e.position * 100 / e.total),
                _ => String::new(),
            }
        };

        egui::ScrollArea::vertical().show(ui, |ui| {
            ui.label(egui::RichText::new("内置曲目").color(DIM_TEXT));
            for song in SONGS {
                let id = format!("builtin:{}", song.title);
                let row = ui.horizontal(|ui| {
                    let r = ui.selectable_label(current == id, song.title);
                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                        ui.label(egui::RichText::new(progress(self.entry(&id))).small().color(DIM_TEXT));
                    });
                    r
                });
                if row.inner.clicked() {
                    open_builtin = Some(song.title);
                }
            }
            ui.add_space(10.0);
            ui.label(egui::RichText::new("我导入的").color(DIM_TEXT));
            let mut imported: Vec<&Entry> = self
                .state
                .entries
                .iter()
                .filter(|e| matches!(e.source, Source::Midi { .. }))
                .collect();
            imported.sort_by_key(|e| std::cmp::Reverse(e.last_played));
            if imported.is_empty() {
                ui.label(
                    egui::RichText::new("点上面的「打开 MIDI…」或「扒谱…」\n也可以把 .mid / .mp3 拖进窗口")
                        .small()
                        .color(DIM_TEXT),
                );
            }
            for e in imported {
                ui.horizontal(|ui| {
                    if ui.selectable_label(current == e.id, &e.title).clicked() {
                        open = Some(e.id.clone());
                    }
                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                        if ui.small_button("✕").on_hover_text("从曲库删除").clicked() {
                            delete = Some(e.id.clone());
                        }
                        ui.label(egui::RichText::new(progress(Some(e))).small().color(DIM_TEXT));
                    });
                });
            }
        });

        if let Some(title) = open_builtin {
            self.open_builtin(title);
        }
        if let Some(id) = open {
            self.open_entry(&id);
        }
        if let Some(id) = delete {
            self.delete_entry(&id);
        }
    }

    /// Window for rebinding the 21 note keys.
    fn keymap_window(&mut self, ctx: &egui::Context) {
        let mut open = self.keymap_open;
        egui::Window::new("自定义键位")
            .open(&mut open)
            .resizable(false)
            .collapsible(false)
            .anchor(Align2::CENTER_CENTER, Vec2::ZERO)
            .show(ctx, |ui| {
                ui.label("点一个音下面的按钮，再按你想用的键。Esc 取消。");
                ui.add_space(6.0);
                egui::Grid::new("keymap").spacing([6.0, 6.0]).show(ui, |ui| {
                    for row in [Row::High, Row::Middle, Row::Low] {
                        ui.label(match row {
                            Row::High => "高音",
                            Row::Middle => "中音",
                            Row::Low => "低音",
                        });
                        for key in Key::all().filter(|k| k.row() == row) {
                            let text = if self.capturing == Some(key) {
                                "按一个键…".to_string()
                            } else {
                                format!("{} {}", key.solfege(), self.keymap.label(key))
                            };
                            if ui
                                .add(egui::Button::new(text).min_size(Vec2::new(70.0, 28.0)))
                                .clicked()
                            {
                                self.capturing = Some(key);
                            }
                        }
                        ui.end_row();
                    }
                });
                ui.add_space(6.0);
                if ui.button("恢复默认（Q–U / A–J / Z–M）").clicked() {
                    self.keymap = Keymap::default();
                    self.capturing = None;
                    self.dirty = true;
                }
            });
        if !open {
            self.capturing = None;
        }
        self.keymap_open = open;
    }

    /// The big prompt: current step in large keys, then the next few.
    fn prompt(&self, ui: &mut egui::Ui, rect: Rect) {
        let painter = ui.painter_at(rect);
        let center = rect.center();
        if self.practice.is_empty() {
            painter.text(
                center,
                Align2::CENTER_CENTER,
                "随便按 Q–U、A–J、Z–M 试试，或者在左边选一首歌",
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
                r.center() - Vec2::new(0.0, big * 0.15),
                Align2::CENTER_CENTER,
                self.keymap.label(*key),
                FontId::proportional(big * 0.5),
                Color32::BLACK,
            );
            draw_degree(
                &painter,
                r.center() + Vec2::new(0.0, big * 0.33),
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
                    r.center() - Vec2::new(0.0, small * 0.15),
                    Align2::CENTER_CENTER,
                    self.keymap.label(*key),
                    FontId::proportional(small * 0.42),
                    KEY_TEXT.gamma_multiply(fade),
                );
                draw_degree(
                    &painter,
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
                    self.keymap.label(key),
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
        self.poll_job();
        self.sync_entry();
        let time = ctx.input(|i| i.time);
        let closing = ctx.input(|i| i.viewport().close_requested());
        if self.dirty && (closing || time - self.last_save >= SAVE_INTERVAL) {
            self.save();
            self.last_save = time;
        } else if self.dirty {
            ctx.request_repaint_after(std::time::Duration::from_secs_f64(SAVE_INTERVAL));
        }

        let frame = egui::Frame::new().fill(BG).inner_margin(12.0);
        egui::Panel::top("top").frame(frame).show(ui, |ui| {
            self.top_bar(ui);
            ui.add_space(4.0);
            self.progress_bar(ui);
            if let Some(job) = &self.job {
                let p = job.progress.load(Ordering::Relaxed) as f32 / 1000.0;
                ui.horizontal(|ui| {
                    ui.label(format!("正在扒谱「{}」…", job.title));
                    ui.add(egui::ProgressBar::new(p).show_percentage().desired_width(240.0));
                });
            }
            if let Some(err) = &self.error {
                ui.colored_label(Color32::from_rgb(0xf8, 0x71, 0x71), err);
            }
        });
        egui::Panel::bottom("status").frame(frame).show(ui, |ui| {
            ui.label(
                egui::RichText::new(format!(
                    "{} · 切到英文输入法效果最好 · Backspace 退一步 · F5 重新开始 · 进度自动保存",
                    self.audio.status
                ))
                .small()
                .color(DIM_TEXT),
            );
        });
        egui::Panel::left("library")
            .frame(frame)
            .default_size(200.0)
            .show(ui, |ui| {
                self.library(ui);
            });
        self.keymap_window(&ctx);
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
