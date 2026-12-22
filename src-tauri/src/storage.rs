//! Persistent user song library & progress storage for LaptopPiano 2.0.
//!
//! Data folder:
//! - Override: `LAPTOPPIANO_DATA_DIR` environment variable
//! - Windows: `%APPDATA%\LaptopPiano2\`
//! - macOS: `~/Library/Application Support/LaptopPiano2/`
//! - Linux: `$XDG_DATA_HOME/LaptopPiano2/` or `~/.local/share/LaptopPiano2/`

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;

use serde::{Deserialize, Serialize};

const INDEX_FILE: &str = "library.json";
static TMP_SEQ: AtomicU64 = AtomicU64::new(0);

/// Error returned when reading or parsing an existing `library.json` index fails.
#[derive(Debug)]
pub enum LoadError {
    Io(std::io::Error),
    Parse(serde_json::Error),
}

impl std::fmt::Display for LoadError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            LoadError::Io(err) => write!(f, "读取曲库索引失败：{err}"),
            LoadError::Parse(err) => write!(f, "解析曲库索引失败：{err}"),
        }
    }
}

impl std::error::Error for LoadError {
    fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
        match self {
            LoadError::Io(err) => Some(err),
            LoadError::Parse(err) => Some(err),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StoredSong {
    pub id: String,
    pub title: String,
    pub subtitle: String,
    /// `"midi"` or `"transcribed"`.
    pub source_type: String,
    /// Stored MIDI filename inside `<data_dir>/songs/`.
    pub file: String,
    pub bpm: f32,
    pub beats_per_bar: u8,
    pub progress_pct: u8,
    pub created_at: u64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct LibraryState {
    #[serde(default)]
    pub songs: Vec<StoredSong>,
    /// Per-song progress (0..=100) keyed by song id (covers both built-in and imported songs).
    #[serde(default)]
    pub progress: HashMap<String, u8>,
}

#[derive(Debug, Clone)]
pub struct Storage {
    dir: Option<PathBuf>,
    write_blocked: Arc<AtomicBool>,
    #[cfg(test)]
    fail_index_replace: Arc<AtomicBool>,
    #[cfg(test)]
    fail_midi_delete: Arc<AtomicBool>,
}

impl Storage {
    fn with_optional_dir(dir: Option<PathBuf>) -> Storage {
        Storage {
            dir,
            write_blocked: Arc::new(AtomicBool::new(false)),
            #[cfg(test)]
            fail_index_replace: Arc::new(AtomicBool::new(false)),
            #[cfg(test)]
            fail_midi_delete: Arc::new(AtomicBool::new(false)),
        }
    }

    pub fn user() -> Storage {
        Self::with_optional_dir(data_dir())
    }

    /// Construct a `Storage` rooted at an explicit directory (primarily for tests).
    pub fn at(dir: impl AsRef<Path>) -> Storage {
        Self::with_optional_dir(Some(dir.as_ref().to_path_buf()))
    }

    #[cfg(test)]
    pub(crate) fn set_fail_index_replace(&self, fail: bool) {
        self.fail_index_replace.store(fail, Ordering::SeqCst);
    }

    #[cfg(test)]
    pub(crate) fn set_fail_midi_delete(&self, fail: bool) {
        self.fail_midi_delete.store(fail, Ordering::SeqCst);
    }

    /// Load the library index. A missing file indicates first launch and yields an empty library;
    /// I/O and parse errors are surfaced and lock out subsequent overwrites on this instance.
    pub fn load(&self) -> Result<LibraryState, LoadError> {
        let Some(dir) = &self.dir else {
            self.write_blocked.store(false, Ordering::SeqCst);
            return Ok(LibraryState::default());
        };
        let path = dir.join(INDEX_FILE);
        let bytes = match std::fs::read(&path) {
            Ok(bytes) => bytes,
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => {
                self.write_blocked.store(false, Ordering::SeqCst);
                return Ok(LibraryState::default());
            }
            Err(err) => {
                self.write_blocked.store(true, Ordering::SeqCst);
                return Err(LoadError::Io(err));
            }
        };
        match serde_json::from_slice(&bytes) {
            Ok(state) => {
                self.write_blocked.store(false, Ordering::SeqCst);
                Ok(state)
            }
            Err(err) => {
                self.write_blocked.store(true, Ordering::SeqCst);
                Err(LoadError::Parse(err))
            }
        }
    }

    /// Atomically persist the library index via a synced same-directory temp file.
    pub fn save(&self, state: &LibraryState) -> std::io::Result<()> {
        if self.write_blocked.load(Ordering::SeqCst) {
            return Err(std::io::Error::other(
                "曲库索引此前读取或解析失败，已禁止覆盖原文件",
            ));
        }
        let Some(dir) = &self.dir else {
            return Ok(());
        };
        std::fs::create_dir_all(dir)?;
        let json = serde_json::to_vec_pretty(state).map_err(std::io::Error::other)?;
        let dest = dir.join(INDEX_FILE);
        #[cfg(test)]
        let simulate_fail = self.fail_index_replace.load(Ordering::SeqCst);
        #[cfg(not(test))]
        let simulate_fail = false;
        write_atomic(&dest, &json, simulate_fail)
    }

    /// Copy MIDI bytes into `songs/<hash>.mid` and return the stored filename.
    pub fn store_midi(&self, bytes: &[u8]) -> std::io::Result<String> {
        let name = format!("{:016x}.mid", fnv1a(bytes));
        if let Some(dir) = &self.dir {
            let songs = dir.join("songs");
            std::fs::create_dir_all(&songs)?;
            let path = songs.join(&name);
            if !path.exists() {
                write_atomic(&path, bytes, false)?;
            }
        }
        Ok(name)
    }

    pub fn read_midi(&self, file: &str) -> std::io::Result<Vec<u8>> {
        let dir = self
            .dir
            .as_ref()
            .ok_or_else(|| std::io::Error::other("没有可用的数据目录"))?;
        std::fs::read(dir.join("songs").join(file))
    }

    pub fn delete_midi(&self, file: &str) -> std::io::Result<()> {
        if file.is_empty() {
            return Ok(());
        }
        #[cfg(test)]
        if self.fail_midi_delete.load(Ordering::SeqCst) {
            return Err(std::io::Error::new(
                std::io::ErrorKind::PermissionDenied,
                "simulated MIDI delete failure",
            ));
        }
        let Some(dir) = &self.dir else {
            return Ok(());
        };
        match std::fs::remove_file(dir.join("songs").join(file)) {
            Ok(()) => Ok(()),
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(err) => Err(err),
        }
    }
}

fn temp_sibling_path(dest: &Path) -> std::io::Result<PathBuf> {
    let parent = dest.parent().ok_or_else(|| {
        std::io::Error::new(std::io::ErrorKind::InvalidInput, "destination has no parent directory")
    })?;
    let name = dest
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("temp");
    let seq = TMP_SEQ.fetch_add(1, Ordering::Relaxed);
    Ok(parent.join(format!("{name}.tmp.{}.{seq}", std::process::id())))
}

pub(crate) fn write_atomic(dest: &Path, bytes: &[u8], simulate_replace_fail: bool) -> std::io::Result<()> {
    let tmp = temp_sibling_path(dest)?;
    let write_res = (|| -> std::io::Result<()> {
        use std::io::Write;
        let mut file = std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&tmp)?;
        file.write_all(bytes)?;
        file.sync_all()?;
        Ok(())
    })();
    if let Err(err) = write_res {
        let _ = std::fs::remove_file(&tmp);
        return Err(err);
    }

    let replace_res = if simulate_replace_fail {
        Err(std::io::Error::other("simulated atomic replace failure"))
    } else {
        replace_file(&tmp, dest)
    };
    if let Err(err) = replace_res {
        let _ = std::fs::remove_file(&tmp);
        return Err(err);
    }
    Ok(())
}

#[cfg(windows)]
fn replace_file(src: &Path, dst: &Path) -> std::io::Result<()> {
    use std::os::windows::ffi::OsStrExt;

    const MOVEFILE_REPLACE_EXISTING: u32 = 0x1;
    const MOVEFILE_WRITE_THROUGH: u32 = 0x8;

    #[link(name = "kernel32")]
    extern "system" {
        fn MoveFileExW(
            lpExistingFileName: *const u16,
            lpNewFileName: *const u16,
            dwFlags: u32,
        ) -> i32;
    }

    fn encode_wide(path: &Path) -> std::io::Result<Vec<u16>> {
        let mut wide: Vec<u16> = path.as_os_str().encode_wide().collect();
        if wide.contains(&0) {
            return Err(std::io::Error::new(
                std::io::ErrorKind::InvalidInput,
                "path contains interior NUL byte",
            ));
        }
        wide.push(0);
        Ok(wide)
    }

    let src_wide = encode_wide(src)?;
    let dst_wide = encode_wide(dst)?;
    // SAFETY: Both pointers refer to NUL-terminated UTF-16 buffers valid for the duration of the call.
    let ok = unsafe {
        MoveFileExW(
            src_wide.as_ptr(),
            dst_wide.as_ptr(),
            MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH,
        )
    };
    if ok == 0 {
        return Err(std::io::Error::last_os_error());
    }
    Ok(())
}

#[cfg(not(windows))]
fn replace_file(src: &Path, dst: &Path) -> std::io::Result<()> {
    std::fs::rename(src, dst)
}

pub(crate) fn data_dir() -> Option<PathBuf> {
    if let Some(custom) = std::env::var_os("LAPTOPPIANO_DATA_DIR") {
        let p = PathBuf::from(custom);
        if !p.as_os_str().is_empty() {
            return Some(p);
        }
    }
    let base = if cfg!(windows) {
        std::env::var_os("APPDATA").map(PathBuf::from)
    } else if cfg!(target_os = "macos") {
        std::env::var_os("HOME").map(|h| PathBuf::from(h).join("Library/Application Support"))
    } else {
        std::env::var_os("XDG_DATA_HOME")
            .map(PathBuf::from)
            .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".local/share")))
    };
    base.map(|b| b.join("LaptopPiano2"))
}

fn fnv1a(bytes: &[u8]) -> u64 {
    let mut h: u64 = 0xcbf29ce484222325;
    for b in bytes {
        h ^= u64::from(*b);
        h = h.wrapping_mul(0x100000001b3);
    }
    h
}

/// Render a built-in song (id `builtin:<title>`, see `LibraryStore::list_songs`) to MIDI bytes.
/// Read-only: built-ins live in code as notation, not as files on disk.
pub fn builtin_midi_bytes(title: &str) -> Result<Vec<u8>, String> {
    use laptoppiano_mapper::{notation, songs, write_midi_with_tempo};

    let song = songs::SONGS
        .iter()
        .find(|s| s.title == title)
        .ok_or_else(|| format!("找不到内置曲目：{title}"))?;
    let score = notation::parse_song(song.notes, song.accompaniment, song.bpm, song.beats_per_bar)
        .map_err(|e| format!("解析内置曲目失败：{e}"))?;
    let ticks_per_beat = u16::try_from(score.ticks_per_beat).unwrap_or(480);
    Ok(write_midi_with_tempo(&score.notes, ticks_per_beat, song.bpm))
}

pub fn now_secs() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::AtomicU64;

    static TEST_DIR_SEQ: AtomicU64 = AtomicU64::new(0);

    struct TempDir(PathBuf);

    impl TempDir {
        fn new(label: &str) -> Self {
            let seq = TEST_DIR_SEQ.fetch_add(1, Ordering::Relaxed);
            let path = std::env::temp_dir().join(format!(
                "laptoppiano-storage-test-{label}-{}-{seq}",
                std::process::id()
            ));
            let _ = std::fs::remove_dir_all(&path);
            std::fs::create_dir_all(&path).expect("create temp test dir");
            Self(path)
        }

        fn path(&self) -> &Path {
            &self.0
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            #[cfg(windows)]
            if let Ok(entries) = std::fs::read_dir(&self.0) {
                for entry in entries.flatten() {
                    if let Ok(meta) = entry.metadata() {
                        let mut perms = meta.permissions();
                        if perms.readonly() {
                            perms.set_readonly(false);
                            let _ = std::fs::set_permissions(entry.path(), perms);
                        }
                    }
                }
            }
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    fn sample_song(id: &str, file: &str, progress_pct: u8) -> StoredSong {
        StoredSong {
            id: id.to_string(),
            title: format!("Song {id}"),
            subtitle: "MIDI · 120 BPM · 2 音符".to_string(),
            source_type: "midi".to_string(),
            file: file.to_string(),
            bpm: 120.0,
            beats_per_bar: 4,
            progress_pct,
            created_at: 1_700_000_000,
        }
    }

    #[test]
    fn missing_index_loads_empty_and_allows_first_save() {
        let dir = TempDir::new("missing");
        let storage = Storage::at(dir.path());

        let loaded = storage.load().expect("missing index should succeed as first run");
        assert!(loaded.songs.is_empty());
        assert!(loaded.progress.is_empty());

        let mut state = LibraryState::default();
        state.songs.push(sample_song("midi:test.mid", "test.mid", 25));
        state.progress.insert("midi:test.mid".to_string(), 25);
        storage.save(&state).expect("first save should succeed");

        let reloaded = storage.load().expect("saved index should reload");
        assert_eq!(reloaded.songs.len(), 1);
        assert_eq!(reloaded.progress.get("midi:test.mid"), Some(&25));
    }

    #[test]
    fn corrupted_json_index_errors_and_blocks_overwrite() {
        let dir = TempDir::new("corrupt");
        let index_path = dir.path().join(INDEX_FILE);
        let corrupt_bytes = br#"{"songs": [{"id": "broken""#;
        std::fs::write(&index_path, corrupt_bytes).unwrap();

        let storage = Storage::at(dir.path());
        let err = storage.load().expect_err("corrupted JSON must return error");
        assert!(matches!(err, LoadError::Parse(_)), "expected Parse error, got {err:?}");

        let save_err = storage
            .save(&LibraryState::default())
            .expect_err("must refuse overwriting after corrupted load");
        assert!(!save_err.to_string().is_empty());
        assert_eq!(
            std::fs::read(&index_path).unwrap(),
            corrupt_bytes,
            "corrupted library.json must remain untouched for recovery"
        );
    }

    #[test]
    fn read_error_errors_and_blocks_overwrite() {
        let dir = TempDir::new("read-err");
        let index_path = dir.path().join(INDEX_FILE);

        let initial_storage = Storage::at(dir.path());
        let mut initial = LibraryState::default();
        initial.songs.push(sample_song("midi:keep.mid", "keep.mid", 70));
        initial.progress.insert("midi:keep.mid".to_string(), 70);
        initial_storage.save(&initial).unwrap();
        let original_bytes = std::fs::read(&index_path).unwrap();

        #[cfg(windows)]
        let _lock = {
            use std::os::windows::fs::OpenOptionsExt;
            std::fs::OpenOptions::new()
                .read(true)
                .share_mode(0)
                .open(&index_path)
                .expect("lock index exclusively")
        };

        #[cfg(not(windows))]
        {
            // Replace with directory when POSIX sharing lock isn't applicable (e.g. non-Windows).
            std::fs::remove_file(&index_path).unwrap();
            std::fs::create_dir(&index_path).unwrap();
        }

        let storage = Storage::at(dir.path());
        let err = storage.load().expect_err("read error must not fall back to empty");
        assert!(matches!(err, LoadError::Io(_)), "expected Io error, got {err:?}");

        assert!(
            storage.save(&LibraryState::default()).is_err(),
            "must refuse overwriting after read failure"
        );

        #[cfg(windows)]
        {
            drop(_lock);
            assert_eq!(std::fs::read(&index_path).unwrap(), original_bytes);
            let recovered = Storage::at(dir.path()).load().expect("index should reload once unlocked");
            assert_eq!(recovered.songs.len(), 1);
            assert_eq!(recovered.progress.get("midi:keep.mid"), Some(&70));
        }
    }

    #[test]
    fn simulated_atomic_replace_failure_preserves_old_index_and_cleans_temp() {
        let dir = TempDir::new("replace-fail");
        let storage = Storage::at(dir.path());

        let mut old_state = LibraryState::default();
        old_state.songs.push(sample_song("midi:old.mid", "old.mid", 80));
        old_state.progress.insert("midi:old.mid".to_string(), 80);
        old_state.progress.insert("builtin:小星星".to_string(), 45);
        storage.save(&old_state).unwrap();

        let mut new_state = LibraryState::default();
        new_state.songs.push(sample_song("midi:new.mid", "new.mid", 10));

        storage.set_fail_index_replace(true);
        let err = storage
            .save(&new_state)
            .expect_err("simulated replace failure should return Err");
        assert!(!err.to_string().is_empty());
        storage.set_fail_index_replace(false);

        let reloaded = Storage::at(dir.path())
            .load()
            .expect("old index must remain intact and valid after replace failure");
        assert_eq!(reloaded.songs.len(), 1);
        assert_eq!(reloaded.songs[0].id, "midi:old.mid");
        assert_eq!(reloaded.songs[0].progress_pct, 80);
        assert_eq!(reloaded.progress.get("midi:old.mid"), Some(&80));
        assert_eq!(reloaded.progress.get("builtin:小星星"), Some(&45));

        let temp_files: Vec<_> = std::fs::read_dir(dir.path())
            .unwrap()
            .filter_map(|e| e.ok())
            .filter(|e| e.file_name().to_string_lossy().contains(".tmp"))
            .collect();
        assert!(temp_files.is_empty(), "temp files should be cleaned up, found: {temp_files:?}");
    }

    #[cfg(windows)]
    #[test]
    fn windows_readonly_destination_replace_failure_preserves_old_index() {
        let dir = TempDir::new("win-ro");
        let storage = Storage::at(dir.path());
        let index_path = dir.path().join(INDEX_FILE);

        let mut old_state = LibraryState::default();
        old_state.songs.push(sample_song("midi:locked.mid", "locked.mid", 55));
        storage.save(&old_state).unwrap();

        let mut perms = std::fs::metadata(&index_path).unwrap().permissions();
        perms.set_readonly(true);
        std::fs::set_permissions(&index_path, perms).unwrap();

        assert!(
            storage.save(&LibraryState::default()).is_err(),
            "MoveFileExW must fail against read-only destination"
        );

        let mut perms = std::fs::metadata(&index_path).unwrap().permissions();
        perms.set_readonly(false);
        std::fs::set_permissions(&index_path, perms).unwrap();

        let reloaded = Storage::at(dir.path()).load().unwrap();
        assert_eq!(reloaded.songs.len(), 1);
        assert_eq!(reloaded.songs[0].id, "midi:locked.mid");

        let temp_files: Vec<_> = std::fs::read_dir(dir.path())
            .unwrap()
            .filter_map(|e| e.ok())
            .filter(|e| e.file_name().to_string_lossy().contains(".tmp"))
            .collect();
        assert!(temp_files.is_empty(), "temp files should be cleaned up, found: {temp_files:?}");
    }

    #[test]
    fn progress_and_songs_survive_atomic_overwrite_and_reload() {
        let dir = TempDir::new("reload");
        let storage = Storage::at(dir.path());

        let midi_bytes = b"MThd\x00\x00\x00\x06\x00\x00\x00\x01\x01\xe0MTrk\x00\x00\x00\x04\x00\xff\x2f\x00";
        let file = storage.store_midi(midi_bytes).unwrap();

        let mut state = LibraryState::default();
        state.songs.push(sample_song(&format!("midi:{file}"), &file, 33));
        state.progress.insert(format!("midi:{file}"), 33);
        state.progress.insert("builtin:小星星".to_string(), 90);
        storage.save(&state).unwrap();

        // Overwrite an existing destination index (tests MoveFileExW replace existing on Windows).
        state.songs[0].progress_pct = 66;
        state.progress.insert(format!("midi:{file}"), 66);
        storage.save(&state).unwrap();

        let reloaded = Storage::at(dir.path()).load().unwrap();
        assert_eq!(reloaded.songs.len(), 1);
        assert_eq!(reloaded.songs[0].progress_pct, 66);
        assert_eq!(reloaded.progress.get(&format!("midi:{file}")), Some(&66));
        assert_eq!(reloaded.progress.get("builtin:小星星"), Some(&90));
        assert_eq!(storage.read_midi(&file).unwrap(), midi_bytes);
    }
}
