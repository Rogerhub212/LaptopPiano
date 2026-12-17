//! Persistent user song library & progress storage for LaptopPiano 2.0.
//!
//! Data folder:
//! - Override: `LAPTOPPIANO_DATA_DIR` environment variable
//! - Windows: `%APPDATA%\LaptopPiano2\`
//! - macOS: `~/Library/Application Support/LaptopPiano2/`
//! - Linux: `$XDG_DATA_HOME/LaptopPiano2/` or `~/.local/share/LaptopPiano2/`

use std::collections::HashMap;
use std::path::PathBuf;

use serde::{Deserialize, Serialize};

const INDEX_FILE: &str = "library.json";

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
}

impl Storage {
    pub fn user() -> Storage {
        Storage { dir: data_dir() }
    }

    pub fn load(&self) -> LibraryState {
        self.dir
            .as_ref()
            .and_then(|d| std::fs::read(d.join(INDEX_FILE)).ok())
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default()
    }

    pub fn save(&self, state: &LibraryState) -> std::io::Result<()> {
        let Some(dir) = &self.dir else {
            return Ok(());
        };
        std::fs::create_dir_all(dir)?;
        let json = serde_json::to_vec_pretty(state).map_err(std::io::Error::other)?;
        let tmp = dir.join(format!("{INDEX_FILE}.tmp"));
        std::fs::write(&tmp, json)?;
        // On Windows, fs::rename may fail if destination exists on some older FS; remove first if needed.
        let dest = dir.join(INDEX_FILE);
        if dest.exists() {
            let _ = std::fs::remove_file(&dest);
        }
        std::fs::rename(tmp, dest)
    }

    /// Copy MIDI bytes into `songs/<hash>.mid` and return the stored filename.
    pub fn store_midi(&self, bytes: &[u8]) -> std::io::Result<String> {
        let name = format!("{:016x}.mid", fnv1a(bytes));
        if let Some(dir) = &self.dir {
            let songs = dir.join("songs");
            std::fs::create_dir_all(&songs)?;
            let path = songs.join(&name);
            if !path.exists() {
                std::fs::write(path, bytes)?;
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

    pub fn delete_midi(&self, file: &str) {
        if let Some(dir) = &self.dir {
            let _ = std::fs::remove_file(dir.join("songs").join(file));
        }
    }
}

fn data_dir() -> Option<PathBuf> {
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

pub fn now_secs() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}
