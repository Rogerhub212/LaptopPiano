//! The window: song picker on top, the next key(s) to press in the middle, the keyboard below.

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::mpsc::{channel, Receiver};
use std::sync::Arc;

use eframe::egui::{self, Align2, Color32, CornerRadius, FontId, Key as EKey, Pos2, Rect, Sense, Stroke, Vec2};
use laptoppiano_mapper::{
    map, notation, parse_midi, songs::SONGS, Key, Mapped, Mode, Options, Practice, Row, Score, Step,
};

use crate::audio::{Audio, Msg};
use crate::keymap::Keymap;
use crate::storage::{now, Entry, Source, State, Storage};
use crate::theme::{self, Cap, AMBER, BG, BORDER, CARD, DIM, FAINT, PANEL, RED, TEAL, TEXT};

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

/// Playback speeds offered for 试听.
const SPEEDS: &[(f32, &str)] = &[(0.5, "0.5×"), (0.75, "0.75×"), (1.0, "1×")];

/// Longest silence kept in playback (seconds); longer gaps are shortened.
const MAX_GAP: f64 = 3.0;

/// Playing the mapped song back at its own rhythm (试听), from the current step on.
struct Demo {
    /// Where you were before, to come back to when playback stops.
    origin: usize,
    /// First step played.
    from: usize,
    /// Input time when playback started.
    started: f64,
    /// Start and end of each step from `from`, in seconds at 1× speed.
    times: Vec<(f64, f64)>,
    /// Next step (relative to `from`) to start.
    next: usize,
    /// Keys sounding and when to release them (seconds at 1×).
    sounding: Vec<(Key, f64)>,
}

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
    demo: Option<Demo>,
    speed: f32,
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
            demo: None,
            speed: 1.0,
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
        self.stop_demo();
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
        self.stop_demo();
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
        // During playback the cursor moves on its own; keep the position you were at.
        let position = self.demo.as_ref().map_or(self.practice.position(), |d| d.origin);
        let (mode, track, total) = (mode_name(self.mode), song.track, self.practice.len());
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
        let (events, time) = ctx.input(|i| (i.events.clone(), i.time));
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
                            if self.demo.is_none() {
                                self.practice.press(note);
                            }
                        } else if !pressed {
                            self.audio.send(Msg::Off(note.pitch()));
                            self.held.remove(&note);
                        }
                    } else if pressed && !repeat {
                        match key {
                            EKey::Space => self.toggle_demo(time),
                            EKey::Escape => self.stop_demo(),
                            EKey::Backspace if self.demo.is_none() => self.practice.back(),
                            EKey::F5 => {
                                self.stop_demo();
                                self.practice.restart();
                            }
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

    /// Start playback from the current step, or stop it.
    fn toggle_demo(&mut self, time: f64) {
        if self.demo.is_some() {
            self.stop_demo();
        } else {
            self.start_demo(time);
        }
    }

    fn start_demo(&mut self, time: f64) {
        let Some(song) = &self.song else { return };
        let steps = &song.mapped.steps;
        let origin = self.practice.position();
        let from = if origin >= steps.len() { 0 } else { origin };
        if steps.is_empty() {
            return;
        }
        let times = step_times(&song.score, &steps[from..]);
        self.demo = Some(Demo {
            origin,
            from,
            started: time,
            times,
            next: 0,
            sounding: Vec::new(),
        });
    }

    /// Stop playback, silence it and go back to where you were.
    fn stop_demo(&mut self) {
        if let Some(demo) = self.demo.take() {
            for (key, _) in demo.sounding {
                if !self.held.contains(&key) {
                    self.audio.send(Msg::Off(key.pitch()));
                }
            }
            self.practice.seek(demo.origin);
        }
    }

    /// Advance playback to `time`: start due steps, release finished notes.
    fn tick_demo(&mut self, time: f64, ctx: &egui::Context) {
        let Some(demo) = &mut self.demo else { return };
        let Some(song) = &self.song else { return };
        let t = (time - demo.started) * f64::from(self.speed);
        let steps = &song.mapped.steps[demo.from..];
        while demo.next < demo.times.len() && demo.times[demo.next].0 <= t {
            let (_, end) = demo.times[demo.next];
            for &key in &steps[demo.next].keys {
                // Re-striking a key that is still sounding: release it first.
                if let Some(i) = demo.sounding.iter().position(|(k, _)| *k == key) {
                    demo.sounding.remove(i);
                    self.audio.send(Msg::Off(key.pitch()));
                }
                self.audio.send(Msg::On(key.pitch()));
                demo.sounding.push((key, end));
            }
            self.practice.seek(demo.from + demo.next);
            demo.next += 1;
        }
        let held = &self.held;
        let audio = &self.audio;
        demo.sounding.retain(|&(key, end)| {
            if end <= t {
                if !held.contains(&key) {
                    audio.send(Msg::Off(key.pitch()));
                }
                false
            } else {
                true
            }
        });
        if demo.next >= demo.times.len() && demo.sounding.is_empty() {
            self.stop_demo();
        } else {
            ctx.request_repaint();
        }
    }

    /// Keys the playback is sounding right now.
    fn demo_keys(&self) -> Vec<Key> {
        self.demo
            .as_ref()
            .map(|d| d.sounding.iter().map(|(k, _)| *k).collect())
            .unwrap_or_default()
    }

    /// Top strip: library toggle, app name, the song title, and file actions.
    fn header(&mut self, ui: &mut egui::Ui) {
        ui.horizontal(|ui| {
            let toggle = if self.state.library_open {
                "◀ 曲库"
            } else {
                "☰ 曲库"
            };
            if ui
                .add(egui::Button::new(toggle).frame(false))
                .on_hover_text(if self.state.library_open {
                    "收起曲库"
                } else {
                    "展开曲库"
                })
                .clicked()
            {
                self.state.library_open = !self.state.library_open;
                self.dirty = true;
            }
            ui.add_space(6.0);
            ui.label(egui::RichText::new("LaptopPiano").size(13.0).color(FAINT));
            if let Some(song) = &self.song {
                ui.add_space(4.0);
                ui.label(egui::RichText::new(&song.title).size(20.0).strong().color(TEXT));
            }
            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                if ui.button("⌨ 键位").clicked() {
                    self.keymap_open = !self.keymap_open;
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
                if ui.button("📂 打开 MIDI…").clicked() {
                    if let Some(path) = rfd::FileDialog::new().add_filter("MIDI", &["mid", "midi"]).pick_file() {
                        self.import_midi(&path);
                    }
                }
            });
        });
    }

    /// Controls for the current song: mode, track, playback, restart/back.
    fn toolbar(&mut self, ui: &mut egui::Ui) {
        let time = ui.input(|i| i.time);
        ui.horizontal(|ui| {
            let before = self.mode;
            segmented(
                ui,
                &mut self.mode,
                &[(Mode::Melody, "只弹旋律"), (Mode::Chords, "带和弦")],
            )
            .on_hover_text("只弹旋律：每步一个键（同时响的音只取最高的）\n带和弦：同时响的音最多三个一起按");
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

            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                let playing = self.demo.is_some();
                if ui
                    .add_enabled(!playing, egui::Button::new("← 退一步"))
                    .on_hover_text("Backspace")
                    .clicked()
                {
                    self.practice.back();
                }
                if ui.button("⟲ 重新开始").on_hover_text("F5").clicked() {
                    self.stop_demo();
                    self.practice.restart();
                }
                ui.add_space(8.0);
                let mut speed = self.speed;
                segmented(ui, &mut speed, SPEEDS).on_hover_text("试听速度");
                self.speed = speed;
                let (text, fill) = if playing {
                    ("■ 停止", TEAL)
                } else {
                    ("▶ 试听", AMBER)
                };
                let button = egui::Button::new(
                    egui::RichText::new(text)
                        .color(Color32::from_rgb(0x1a, 0x14, 0x08))
                        .strong(),
                )
                .fill(fill)
                .min_size(Vec2::new(86.0, 30.0));
                if ui
                    .add_enabled(!self.practice.is_empty(), button)
                    .on_hover_text("按原曲节奏从当前位置放一遍，键盘上会亮出对应的键（空格）")
                    .clicked()
                {
                    self.toggle_demo(time);
                }
            });
        });
    }

    /// Step counter, a slim seek bar, and what the mapper changed.
    fn progress_bar(&mut self, ui: &mut egui::Ui) {
        let total = self.practice.len();
        if total == 0 {
            return;
        }
        ui.horizontal(|ui| {
            let pos = self.practice.position();
            ui.label(
                egui::RichText::new(format!("{} / {}", (pos + 1).min(total), total))
                    .size(13.0)
                    .color(DIM),
            );
            let width = ui.available_width() - 4.0;
            let (rect, resp) = ui.allocate_exact_size(Vec2::new(width, 18.0), Sense::click_and_drag());
            let bar = Rect::from_center_size(rect.center(), Vec2::new(rect.width(), 6.0));
            let p = ui.painter();
            p.rect_filled(bar, CornerRadius::same(3), BORDER);
            let frac = pos as f32 / total as f32;
            let done = Rect::from_min_max(bar.min, Pos2::new(bar.left() + bar.width() * frac, bar.bottom()));
            p.rect_filled(
                done,
                CornerRadius::same(3),
                if self.demo.is_some() { TEAL } else { AMBER },
            );
            let knob = Pos2::new(done.right(), bar.center().y);
            p.circle_filled(knob, if resp.hovered() || resp.dragged() { 7.0 } else { 5.0 }, TEXT);
            if self.demo.is_none() && (resp.clicked() || resp.dragged()) {
                if let Some(at) = resp.interact_pointer_pos() {
                    let f = ((at.x - bar.left()) / bar.width()).clamp(0.0, 1.0);
                    self.practice.seek(((f * total as f32) as usize).min(total - 1));
                }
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
                ui.label(egui::RichText::new(notes.join(" · ")).size(12.5).color(FAINT));
            }
        }
    }

    /// Left side: built-in songs and imported MIDI files, with how far you got.
    fn library(&mut self, ui: &mut egui::Ui) {
        let current = self.song.as_ref().map(|s| s.id.clone()).unwrap_or_default();
        let mut open: Option<String> = None;
        let mut open_builtin: Option<&'static str> = None;
        let mut delete: Option<String> = None;

        egui::ScrollArea::vertical().auto_shrink([false, false]).show(ui, |ui| {
            section(ui, "内置曲目");
            for song in SONGS {
                let id = format!("builtin:{}", song.title);
                if song_row(ui, song.title, current == id, self.entry(&id), false).0 {
                    open_builtin = Some(song.title);
                }
            }
            ui.add_space(12.0);
            section(ui, "我导入的");
            let mut imported: Vec<&Entry> = self
                .state
                .entries
                .iter()
                .filter(|e| matches!(e.source, Source::Midi { .. }))
                .collect();
            imported.sort_by_key(|e| std::cmp::Reverse(e.last_played));
            if imported.is_empty() {
                ui.label(
                    egui::RichText::new("用右上角的按钮导入，\n或把 .mid / .mp3 拖进窗口")
                        .size(12.5)
                        .color(FAINT),
                );
            }
            for e in imported {
                let (clicked, removed) = song_row(ui, &e.title, current == e.id, Some(e), true);
                if clicked {
                    open = Some(e.id.clone());
                }
                if removed {
                    delete = Some(e.id.clone());
                }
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
                ui.label(egui::RichText::new("点一个音下面的按钮，再按你想用的键。Esc 取消。").color(DIM));
                ui.add_space(6.0);
                egui::Grid::new("keymap").spacing([6.0, 6.0]).show(ui, |ui| {
                    for row in [Row::High, Row::Middle, Row::Low] {
                        ui.label(egui::RichText::new(row_name(row)).color(DIM));
                        for key in Key::all().filter(|k| k.row() == row) {
                            let text = if self.capturing == Some(key) {
                                "按一个键…".to_string()
                            } else {
                                format!("{} {}", key.solfege(), self.keymap.label(key))
                            };
                            if ui
                                .add(egui::Button::new(text).min_size(Vec2::new(74.0, 30.0)))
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

    /// The big prompt: current step in large keys, then the next few laid out by rhythm.
    fn prompt(&self, ui: &mut egui::Ui, rect: Rect) {
        let painter = ui.painter_at(rect);
        let center = rect.center();
        if self.practice.is_empty() {
            painter.text(
                center,
                Align2::CENTER_CENTER,
                "随便按 Q–U、A–J、Z–M 试试，或者在左边选一首歌",
                FontId::proportional(22.0),
                DIM,
            );
            return;
        }
        let Some(step) = self.practice.current() else {
            painter.text(
                center - Vec2::new(0.0, 24.0),
                Align2::CENTER_CENTER,
                "弹完啦！",
                FontId::proportional(56.0),
                AMBER,
            );
            painter.text(
                center + Vec2::new(0.0, 36.0),
                Align2::CENTER_CENTER,
                "按 F5 或点「重新开始」再来一遍，按空格从头试听",
                FontId::proportional(18.0),
                DIM,
            );
            return;
        };
        let playing = self.demo.is_some();
        let tpb = self
            .song
            .as_ref()
            .map_or(480, |s| u64::from(s.score.ticks_per_beat.max(1)));

        // Current step.
        let big = (rect.height() * 0.40).clamp(64.0, 140.0);
        let gap = big * 0.16;
        let n = step.keys.len() as f32;
        let total_w = n * big + (n - 1.0) * gap;
        let top = rect.top() + rect.height() * 0.10;
        theme::caption(
            &painter,
            Pos2::new(center.x, top - 8.0),
            Align2::CENTER_BOTTOM,
            if playing { "正在试听" } else { "现在按" },
        );
        let mut x = center.x - total_w / 2.0;
        for key in &step.keys {
            let r = Rect::from_min_size(Pos2::new(x, top), Vec2::splat(big));
            let cap = if playing {
                Cap::Sounding
            } else if self.practice.pressed().contains(key) {
                Cap::Done
            } else {
                Cap::Target
            };
            theme::keycap(&painter, r, cap, 1.0);
            let face = theme::cap_face(r, cap);
            painter.text(
                face.center() - Vec2::new(0.0, big * 0.12),
                Align2::CENTER_CENTER,
                self.keymap.label(*key),
                FontId::proportional(big * 0.46),
                theme::cap_text(cap),
            );
            draw_degree(
                &painter,
                face.center() + Vec2::new(0.0, big * 0.28),
                big * 0.13,
                *key,
                theme::cap_text(cap).gamma_multiply(0.75),
            );
            x += big + gap;
        }

        // Upcoming steps, spaced by how long each note lasts.
        let pos = self.practice.position();
        let all = self.song.as_ref().map(|s| &s.mapped.steps[..]).unwrap_or(&[]);
        let upcoming = self.practice.upcoming(UPCOMING);
        let y = top + big + big * 0.38;
        if upcoming.is_empty() {
            painter.text(
                Pos2::new(center.x, y + 20.0),
                Align2::CENTER_CENTER,
                "最后一个！",
                FontId::proportional(18.0),
                DIM,
            );
            return;
        }
        let small = (big * 0.42).clamp(34.0, 56.0);
        // Beats from each step to the one after it (the current step first).
        let beats = |i: usize| -> f32 {
            match (all.get(i), all.get(i + 1)) {
                (Some(a), Some(b)) => (b.start.saturating_sub(a.start)) as f32 / tpb as f32,
                (Some(a), None) => (a.end.saturating_sub(a.start)) as f32 / tpb as f32,
                _ => 1.0,
            }
            .clamp(0.25, 4.0)
        };
        let widths: Vec<f32> = upcoming
            .iter()
            .map(|s| s.keys.len() as f32 * small + (s.keys.len() as f32 - 1.0) * 4.0)
            .collect();
        let max_w = rect.width() - 40.0;
        let mut unit = small * 1.3;
        let slots = |unit: f32| -> Vec<f32> {
            widths
                .iter()
                .enumerate()
                .map(|(i, w)| (beats(pos + 1 + i) * unit).max(w + small * 0.22))
                .collect()
        };
        let mut slot = slots(unit);
        while slot.iter().sum::<f32>() > max_w && unit > small * 0.3 {
            unit *= 0.9;
            slot = slots(unit);
        }
        let row_w: f32 = slot.iter().sum::<f32>() - small * 0.22;
        let left = center.x - row_w / 2.0;
        theme::caption(
            &painter,
            Pos2::new(left, y - 6.0),
            Align2::LEFT_BOTTOM,
            "接下来 · 间距 = 节奏长短",
        );
        let mut x = left;
        for (i, ((s, w), sw)) in upcoming.iter().zip(&widths).zip(&slot).enumerate() {
            let fade = (1.0 - i as f32 / (UPCOMING as f32 + 1.0)).max(0.35);
            let mut kx = x;
            for key in &s.keys {
                let r = Rect::from_min_size(Pos2::new(kx, y), Vec2::splat(small));
                theme::keycap(&painter, r, Cap::Idle, fade);
                let face = theme::cap_face(r, Cap::Idle);
                painter.text(
                    face.center() - Vec2::new(0.0, small * 0.17),
                    Align2::CENTER_CENTER,
                    self.keymap.label(*key),
                    FontId::proportional(small * 0.40),
                    TEXT.gamma_multiply(fade),
                );
                draw_degree(
                    &painter,
                    face.center() + Vec2::new(0.0, small * 0.24),
                    small * 0.15,
                    *key,
                    DIM.gamma_multiply(fade),
                );
                kx += small + 4.0;
            }
            // Duration line under the key, reaching towards the next note.
            let line_y = y + small + 8.0;
            let len = (sw - small * 0.22).max(*w);
            painter.line_segment(
                [Pos2::new(x + 2.0, line_y), Pos2::new(x + len - 2.0, line_y)],
                Stroke::new(3.0, AMBER.gamma_multiply(0.45 * fade)),
            );
            x += sw;
        }
    }

    /// Picture of the three keyboard rows, staggered like a real keyboard.
    fn keyboard(&self, ui: &mut egui::Ui, rect: Rect) {
        let playing = self.demo.is_some();
        let demo_keys = self.demo_keys();
        let targets: Vec<Key> = if playing {
            Vec::new()
        } else {
            self.practice.current().map(|s| s.keys.clone()).unwrap_or_default()
        };
        let next: Vec<Key> = if playing {
            Vec::new()
        } else {
            self.practice
                .upcoming(1)
                .first()
                .map(|s| s.keys.clone())
                .unwrap_or_default()
        };

        let size = (rect.width() / 9.2).min(rect.height() / 3.7).min(84.0);
        let gap = size * 0.12;
        let rows = [(Row::High, 0.0), (Row::Middle, 0.3), (Row::Low, 0.8)];
        let block_w = 7.0 * size + 6.0 * gap + 0.8 * size;
        let block_h = 3.0 * size + 2.0 * gap;
        let left = rect.center().x - block_w / 2.0 + size * 0.3;
        let top = rect.center().y - block_h / 2.0;

        // A plate behind the keys, like a laptop deck.
        let plate = Rect::from_min_size(
            Pos2::new(left - size * 0.95, top),
            Vec2::new(block_w + size * 0.95, block_h),
        )
        .expand(size * 0.28);
        let painter = ui.painter_at(rect);
        painter.rect_filled(plate, CornerRadius::same(18), CARD);
        painter.rect_stroke(
            plate,
            CornerRadius::same(18),
            Stroke::new(1.0, BORDER),
            egui::StrokeKind::Inside,
        );

        for (r, (row, offset)) in rows.iter().enumerate() {
            let y = top + r as f32 * (size + gap);
            painter.text(
                Pos2::new(left + offset * size - size * 0.22, y + size / 2.0),
                Align2::RIGHT_CENTER,
                row_name(*row),
                FontId::proportional((size * 0.2).clamp(11.0, 15.0)),
                FAINT,
            );
            for (i, key) in Key::all().filter(|k| k.row() == *row).enumerate() {
                let x = left + offset * size + i as f32 * (size + gap);
                let kr = Rect::from_min_size(Pos2::new(x, y), Vec2::splat(size));
                let target = targets.contains(&key) && !self.practice.pressed().contains(&key);
                let cap = if self.held.contains(&key) || demo_keys.contains(&key) {
                    Cap::Sounding
                } else if target {
                    Cap::Target
                } else {
                    Cap::Idle
                };
                theme::keycap(&painter, kr, cap, 1.0);
                let face = theme::cap_face(kr, cap);
                if next.contains(&key) && cap == Cap::Idle {
                    painter.rect_stroke(
                        face.shrink(1.0),
                        CornerRadius::same((size * 0.16) as u8),
                        Stroke::new(2.0, AMBER.gamma_multiply(0.55)),
                        egui::StrokeKind::Inside,
                    );
                }
                painter.text(
                    face.left_top() + Vec2::new(size * 0.13, size * 0.08),
                    Align2::LEFT_TOP,
                    self.keymap.label(key),
                    FontId::proportional(size * 0.30),
                    theme::cap_text(cap),
                );
                draw_degree(
                    &painter,
                    face.center() + Vec2::new(size * 0.14, size * 0.12),
                    size * 0.15,
                    key,
                    if cap == Cap::Idle {
                        DIM
                    } else {
                        theme::cap_text(cap).gamma_multiply(0.8)
                    },
                );
            }
        }
    }
}

impl eframe::App for PianoApp {
    fn ui(&mut self, ui: &mut egui::Ui, _frame: &mut eframe::Frame) {
        let ctx = ui.ctx().clone();
        let time = ctx.input(|i| i.time);
        self.handle_input(&ctx);
        self.tick_demo(time, &ctx);
        self.poll_job();
        self.sync_entry();
        let closing = ctx.input(|i| i.viewport().close_requested());
        if closing {
            self.stop_demo();
        }
        if self.dirty && (closing || time - self.last_save >= SAVE_INTERVAL) {
            self.save();
            self.last_save = time;
        } else if self.dirty {
            ctx.request_repaint_after(std::time::Duration::from_secs_f64(SAVE_INTERVAL));
        }

        egui::Panel::top("header")
            .frame(
                egui::Frame::new()
                    .fill(PANEL)
                    .inner_margin(egui::Margin::symmetric(14, 10)),
            )
            .show(ui, |ui| {
                self.header(ui);
            });
        egui::Panel::bottom("status")
            .frame(egui::Frame::new().fill(BG).inner_margin(egui::Margin::symmetric(16, 6)))
            .show(ui, |ui| {
                ui.label(
                    egui::RichText::new(format!(
                        "{} · 切到英文输入法效果最好 · 空格 试听 · Backspace 退一步 · F5 重新开始 · 进度自动保存",
                        self.audio.status
                    ))
                    .size(12.0)
                    .color(FAINT),
                );
            });
        if self.state.library_open {
            egui::Panel::left("library")
                .frame(
                    egui::Frame::new()
                        .fill(PANEL)
                        .inner_margin(egui::Margin::symmetric(10, 12)),
                )
                .default_size(220.0)
                .size_range(170.0..=360.0)
                .show(ui, |ui| {
                    self.library(ui);
                });
        }
        self.keymap_window(&ctx);
        egui::CentralPanel::default()
            .frame(
                egui::Frame::new()
                    .fill(BG)
                    .inner_margin(egui::Margin::symmetric(18, 14)),
            )
            .show(ui, |ui| {
                theme::card().show(ui, |ui| {
                    self.toolbar(ui);
                    self.progress_bar(ui);
                    if let Some(job) = &self.job {
                        let p = job.progress.load(Ordering::Relaxed) as f32 / 1000.0;
                        ui.horizontal(|ui| {
                            ui.label(egui::RichText::new(format!("正在扒谱「{}」…", job.title)).color(DIM));
                            ui.add(egui::ProgressBar::new(p).show_percentage().desired_width(240.0));
                        });
                    }
                    if let Some(err) = &self.error {
                        ui.colored_label(RED, err);
                    }
                });
                ui.add_space(6.0);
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

/// Start and end of each step in seconds, relative to the first, with long silences shortened.
fn step_times(score: &Score, steps: &[Step]) -> Vec<(f64, f64)> {
    let Some(first) = steps.first() else { return Vec::new() };
    let origin = score.seconds(first.start);
    let mut out: Vec<(f64, f64)> = Vec::with_capacity(steps.len());
    let mut cut = 0.0;
    let mut prev_end = 0.0;
    for (i, step) in steps.iter().enumerate() {
        let start = score.seconds(step.start) - origin;
        let end = score.seconds(step.end.max(step.start + 1)) - origin;
        if i > 0 && start - cut - prev_end > MAX_GAP {
            cut += start - cut - prev_end - MAX_GAP;
        }
        let (s, e) = (start - cut, (end - cut).max(start - cut + 0.08));
        prev_end = prev_end.max(e);
        out.push((s, e));
    }
    out
}

fn row_name(row: Row) -> &'static str {
    match row {
        Row::High => "高音",
        Row::Middle => "中音",
        Row::Low => "低音",
    }
}

/// A row of toggle buttons that behave like one control.
fn segmented<T: PartialEq + Copy>(ui: &mut egui::Ui, value: &mut T, options: &[(T, &str)]) -> egui::Response {
    let frame = egui::Frame::new()
        .fill(BG)
        .stroke(Stroke::new(1.0, BORDER))
        .corner_radius(CornerRadius::same(9))
        .inner_margin(egui::Margin::same(3));
    frame
        .show(ui, |ui| {
            ui.spacing_mut().item_spacing.x = 2.0;
            ui.horizontal(|ui| {
                // In a right-to-left row, lay the options out reversed so they still read left to right.
                let ordered: Vec<&(T, &str)> = if ui.layout().prefer_right_to_left() {
                    options.iter().rev().collect()
                } else {
                    options.iter().collect()
                };
                for &&(option, label) in &ordered {
                    let on = *value == option;
                    let text =
                        egui::RichText::new(label).color(if on { Color32::from_rgb(0x1a, 0x14, 0x08) } else { DIM });
                    let button = egui::Button::new(text)
                        .fill(if on { AMBER } else { Color32::TRANSPARENT })
                        .stroke(Stroke::NONE)
                        .corner_radius(CornerRadius::same(7))
                        .min_size(Vec2::new(0.0, 24.0));
                    if ui.add(button).clicked() {
                        *value = option;
                    }
                }
            });
        })
        .response
}

fn section(ui: &mut egui::Ui, title: &str) {
    ui.add_space(2.0);
    ui.label(egui::RichText::new(title).size(12.5).color(FAINT).strong());
    ui.add_space(2.0);
}

/// One song in the library: title, a thin progress line, and optionally a delete button.
/// Returns (clicked, delete clicked).
fn song_row(ui: &mut egui::Ui, title: &str, current: bool, entry: Option<&Entry>, removable: bool) -> (bool, bool) {
    let width = ui.available_width();
    let height = 40.0;
    let (rect, resp) = ui.allocate_exact_size(Vec2::new(width, height), Sense::click());
    let p = ui.painter();
    let fill = if current {
        CARD
    } else if resp.hovered() {
        CARD.gamma_multiply(0.7)
    } else {
        Color32::TRANSPARENT
    };
    p.rect_filled(rect, CornerRadius::same(9), fill);
    if current {
        let bar = Rect::from_min_size(rect.left_top() + Vec2::new(0.0, 9.0), Vec2::new(3.0, height - 18.0));
        p.rect_filled(bar, CornerRadius::same(2), AMBER);
    }
    let progress = entry
        .filter(|e| e.total > 0)
        .map(|e| (e.position.min(e.total), e.total));
    let label = match progress {
        Some((pos, total)) if pos >= total => "弹完".to_string(),
        Some((pos, total)) if pos > 0 => format!("{}%", pos * 100 / total),
        _ => String::new(),
    };
    let right = rect.right() - if removable { 30.0 } else { 10.0 };
    let title_rect = Rect::from_min_max(
        rect.left_top() + Vec2::new(12.0, 0.0),
        Pos2::new(right - 34.0, rect.bottom()),
    );
    let galley = ui.painter().layout(
        title.to_string(),
        FontId::proportional(14.5),
        if current { TEXT } else { TEXT.gamma_multiply(0.85) },
        f32::INFINITY,
    );
    ui.painter()
        .with_clip_rect(title_rect)
        .galley(Pos2::new(title_rect.left(), rect.top() + 9.0), galley, TEXT);
    ui.painter().text(
        Pos2::new(right, rect.top() + 18.0),
        Align2::RIGHT_CENTER,
        label,
        FontId::proportional(12.0),
        DIM,
    );
    if let Some((pos, total)) = progress {
        let track = Rect::from_min_size(
            Pos2::new(rect.left() + 12.0, rect.bottom() - 9.0),
            Vec2::new(right - rect.left() - 12.0, 3.0),
        );
        ui.painter().rect_filled(track, CornerRadius::same(2), BORDER);
        let done = Rect::from_min_size(track.min, Vec2::new(track.width() * pos as f32 / total as f32, 3.0));
        ui.painter()
            .rect_filled(done, CornerRadius::same(2), AMBER.gamma_multiply(0.8));
    }
    let mut removed = false;
    if removable {
        let x = Rect::from_center_size(Pos2::new(rect.right() - 15.0, rect.center().y), Vec2::splat(22.0));
        let xr = ui.interact(x, resp.id.with("delete"), Sense::click());
        if resp.hovered() || xr.hovered() {
            ui.painter().text(
                x.center(),
                Align2::CENTER_CENTER,
                "✕",
                FontId::proportional(13.0),
                if xr.hovered() { RED } else { FAINT },
            );
        }
        removed = xr.on_hover_text("从曲库删除").clicked();
    }
    (resp.clicked() && !removed, removed)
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn playback_times_follow_the_score_and_shorten_long_silences() {
        let score = notation::parse("bpm=60 C4 D4:2 R:10 E4").unwrap();
        let mapped = map(&score, &Options::default());
        let times = step_times(&score, &mapped.steps);
        assert_eq!(times[0], (0.0, 1.0));
        assert_eq!(times[1], (1.0, 3.0));
        // 10 s of rest becomes MAX_GAP.
        assert_eq!(times[2].0, 3.0 + MAX_GAP);
    }
}
