//! LaptopPiano 2.0 Studio — Tauri v2 Rust backend.

pub mod audio;
pub mod piano;
pub mod records;
pub mod storage;

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use laptoppiano_mapper::{map_timeline, notation, parse_midi, songs, KeyLayout, TimelineMapped, TimelineOptions};
use laptoppiano_transcribe::{transcribe_file_with_preset, TranscribePreset};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};

use crate::audio::tiers::PianoTierState;
use crate::audio::{AudioHandle, AudioSettings, MetronomeAccent, Msg};
use crate::records::{RecordsMeta, RecordsStore, SongRecord};
use crate::storage::{now_secs, LibraryState, Storage, StoredSong};

/// Thread-safe library index and MIDI file manager shared by Tauri commands.
pub struct LibraryStore {
    pub storage: Storage,
    pub library: Mutex<LibraryState>,
    pub load_error: Option<String>,
}

impl LibraryStore {
    pub fn load_from(storage: Storage) -> Self {
        let (library, load_error) = match storage.load() {
            Ok(lib) => (lib, None),
            Err(err) => {
                eprintln!("[laptoppiano] failed to load library index: {err}");
                (LibraryState::default(), Some(err.to_string()))
            }
        };
        Self {
            storage,
            library: Mutex::new(library),
            load_error,
        }
    }

    fn ensure_writable(&self) -> Result<(), String> {
        if let Some(err) = &self.load_error {
            return Err(format!("曲库索引加载失败，已禁止覆盖原文件：{err}"));
        }
        Ok(())
    }

    pub fn list_songs(&self) -> Vec<SongSummary> {
        let lib = self.library.lock().unwrap_or_else(|e| e.into_inner());
        let mut out = Vec::with_capacity(lib.songs.len() + songs::SONGS.len());

        // User-imported and transcribed songs first (newest first).
        let mut user_songs: Vec<&StoredSong> = lib.songs.iter().collect();
        user_songs.sort_by(|a, b| b.created_at.cmp(&a.created_at));
        for s in user_songs {
            let progress_pct = lib.progress.get(&s.id).copied().unwrap_or(s.progress_pct);
            out.push(SongSummary {
                id: s.id.clone(),
                title: s.title.clone(),
                subtitle: s.subtitle.clone(),
                source_type: s.source_type.clone(),
                bpm: s.bpm,
                beats_per_bar: s.beats_per_bar,
                progress_pct,
            });
        }

        // Built-in public-domain songs.
        for s in songs::SONGS {
            let id = format!("builtin:{}", s.title);
            let progress_pct = lib.progress.get(&id).copied().unwrap_or(0);
            out.push(SongSummary {
                id,
                title: s.title.to_string(),
                subtitle: s.subtitle.to_string(),
                source_type: "builtin".to_string(),
                bpm: s.bpm,
                beats_per_bar: s.beats_per_bar,
                progress_pct,
            });
        }

        out
    }

    pub fn load_song(&self, id: &str, layout: KeyLayout, track: Option<usize>) -> Result<LoadedSong, String> {
        let options = TimelineOptions {
            layout,
            tracks: track.map(|t| vec![t]),
            keep_original_key: true,
        };

        if let Some(title) = id.strip_prefix("builtin:") {
            let song = songs::SONGS
                .iter()
                .find(|s| s.title == title)
                .ok_or_else(|| format!("找不到内置曲目：{title}"))?;
            let score = notation::parse_song(song.notes, song.accompaniment, song.bpm, song.beats_per_bar)
                .map_err(|e| format!("解析内置曲目失败：{e}"))?;
            let timeline = map_timeline(&score, &options);
            return Ok(LoadedSong {
                id: id.to_string(),
                title: song.title.to_string(),
                subtitle: song.subtitle.to_string(),
                timeline,
            });
        }

        let entry = {
            let lib = self.library.lock().unwrap_or_else(|e| e.into_inner());
            lib.songs
                .iter()
                .find(|s| s.id == id)
                .cloned()
                .ok_or_else(|| format!("曲库中找不到曲目：{id}"))?
        };

        let bytes = self
            .storage
            .read_midi(&entry.file)
            .map_err(|e| format!("读取 MIDI 文件失败：{e}"))?;
        let score = parse_midi(&bytes).map_err(|e| format!("解析 MIDI 失败：{e}"))?;
        let timeline = map_timeline(&score, &options);

        Ok(LoadedSong {
            id: entry.id,
            title: entry.title,
            subtitle: entry.subtitle,
            timeline,
        })
    }

    pub fn register_midi_bytes(
        &self,
        bytes: &[u8],
        title: String,
        source_type: &str,
        extra_subtitle: Option<&str>,
    ) -> Result<SongSummary, String> {
        self.ensure_writable()?;
        let score = parse_midi(bytes).map_err(|e| format!("解析 MIDI 失败：{e}"))?;
        if score.notes.is_empty() {
            return Err("这个 MIDI 文件里没有音符".to_string());
        }
        // Serialize file reuse with deletion of the last reference, through index commit.
        let mut lib = self.library.lock().unwrap_or_else(|e| e.into_inner());
        let file = self
            .storage
            .store_midi(bytes)
            .map_err(|e| format!("保存 MIDI 文件失败：{e}"))?;

        let id = format!("{source_type}:{file}");
        let bpm = score.initial_bpm().round();
        let beats_per_bar = score.beats_per_bar;
        let subtitle = match extra_subtitle {
            Some(tag) => format!("{tag} · {} BPM · {} 音符", bpm as u32, score.notes.len()),
            None => format!("MIDI · {} BPM · {} 音符", bpm as u32, score.notes.len()),
        };

        let stored = StoredSong {
            id: id.clone(),
            title,
            subtitle,
            source_type: source_type.to_string(),
            file,
            bpm,
            beats_per_bar,
            progress_pct: 0,
            created_at: now_secs(),
        };

        let mut next_lib = lib.clone();
        let summary = if let Some(existing) = next_lib.songs.iter_mut().find(|s| s.id == id) {
            existing.title = stored.title;
            existing.subtitle = stored.subtitle;
            existing.bpm = stored.bpm;
            existing.beats_per_bar = stored.beats_per_bar;
            existing.created_at = stored.created_at;
            let mut summary = SongSummary::from(&*existing);
            if let Some(&pct) = next_lib.progress.get(&id) {
                summary.progress_pct = pct;
            }
            summary
        } else {
            let summary = SongSummary::from(&stored);
            next_lib.songs.push(stored);
            summary
        };
        self.storage
            .save(&next_lib)
            .map_err(|e| format!("保存曲库索引失败：{e}"))?;
        *lib = next_lib;

        Ok(summary)
    }

    pub fn delete_song(&self, id: &str) -> Result<(), String> {
        if id.starts_with("builtin:") {
            return Err("内置示范曲目不能删除".to_string());
        }
        self.ensure_writable()?;
        let mut lib = self.library.lock().unwrap_or_else(|e| e.into_inner());
        let Some(pos) = lib.songs.iter().position(|s| s.id == id) else {
            return Err(format!("曲库中找不到曲目：{id}"));
        };
        let mut next_lib = lib.clone();
        let removed = next_lib.songs.remove(pos);
        next_lib.progress.remove(id);
        let still_used = next_lib.songs.iter().any(|s| s.file == removed.file);

        // Persist the updated index FIRST before mutating memory or removing MIDI files.
        self.storage
            .save(&next_lib)
            .map_err(|e| format!("保存曲库索引失败：{e}"))?;
        *lib = next_lib;

        // Only remove the underlying MIDI file if no other entry references it.
        // Tolerate file deletion errors so an already-saved index remains valid.
        if !still_used {
            if let Err(err) = self.storage.delete_midi(&removed.file) {
                eprintln!(
                    "[laptoppiano] failed to remove unreferenced MIDI {}: {err}",
                    removed.file
                );
            }
        }
        Ok(())
    }

    /// Persist practice progress (`0..=100`) using monotonic high-water mark semantics,
    /// skipping redundant disk writes when the incoming value does not exceed the stored progress.
    pub fn save_progress(&self, id: &str, progress_pct: u8) -> Result<(), String> {
        self.ensure_writable()?;
        let incoming = progress_pct.min(100);
        let mut lib = self.library.lock().unwrap_or_else(|e| e.into_inner());
        let existing = lib
            .progress
            .get(id)
            .copied()
            .into_iter()
            .chain(lib.songs.iter().find(|s| s.id == id).map(|s| s.progress_pct))
            .max()
            .unwrap_or(0)
            .min(100);
        let new_progress = existing.max(incoming);
        if new_progress <= existing {
            return Ok(());
        }

        let mut next_lib = lib.clone();
        next_lib.progress.insert(id.to_string(), new_progress);
        if let Some(song) = next_lib.songs.iter_mut().find(|s| s.id == id) {
            song.progress_pct = new_progress;
        }
        self.storage
            .save(&next_lib)
            .map_err(|e| format!("保存练习进度失败：{e}"))?;
        *lib = next_lib;
        Ok(())
    }

    /// Normalize an incoming floating-point progress percentage from IPC (`None`/non-finite ignored).
    pub fn save_progress_f64(&self, id: &str, progress_pct: Option<f64>) -> Result<(), String> {
        self.ensure_writable()?;
        let Some(incoming) = normalize_progress_pct(progress_pct) else {
            return Ok(());
        };
        self.save_progress(id, incoming)
    }

    /// Save a freestyle recording as a user work (`work:<file>`, source_type `"work"`).
    pub fn save_work(&self, bytes: &[u8], title: &str) -> Result<SongSummary, String> {
        let title = validate_song_title(title)?;
        self.register_midi_bytes(bytes, title, WORK_SOURCE, Some("作品"))
    }

    /// Rename a user work. Only `work:` ids are accepted; title is trimmed to 1–40 chars.
    pub fn rename_song(&self, id: &str, title: &str) -> Result<SongSummary, String> {
        let title = validate_rename(id, title)?;
        self.ensure_writable()?;
        let mut lib = self.library.lock().unwrap_or_else(|e| e.into_inner());
        let mut next_lib = lib.clone();
        let Some(entry) = next_lib.songs.iter_mut().find(|s| s.id == id) else {
            return Err(format!("曲库中找不到曲目：{id}"));
        };
        entry.title = title;
        let mut summary = SongSummary::from(&*entry);
        if let Some(&pct) = next_lib.progress.get(id) {
            summary.progress_pct = pct;
        }
        self.storage
            .save(&next_lib)
            .map_err(|e| format!("保存曲库索引失败：{e}"))?;
        *lib = next_lib;
        Ok(summary)
    }

    /// Raw MIDI bytes for export: built-ins are rendered from notation, others read from disk.
    pub fn song_midi_bytes(&self, id: &str) -> Result<Vec<u8>, String> {
        if let Some(title) = id.strip_prefix("builtin:") {
            return storage::builtin_midi_bytes(title);
        }
        let file = {
            let lib = self.library.lock().unwrap_or_else(|e| e.into_inner());
            lib.songs
                .iter()
                .find(|s| s.id == id)
                .map(|s| s.file.clone())
                .ok_or_else(|| format!("曲库中找不到曲目：{id}"))?
        };
        self.storage
            .read_midi(&file)
            .map_err(|e| format!("读取 MIDI 文件失败：{e}"))
    }
}

const WORK_SOURCE: &str = "work";
const WORK_PREFIX: &str = "work:";
const MAX_TITLE_CHARS: usize = 40;

/// Trim and check a song title: 1–40 characters (Unicode scalar values).
pub fn validate_song_title(title: &str) -> Result<String, String> {
    let trimmed = title.trim();
    let len = trimmed.chars().count();
    if len == 0 {
        return Err("名称不能为空".to_string());
    }
    if len > MAX_TITLE_CHARS {
        return Err(format!("名称最多 {MAX_TITLE_CHARS} 个字"));
    }
    Ok(trimmed.to_string())
}

/// Rename guard: only user works (`work:` ids) may be renamed.
pub fn validate_rename(id: &str, title: &str) -> Result<String, String> {
    if !id.starts_with(WORK_PREFIX) {
        return Err("只有自己录的作品可以改名".to_string());
    }
    validate_song_title(title)
}

/// Turn a display title into a safe `.mid` file name for the save dialog.
pub fn export_file_name(default_name: &str) -> String {
    let cleaned: String = default_name
        .trim()
        .chars()
        .map(|c| match c {
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' => '_',
            c if c.is_control() => '_',
            c => c,
        })
        .collect();
    let cleaned = cleaned.trim_end_matches(['.', ' ']).to_string();
    let stem = if cleaned.is_empty() {
        "LaptopPiano".to_string()
    } else {
        cleaned
    };
    if stem.to_ascii_lowercase().ends_with(".mid") {
        stem
    } else {
        format!("{stem}.mid")
    }
}

fn normalize_progress_pct(raw: Option<f64>) -> Option<u8> {
    let value = raw?;
    if !value.is_finite() {
        return None;
    }
    Some(value.clamp(0.0, 100.0).round() as u8)
}

pub struct AppState {
    pub audio: AudioHandle,
    pub library: LibraryStore,
    pub records: RecordsStore,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SongSummary {
    pub id: String,
    pub title: String,
    pub subtitle: String,
    /// `"builtin"`, `"midi"`, `"transcribed"`, or `"work"`.
    pub source_type: String,
    pub bpm: f32,
    pub beats_per_bar: u8,
    pub progress_pct: u8,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LoadedSong {
    pub id: String,
    pub title: String,
    pub subtitle: String,
    pub timeline: TimelineMapped,
}

#[derive(Debug, Clone, Serialize)]
struct TranscribeProgressEvent {
    job_id: String,
    title: String,
    progress: f32,
}

#[derive(Debug, Clone, Serialize)]
struct TranscribeDoneEvent {
    job_id: String,
    ok: bool,
    song: Option<SongSummary>,
    error: Option<String>,
}

impl From<&StoredSong> for SongSummary {
    fn from(s: &StoredSong) -> Self {
        SongSummary {
            id: s.id.clone(),
            title: s.title.clone(),
            subtitle: s.subtitle.clone(),
            source_type: s.source_type.clone(),
            bpm: s.bpm,
            beats_per_bar: s.beats_per_bar,
            progress_pct: s.progress_pct,
        }
    }
}

#[tauri::command]
fn note_on(
    state: State<'_, AppState>,
    pitch: u8,
    velocity: u8,
    is_accomp: bool,
    channel: Option<u8>,
    program: Option<u8>,
    is_drum: Option<bool>,
) {
    state.audio.send(Msg::NoteOn {
        pitch,
        velocity,
        is_accomp,
        channel: channel.unwrap_or(if is_accomp { 1 } else { 0 }),
        program: program.unwrap_or(0),
        is_drum: is_drum.unwrap_or(false),
    });
}

#[tauri::command]
fn note_off(state: State<'_, AppState>, pitch: u8, is_accomp: bool, channel: Option<u8>, is_drum: Option<bool>) {
    state.audio.send(Msg::NoteOff {
        pitch,
        is_accomp,
        channel: channel.unwrap_or(if is_accomp { 1 } else { 0 }),
        is_drum: is_drum.unwrap_or(false),
    });
}

#[tauri::command]
fn all_notes_off(state: State<'_, AppState>) {
    state.audio.send(Msg::AllOff);
}

#[tauri::command]
fn set_pedal(state: State<'_, AppState>, down: bool) {
    state.audio.send(Msg::Pedal(down));
}

#[tauri::command]
fn play_metronome(state: State<'_, AppState>, accent: bool, accent_level: Option<String>) {
    let level = MetronomeAccent::from_ipc(accent, accent_level.as_deref());
    state.audio.send(Msg::Metronome { accent: level });
}

#[tauri::command]
fn update_audio_settings(state: State<'_, AppState>, settings: AudioSettings) {
    state.audio.send(Msg::UpdateSettings(settings));
}

#[tauri::command]
fn get_piano_tiers(state: State<'_, AppState>) -> PianoTierState {
    state.audio.tiers.snapshot()
}

#[tauri::command]
fn set_piano_tier(state: State<'_, AppState>, id: String) -> PianoTierState {
    state.audio.tiers.select(&id)
}

#[tauri::command]
fn download_piano_tier(state: State<'_, AppState>, id: String) -> PianoTierState {
    state.audio.tiers.download(&id)
}

#[tauri::command]
fn cancel_piano_download(state: State<'_, AppState>) -> PianoTierState {
    state.audio.tiers.cancel_download()
}

#[tauri::command]
async fn get_audio_status(app: AppHandle) -> String {
    tauri::async_runtime::spawn_blocking(move || app.state::<AppState>().audio.status())
        .await
        .unwrap_or_else(|_| "音频初始化失败".to_string())
}

#[tauri::command]
fn list_songs(state: State<'_, AppState>) -> Vec<SongSummary> {
    state.library.list_songs()
}

#[tauri::command]
fn load_song(
    state: State<'_, AppState>,
    id: String,
    layout: KeyLayout,
    track: Option<usize>,
) -> Result<LoadedSong, String> {
    state.library.load_song(&id, layout, track)
}

#[tauri::command]
fn import_midi_file(state: State<'_, AppState>, path: String) -> Result<SongSummary, String> {
    let p = Path::new(&path);
    let bytes = std::fs::read(p).map_err(|e| format!("读取文件失败：{e}"))?;
    let title = p
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "未命名 MIDI".to_string());
    state.library.register_midi_bytes(&bytes, title, "midi", None)
}

#[tauri::command]
fn start_transcription(path: String, preset: String, job_id: String, app: AppHandle) -> Result<(), String> {
    let p = Path::new(&path);
    if !p.exists() {
        return Err(format!("找不到音频文件：{path}"));
    }
    let stem = p
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "音频曲目".to_string());
    let title = format!("{stem}（扒谱）");
    let preset_enum = TranscribePreset::from_name(&preset);
    let preset_label = match preset_enum {
        TranscribePreset::SoloPiano => "AI 扒谱 · 独奏钢琴",
        TranscribePreset::Vocals => "AI 扒谱 · 人声旋律",
        TranscribePreset::FullMix => "AI 扒谱 · 完整混音",
    };

    std::thread::Builder::new()
        .name("laptoppiano-transcribe".into())
        .spawn(move || {
            let _ = app.emit(
                "transcribe-progress",
                TranscribeProgressEvent {
                    job_id: job_id.clone(),
                    title: title.clone(),
                    progress: 0.0,
                },
            );

            let res = transcribe_file_with_preset(Path::new(&path), preset_enum, |progress| {
                let _ = app.emit(
                    "transcribe-progress",
                    TranscribeProgressEvent {
                        job_id: job_id.clone(),
                        title: title.clone(),
                        progress,
                    },
                );
            });

            match res {
                Ok(midi_bytes) => {
                    let state = app.state::<AppState>();
                    match state.library.register_midi_bytes(&midi_bytes, title.clone(), "transcribed", Some(preset_label)) {
                        Ok(song) => {
                            let _ = app.emit(
                                "transcribe-done",
                                TranscribeDoneEvent {
                                    job_id: job_id.clone(),
                                    ok: true,
                                    song: Some(song),
                                    error: None,
                                },
                            );
                        }
                        Err(err) => {
                            let _ = app.emit(
                                "transcribe-done",
                                TranscribeDoneEvent {
                                    job_id: job_id.clone(),
                                    ok: false,
                                    song: None,
                                    error: Some(err),
                                },
                            );
                        }
                    }
                }
                Err(err) => {
                    let _ = app.emit(
                        "transcribe-done",
                        TranscribeDoneEvent {
                            job_id: job_id.clone(),
                            ok: false,
                            song: None,
                            error: Some(err.to_string()),
                        },
                    );
                }
            }
        })
        .map_err(|e| format!("无法启动扒谱线程：{e}"))?;

    Ok(())
}

#[tauri::command]
async fn pick_midi_dialog(app: AppHandle) -> Result<Option<String>, String> {
    pick_file_cross_platform(app, "选择 MIDI 乐谱文件", "MIDI 文件", &["mid", "midi"]).await
}

#[tauri::command]
async fn pick_audio_dialog(app: AppHandle) -> Result<Option<String>, String> {
    pick_file_cross_platform(
        app,
        "选择音频文件进行离线 AI 扒谱",
        "音频文件",
        &["mp3", "wav", "flac", "ogg", "m4a", "aac"],
    )
    .await
}

async fn pick_file_cross_platform(
    #[allow(unused_variables)] app: AppHandle,
    title: &'static str,
    filter_name: &'static str,
    extensions: &'static [&'static str],
) -> Result<Option<String>, String> {
    #[cfg(target_os = "macos")]
    {
        // AppKit on macOS requires NSOpenPanel (rfd::FileDialog) to run on the main thread.
        let (tx, rx) = std::sync::mpsc::channel();
        app.run_on_main_thread(move || {
            let picked = rfd::FileDialog::new()
                .set_title(title)
                .add_filter(filter_name, extensions)
                .pick_file()
                .map(|p| p.to_string_lossy().into_owned());
            let _ = tx.send(picked);
        })
        .map_err(|e| format!("无法在主线程打开文件选择器：{e}"))?;
        tauri::async_runtime::spawn_blocking(move || rx.recv().map_err(|e| format!("文件选择器已取消：{e}")))
            .await
            .map_err(|e| format!("打开文件选择器失败：{e}"))?
    }
    #[cfg(not(target_os = "macos"))]
    {
        tauri::async_runtime::spawn_blocking(move || {
            rfd::FileDialog::new()
                .set_title(title)
                .add_filter(filter_name, extensions)
                .pick_file()
                .map(|p| p.to_string_lossy().into_owned())
        })
        .await
        .map_err(|e| format!("打开文件选择器失败：{e}"))
    }
}

async fn save_file_cross_platform(
    #[allow(unused_variables)] app: AppHandle,
    title: &'static str,
    filter_name: &'static str,
    extensions: &'static [&'static str],
    default_name: String,
) -> Result<Option<PathBuf>, String> {
    #[cfg(target_os = "macos")]
    {
        // AppKit on macOS requires NSSavePanel (rfd::FileDialog) to run on the main thread.
        let (tx, rx) = std::sync::mpsc::channel();
        app.run_on_main_thread(move || {
            let picked = rfd::FileDialog::new()
                .set_title(title)
                .set_file_name(default_name)
                .add_filter(filter_name, extensions)
                .save_file();
            let _ = tx.send(picked);
        })
        .map_err(|e| format!("无法在主线程打开保存对话框：{e}"))?;
        tauri::async_runtime::spawn_blocking(move || rx.recv().map_err(|e| format!("保存对话框已取消：{e}")))
            .await
            .map_err(|e| format!("打开保存对话框失败：{e}"))?
    }
    #[cfg(not(target_os = "macos"))]
    {
        tauri::async_runtime::spawn_blocking(move || {
            rfd::FileDialog::new()
                .set_title(title)
                .set_file_name(default_name)
                .add_filter(filter_name, extensions)
                .save_file()
        })
        .await
        .map_err(|e| format!("打开保存对话框失败：{e}"))
    }
}

#[tauri::command]
fn save_work(state: State<'_, AppState>, title: String, bytes: Vec<u8>) -> Result<SongSummary, String> {
    state.library.save_work(&bytes, &title)
}

#[tauri::command]
fn rename_song(state: State<'_, AppState>, id: String, title: String) -> Result<SongSummary, String> {
    state.library.rename_song(&id, &title)
}

#[tauri::command]
async fn export_song_midi(app: AppHandle, id: String, default_name: String) -> Result<Option<String>, String> {
    // Read bytes before opening the dialog so a missing song fails without asking for a path.
    let bytes = app.state::<AppState>().library.song_midi_bytes(&id)?;
    let picked = save_file_cross_platform(
        app.clone(),
        "导出 MIDI 文件",
        "MIDI 文件",
        &["mid"],
        export_file_name(&default_name),
    )
    .await?;
    let Some(mut path) = picked else {
        return Ok(None);
    };
    if path.extension().is_none() {
        path.set_extension("mid");
    }
    storage::write_atomic(&path, &bytes, false).map_err(|e| format!("写入 MIDI 文件失败：{e}"))?;
    Ok(Some(path.to_string_lossy().into_owned()))
}

#[tauri::command]
fn get_records_meta(state: State<'_, AppState>) -> RecordsMeta {
    state.records.meta()
}

#[tauri::command]
fn save_records_meta(state: State<'_, AppState>, meta: RecordsMeta) -> Result<RecordsMeta, String> {
    state.records.save_meta(meta)
}

#[tauri::command]
fn delete_song(state: State<'_, AppState>, id: String) -> Result<(), String> {
    state.library.delete_song(&id)
}

#[tauri::command]
fn save_progress(state: State<'_, AppState>, id: String, progress_pct: Option<f64>) -> Result<(), String> {
    state.library.save_progress_f64(&id, progress_pct)
}

#[tauri::command]
fn get_song_records(state: State<'_, AppState>) -> std::collections::HashMap<String, SongRecord> {
    state.records.all()
}

#[tauri::command]
fn save_song_record(
    state: State<'_, AppState>,
    id: String,
    record: SongRecord,
) -> Result<SongRecord, String> {
    state.records.save(id, record)
}

#[tauri::command]
fn take_records_notice(state: State<'_, AppState>) -> Option<String> {
    state.records.take_notice()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let handle = app.handle().clone();
            let audio = AudioHandle::start(move |state| {
                let _ = handle.emit("piano-tiers-changed", state);
            });
            let library = LibraryStore::load_from(Storage::user());
            let records = RecordsStore::user();
            app.manage(AppState { audio, library, records });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            note_on,
            note_off,
            all_notes_off,
            set_pedal,
            play_metronome,
            update_audio_settings,
            get_audio_status,
            get_piano_tiers,
            set_piano_tier,
            download_piano_tier,
            cancel_piano_download,
            list_songs,
            load_song,
            import_midi_file,
            start_transcription,
            pick_midi_dialog,
            pick_audio_dialog,
            delete_song,
            save_progress,
            get_song_records,
            save_song_record,
            take_records_notice,
            save_work,
            rename_song,
            export_song_midi,
            get_records_meta,
            save_records_meta,
        ])
        .run(tauri::generate_context!())
        .expect("error while running LaptopPiano Tauri application");
}

#[cfg(test)]
mod tests {
    use super::*;
    use laptoppiano_mapper::{write_midi, Note};
    use std::path::PathBuf;
    use std::sync::atomic::{AtomicU64, Ordering};

    static TEST_DIR_SEQ: AtomicU64 = AtomicU64::new(0);

    struct TempDir(PathBuf);

    impl TempDir {
        fn new(label: &str) -> Self {
            let seq = TEST_DIR_SEQ.fetch_add(1, Ordering::Relaxed);
            let path = std::env::temp_dir().join(format!(
                "laptoppiano-lib-test-{label}-{}-{seq}",
                std::process::id()
            ));
            let _ = std::fs::remove_dir_all(&path);
            std::fs::create_dir_all(&path).expect("create temp dir");
            Self(path)
        }

        fn path(&self) -> &Path {
            &self.0
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    fn synthetic_midi(pitches: &[u8]) -> Vec<u8> {
        let notes: Vec<Note> = pitches
            .iter()
            .enumerate()
            .map(|(i, &pitch)| Note {
                start: (i as u64) * 480,
                end: (i as u64) * 480 + 360,
                pitch,
                track: 0,
                velocity: 84,
                channel: 0,
                program: 0,
            })
            .collect();
        write_midi(&notes, 480)
    }

    #[test]
    fn corrupted_index_blocks_save_progress_import_and_delete_from_overwriting() {
        let dir = TempDir::new("corrupt-guard");
        let index_path = dir.path().join("library.json");
        let corrupt = b"{broken json";
        std::fs::write(&index_path, corrupt).unwrap();

        let store = LibraryStore::load_from(Storage::at(dir.path()));
        assert!(store.load_error.is_some(), "corrupted index must surface load_error");
        assert!(!store.list_songs().is_empty(), "builtin songs should remain browsable");

        assert!(store.save_progress("builtin:小星星", 50).is_err());
        assert!(store
            .register_midi_bytes(&synthetic_midi(&[60, 64]), "Test".into(), "midi", None)
            .is_err());
        assert!(store.delete_song("midi:missing.mid").is_err());
        assert_eq!(std::fs::read(&index_path).unwrap(), corrupt);
    }

    #[test]
    fn delete_song_when_index_save_fails_keeps_midi_and_old_index_intact() {
        let dir = TempDir::new("delete-save-fail");
        let store = LibraryStore::load_from(Storage::at(dir.path()));
        let midi = synthetic_midi(&[60, 62, 64]);
        let summary = store
            .register_midi_bytes(&midi, "Keep Me".into(), "midi", None)
            .unwrap();
        store.save_progress(&summary.id, 65).unwrap();

        let stored_file = {
            let lib = store.library.lock().unwrap();
            lib.songs[0].file.clone()
        };

        store.storage.set_fail_index_replace(true);
        let err = store
            .delete_song(&summary.id)
            .expect_err("delete_song must propagate index save failure");
        assert!(!err.is_empty());
        store.storage.set_fail_index_replace(false);

        // In-memory state, MIDI file, and on-disk index must all remain intact.
        assert!(
            store.list_songs().iter().any(|s| s.id == summary.id && s.progress_pct == 65),
            "in-memory song list must not drop song when save fails"
        );
        assert_eq!(store.storage.read_midi(&stored_file).unwrap(), midi);
        assert!(store.load_song(&summary.id, KeyLayout::White21, None).is_ok());

        let reloaded = LibraryStore::load_from(Storage::at(dir.path()));
        assert!(reloaded
            .list_songs()
            .iter()
            .any(|s| s.id == summary.id && s.progress_pct == 65));
        assert!(reloaded.load_song(&summary.id, KeyLayout::White21, None).is_ok());
    }

    #[test]
    fn shared_midi_deleted_only_when_last_referencing_song_is_removed() {
        let dir = TempDir::new("shared-midi");
        let store = LibraryStore::load_from(Storage::at(dir.path()));
        let midi = synthetic_midi(&[60, 64, 67]);

        let song_midi = store
            .register_midi_bytes(&midi, "Imported Copy".into(), "midi", None)
            .unwrap();
        let song_transcribed = store
            .register_midi_bytes(&midi, "Transcribed Copy".into(), "transcribed", Some("AI 扒谱"))
            .unwrap();
        assert_ne!(song_midi.id, song_transcribed.id);

        let shared_file = {
            let lib = store.library.lock().unwrap();
            assert_eq!(lib.songs.len(), 2);
            assert_eq!(lib.songs[0].file, lib.songs[1].file);
            lib.songs[0].file.clone()
        };

        // Deleting first referencing song must keep the shared MIDI file intact.
        store.delete_song(&song_midi.id).unwrap();
        assert_eq!(store.storage.read_midi(&shared_file).unwrap(), midi);
        assert!(store.load_song(&song_transcribed.id, KeyLayout::White21, None).is_ok());

        let after_first = LibraryStore::load_from(Storage::at(dir.path()));
        assert!(!after_first.list_songs().iter().any(|s| s.id == song_midi.id));
        assert!(after_first.list_songs().iter().any(|s| s.id == song_transcribed.id));
        assert!(after_first
            .load_song(&song_transcribed.id, KeyLayout::White21, None)
            .is_ok());

        // Deleting the last referencing song cleans up the MIDI file.
        after_first.delete_song(&song_transcribed.id).unwrap();
        assert!(after_first.storage.read_midi(&shared_file).is_err());
        let after_last = LibraryStore::load_from(Storage::at(dir.path()));
        assert!(after_last
            .list_songs()
            .iter()
            .all(|s| s.source_type == "builtin"));
    }

    #[test]
    fn delete_song_tolerates_midi_cleanup_failure_after_index_saved() {
        let dir = TempDir::new("cleanup-fail");
        let store = LibraryStore::load_from(Storage::at(dir.path()));
        let midi = synthetic_midi(&[65, 69, 72]);
        let song = store
            .register_midi_bytes(&midi, "Orphan OK".into(), "midi", None)
            .unwrap();
        let file = {
            let lib = store.library.lock().unwrap();
            lib.songs[0].file.clone()
        };

        store.storage.set_fail_midi_delete(true);
        store
            .delete_song(&song.id)
            .expect("saved index deletion should succeed even if MIDI file cleanup fails");
        store.storage.set_fail_midi_delete(false);

        assert!(!store.list_songs().iter().any(|s| s.id == song.id));
        // Orphaned file still exists on disk, while reloaded index has removed the song cleanly.
        assert_eq!(store.storage.read_midi(&file).unwrap(), midi);
        let reloaded = LibraryStore::load_from(Storage::at(dir.path()));
        assert!(reloaded.load_error.is_none());
        assert!(!reloaded.list_songs().iter().any(|s| s.id == song.id));
    }

    #[test]
    fn practice_progress_and_song_list_preserved_after_reload() {
        let dir = TempDir::new("persist-reload");
        let store = LibraryStore::load_from(Storage::at(dir.path()));

        let s1 = store
            .register_midi_bytes(&synthetic_midi(&[60, 62]), "First Song".into(), "midi", None)
            .unwrap();
        let s2 = store
            .register_midi_bytes(&synthetic_midi(&[64, 67]), "Second Song".into(), "midi", None)
            .unwrap();

        store.save_progress(&s1.id, 42).unwrap();
        store.save_progress("builtin:小星星", 88).unwrap();

        let reloaded = LibraryStore::load_from(Storage::at(dir.path()));
        assert!(reloaded.load_error.is_none());
        let list = reloaded.list_songs();

        let r1 = list.iter().find(|s| s.id == s1.id).expect("first song present");
        let r2 = list.iter().find(|s| s.id == s2.id).expect("second song present");
        let rb = list
            .iter()
            .find(|s| s.id == "builtin:小星星")
            .expect("builtin song present");

        assert_eq!(r1.title, "First Song");
        assert_eq!(r1.progress_pct, 42);
        assert_eq!(r2.title, "Second Song");
        assert_eq!(r2.progress_pct, 0);
        assert_eq!(rb.progress_pct, 88);
        assert!(reloaded.load_song(&s1.id, KeyLayout::White21, None).is_ok());
        assert!(reloaded.load_song(&s2.id, KeyLayout::White21, None).is_ok());
    }

    #[test]
    fn save_progress_enforces_high_water_mark_and_skips_redundant_writes() {
        let dir = TempDir::new("progress-hwm");
        let store = LibraryStore::load_from(Storage::at(dir.path()));
        let song = store
            .register_midi_bytes(&synthetic_midi(&[60, 64, 67]), "HWM Song".into(), "midi", None)
            .unwrap();

        store.save_progress(&song.id, 80).unwrap();
        store.save_progress("builtin:小星星", 80).unwrap();

        // Fail any attempted disk writes to prove equal/lower/non-finite saves are no-ops.
        store.storage.set_fail_index_replace(true);
        store.save_progress(&song.id, 80).unwrap();
        store.save_progress(&song.id, 10).unwrap();
        store.save_progress_f64(&song.id, Some(10.0)).unwrap();
        store.save_progress_f64(&song.id, Some(-15.0)).unwrap();
        store.save_progress_f64(&song.id, Some(f64::NAN)).unwrap();
        store.save_progress_f64(&song.id, Some(f64::INFINITY)).unwrap();
        store.save_progress_f64(&song.id, None).unwrap();
        store.save_progress("builtin:小星星", 10).unwrap();

        // Higher progress must attempt a disk write (and surface the failure without corrupting memory).
        assert!(store.save_progress(&song.id, 95).is_err());
        store.storage.set_fail_index_replace(false);

        let mid_list = store.list_songs();
        assert_eq!(mid_list.iter().find(|s| s.id == song.id).unwrap().progress_pct, 80);
        assert_eq!(
            mid_list.iter().find(|s| s.id == "builtin:小星星").unwrap().progress_pct,
            80
        );

        // Exceeding 100 clamps to 100 and persists across reload.
        store.save_progress_f64(&song.id, Some(140.0)).unwrap();
        store.save_progress("builtin:小星星", 100).unwrap();

        let reloaded = LibraryStore::load_from(Storage::at(dir.path()));
        let reloaded_list = reloaded.list_songs();
        assert_eq!(reloaded_list.iter().find(|s| s.id == song.id).unwrap().progress_pct, 100);
        assert_eq!(
            reloaded_list.iter().find(|s| s.id == "builtin:小星星").unwrap().progress_pct,
            100
        );
    }

    #[test]
    fn save_progress_survives_replay_from_zero_after_reload() {
        let dir = TempDir::new("progress-replay");
        let store = LibraryStore::load_from(Storage::at(dir.path()));
        let song = store
            .register_midi_bytes(&synthetic_midi(&[62, 65, 69]), "Replay Song".into(), "midi", None)
            .unwrap();

        store.save_progress(&song.id, 80).unwrap();
        store.save_progress("builtin:小星星", 80).unwrap();

        // Simulate restarting and replaying from 0% -> 10%: historical 80% must not be downgraded.
        let restarted = LibraryStore::load_from(Storage::at(dir.path()));
        restarted.save_progress(&song.id, 0).unwrap();
        restarted.save_progress(&song.id, 10).unwrap();
        restarted.save_progress("builtin:小星星", 0).unwrap();
        restarted.save_progress("builtin:小星星", 10).unwrap();

        let after = LibraryStore::load_from(Storage::at(dir.path()));
        let list = after.list_songs();
        assert_eq!(list.iter().find(|s| s.id == song.id).unwrap().progress_pct, 80);
        assert_eq!(
            list.iter().find(|s| s.id == "builtin:小星星").unwrap().progress_pct,
            80
        );
    }

    #[test]
    fn concurrent_last_delete_and_reimport_keep_shared_file_readable() {
        let dir = TempDir::new("race-reimport");
        let store = LibraryStore::load_from(Storage::at(dir.path()));
        let midi = synthetic_midi(&[60, 64]);
        let first = store.register_midi_bytes(&midi, "A".into(), "midi", None).unwrap();
        let start = std::sync::Barrier::new(2);
        let added = std::thread::scope(|scope| {
            let worker = scope.spawn(|| {
                start.wait();
                store.register_midi_bytes(&midi, "B".into(), "transcribed", None).unwrap()
            });
            start.wait();
            store.delete_song(&first.id).unwrap();
            worker.join().unwrap()
        });
        let reopened = LibraryStore::load_from(Storage::at(dir.path()));
        assert!(reopened.load_song(&added.id, KeyLayout::White21, None).is_ok());
    }

    #[test]
    fn rename_validation_boundaries() {
        assert_eq!(validate_rename("work:a.mid", "  新名字  ").unwrap(), "新名字");
        assert!(validate_rename("work:a.mid", "").is_err());
        assert!(validate_rename("work:a.mid", "   \t ").is_err());
        let forty: String = "音".repeat(40);
        assert_eq!(validate_rename("work:a.mid", &format!(" {forty} ")).unwrap(), forty);
        assert!(validate_rename("work:a.mid", &"音".repeat(41)).is_err());
        assert!(validate_rename("work:a.mid", "a").is_ok());
        assert!(validate_rename("midi:a.mid", "ok").is_err());
        assert!(validate_rename("builtin:小星星", "ok").is_err());
        assert!(validate_rename("transcribed:a.mid", "ok").is_err());
    }

    #[test]
    fn export_file_name_is_safe_and_ends_with_mid() {
        assert_eq!(export_file_name("作品 12-21 14:30"), "作品 12-21 14_30.mid");
        assert_eq!(export_file_name("a/b\\c?.mid"), "a_b_c_.mid");
        assert_eq!(export_file_name("  "), "LaptopPiano.mid");
        assert_eq!(export_file_name("Song.MID"), "Song.MID");
    }

    #[test]
    fn save_work_uses_work_prefix_and_source_type_then_rename_and_delete() {
        let dir = TempDir::new("save-work");
        let store = LibraryStore::load_from(Storage::at(dir.path()));
        let midi = synthetic_midi(&[60, 64, 67]);
        let saved = store.save_work(&midi, "  作品 12-21 14:30 ").unwrap();
        assert!(saved.id.starts_with("work:"), "id = {}", saved.id);
        assert_eq!(saved.source_type, "work");
        assert_eq!(saved.title, "作品 12-21 14:30");
        assert!(saved.subtitle.starts_with("作品"));

        let listed = store.list_songs();
        let entry = listed.iter().find(|s| s.id == saved.id).unwrap();
        assert_eq!(entry.source_type, "work");
        assert_eq!(store.song_midi_bytes(&saved.id).unwrap(), midi);

        let renamed = store.rename_song(&saved.id, " 新曲 ").unwrap();
        assert_eq!(renamed.title, "新曲");
        let reloaded = LibraryStore::load_from(Storage::at(dir.path()));
        assert!(reloaded
            .list_songs()
            .iter()
            .any(|s| s.id == saved.id && s.title == "新曲"));
        assert!(reloaded.rename_song("work:missing.mid", "x").is_err());

        reloaded.delete_song(&saved.id).unwrap();
        assert!(!reloaded.list_songs().iter().any(|s| s.id == saved.id));
        assert!(store.save_work(&midi, "   ").is_err());
    }

    #[test]
    fn builtin_songs_can_be_rendered_for_export() {
        let store = LibraryStore::load_from(Storage::at(TempDir::new("builtin-export").path()));
        let first = store
            .list_songs()
            .into_iter()
            .find(|s| s.source_type == "builtin")
            .unwrap();
        let bytes = store.song_midi_bytes(&first.id).unwrap();
        let score = parse_midi(&bytes).unwrap();
        assert!(!score.notes.is_empty());
        assert!(store.song_midi_bytes("builtin:不存在").is_err());
    }
}
