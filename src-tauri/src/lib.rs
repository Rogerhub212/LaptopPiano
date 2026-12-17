//! LaptopPiano 2.0 Studio — Tauri v2 Rust backend.

pub mod audio;
pub mod piano;
pub mod storage;

use std::path::Path;
use std::sync::Mutex;

use laptoppiano_mapper::{map_timeline, notation, parse_midi, songs, KeyLayout, TimelineMapped, TimelineOptions};
use laptoppiano_transcribe::{transcribe_file_with_preset, TranscribePreset};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};

use crate::audio::{AudioHandle, AudioSettings, Msg};
use crate::storage::{now_secs, LibraryState, Storage, StoredSong};

pub struct AppState {
    pub audio: AudioHandle,
    pub storage: Storage,
    pub library: Mutex<LibraryState>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SongSummary {
    pub id: String,
    pub title: String,
    pub subtitle: String,
    /// `"builtin"`, `"midi"`, or `"transcribed"`.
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
    title: String,
    progress: f32,
}

#[derive(Debug, Clone, Serialize)]
struct TranscribeDoneEvent {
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
fn play_metronome(state: State<'_, AppState>, accent: bool) {
    state.audio.send(Msg::Metronome { accent });
}

#[tauri::command]
fn update_audio_settings(state: State<'_, AppState>, settings: AudioSettings) {
    state.audio.send(Msg::UpdateSettings(settings));
}

#[tauri::command]
fn get_audio_status(state: State<'_, AppState>) -> String {
    state.audio.status.clone()
}

#[tauri::command]
fn list_songs(state: State<'_, AppState>) -> Vec<SongSummary> {
    let lib = state.library.lock().unwrap_or_else(|e| e.into_inner());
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

#[tauri::command]
fn load_song(
    state: State<'_, AppState>,
    id: String,
    layout: KeyLayout,
    track: Option<usize>,
) -> Result<LoadedSong, String> {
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
            id,
            title: song.title.to_string(),
            subtitle: song.subtitle.to_string(),
            timeline,
        });
    }

    let entry = {
        let lib = state.library.lock().unwrap_or_else(|e| e.into_inner());
        lib.songs
            .iter()
            .find(|s| s.id == id)
            .cloned()
            .ok_or_else(|| format!("曲库中找不到曲目：{id}"))?
    };

    let bytes = state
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

fn register_midi_bytes(
    state: &AppState,
    bytes: &[u8],
    title: String,
    source_type: &str,
    extra_subtitle: Option<&str>,
) -> Result<SongSummary, String> {
    let score = parse_midi(bytes).map_err(|e| format!("解析 MIDI 失败：{e}"))?;
    if score.notes.is_empty() {
        return Err("这个 MIDI 文件里没有音符".to_string());
    }
    let file = state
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
    let summary = SongSummary::from(&stored);

    let mut lib = state.library.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(existing) = lib.songs.iter_mut().find(|s| s.id == id) {
        existing.title = stored.title;
        existing.subtitle = stored.subtitle;
        existing.bpm = stored.bpm;
        existing.beats_per_bar = stored.beats_per_bar;
        existing.created_at = stored.created_at;
    } else {
        lib.songs.push(stored);
    }
    state.storage.save(&lib).map_err(|e| format!("保存曲库索引失败：{e}"))?;

    Ok(summary)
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
    register_midi_bytes(&state, &bytes, title, "midi", None)
}

#[tauri::command]
fn start_transcription(path: String, preset: String, app: AppHandle) -> Result<(), String> {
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
                    title: title.clone(),
                    progress: 0.0,
                },
            );

            let res = transcribe_file_with_preset(Path::new(&path), preset_enum, |progress| {
                let _ = app.emit(
                    "transcribe-progress",
                    TranscribeProgressEvent {
                        title: title.clone(),
                        progress,
                    },
                );
            });

            match res {
                Ok(midi_bytes) => {
                    let state = app.state::<AppState>();
                    match register_midi_bytes(&state, &midi_bytes, title.clone(), "transcribed", Some(preset_label)) {
                        Ok(song) => {
                            let _ = app.emit(
                                "transcribe-done",
                                TranscribeDoneEvent {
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

#[tauri::command]
fn delete_song(state: State<'_, AppState>, id: String) -> Result<(), String> {
    if id.starts_with("builtin:") {
        return Err("内置示范曲目不能删除".to_string());
    }
    let mut lib = state.library.lock().unwrap_or_else(|e| e.into_inner());
    let Some(pos) = lib.songs.iter().position(|s| s.id == id) else {
        return Err(format!("曲库中找不到曲目：{id}"));
    };
    let removed = lib.songs.remove(pos);
    lib.progress.remove(&id);
    // Only remove the underlying MIDI file if no other entry references it.
    let still_used = lib.songs.iter().any(|s| s.file == removed.file);
    if !still_used {
        state.storage.delete_midi(&removed.file);
    }
    state.storage.save(&lib).map_err(|e| format!("保存曲库索引失败：{e}"))?;
    Ok(())
}

#[tauri::command]
fn save_progress(state: State<'_, AppState>, id: String, progress_pct: u8) -> Result<(), String> {
    let clamped = progress_pct.min(100);
    let mut lib = state.library.lock().unwrap_or_else(|e| e.into_inner());
    lib.progress.insert(id.clone(), clamped);
    if let Some(song) = lib.songs.iter_mut().find(|s| s.id == id) {
        song.progress_pct = clamped;
    }
    state.storage.save(&lib).map_err(|e| format!("保存练习进度失败：{e}"))?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let audio = AudioHandle::start();
    let storage = Storage::user();
    let library = storage.load();

    tauri::Builder::default()
        .manage(AppState {
            audio,
            storage,
            library: Mutex::new(library),
        })
        .invoke_handler(tauri::generate_handler![
            note_on,
            note_off,
            all_notes_off,
            set_pedal,
            play_metronome,
            update_audio_settings,
            get_audio_status,
            list_songs,
            load_song,
            import_midi_file,
            start_transcription,
            pick_midi_dialog,
            pick_audio_dialog,
            delete_song,
            save_progress,
        ])
        .run(tauri::generate_context!())
        .expect("error while running LaptopPiano Tauri application");
}
