//! Everything the app remembers between runs, as one JSON file in the user's data folder:
//! the song library (with how far you got in each song) and the custom key layout.
//!
//! - Windows: `%APPDATA%\LaptopPiano\`
//! - macOS: `~/Library/Application Support/LaptopPiano/`
//! - Linux: `$XDG_DATA_HOME/LaptopPiano/` or `~/.local/share/LaptopPiano/`
//!
//! Imported MIDI files are copied into `songs/` there, so moving or deleting the original
//! doesn't break the library.

use std::path::PathBuf;

use serde::{Deserialize, Serialize};

const STATE_FILE: &str = "state.json";

/// Where a library song comes from.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Source {
    /// One of the songs compiled into the app, by title.
    Builtin { title: String },
    /// A MIDI file copied into the library's `songs/` folder.
    Midi { file: String },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Entry {
    pub id: String,
    pub title: String,
    pub source: Source,
    /// "melody" or "chords".
    pub mode: String,
    pub track: Option<usize>,
    /// Step you were on last time.
    pub position: usize,
    /// Number of steps, for showing progress in the list.
    pub total: usize,
    /// Seconds since the Unix epoch.
    pub last_played: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct State {
    #[serde(default)]
    pub entries: Vec<Entry>,
    /// egui key names for the 21 note keys, lowest note first. Empty = default layout.
    #[serde(default)]
    pub keymap: Vec<String>,
    /// The song list on the left is shown.
    #[serde(default = "yes")]
    pub library_open: bool,
}

fn yes() -> bool {
    true
}

impl Default for State {
    fn default() -> State {
        State {
            entries: Vec::new(),
            keymap: Vec::new(),
            library_open: true,
        }
    }
}

pub struct Storage {
    dir: Option<PathBuf>,
}

impl Storage {
    /// The real per-user data folder (created on first save).
    pub fn user() -> Storage {
        Storage { dir: data_dir() }
    }

    #[cfg(test)]
    pub fn at(dir: &std::path::Path) -> Storage {
        Storage {
            dir: Some(dir.to_path_buf()),
        }
    }

    /// Load the saved state; a missing or broken file gives an empty state.
    pub fn load(&self) -> State {
        self.dir
            .as_ref()
            .and_then(|d| std::fs::read(d.join(STATE_FILE)).ok())
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default()
    }

    pub fn save(&self, state: &State) -> std::io::Result<()> {
        let Some(dir) = &self.dir else { return Ok(()) };
        std::fs::create_dir_all(dir)?;
        let json = serde_json::to_vec_pretty(state).map_err(std::io::Error::other)?;
        // Write then rename, so a crash mid-write can't corrupt the library.
        let tmp = dir.join(format!("{STATE_FILE}.tmp"));
        std::fs::write(&tmp, json)?;
        std::fs::rename(tmp, dir.join(STATE_FILE))
    }

    /// Copy a MIDI file into the library. Returns the stored file name (content hash).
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
            .ok_or_else(|| std::io::Error::other("没有数据文件夹"))?;
        std::fs::read(dir.join("songs").join(file))
    }

    pub fn delete_midi(&self, file: &str) {
        if let Some(dir) = &self.dir {
            let _ = std::fs::remove_file(dir.join("songs").join(file));
        }
    }
}

fn data_dir() -> Option<PathBuf> {
    let base = if cfg!(windows) {
        std::env::var_os("APPDATA").map(PathBuf::from)
    } else if cfg!(target_os = "macos") {
        std::env::var_os("HOME").map(|h| PathBuf::from(h).join("Library/Application Support"))
    } else {
        std::env::var_os("XDG_DATA_HOME")
            .map(PathBuf::from)
            .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".local/share")))
    };
    base.map(|b| b.join("LaptopPiano"))
}

/// Stable 64-bit FNV-1a hash, so the same file always gets the same name.
pub fn fnv1a(bytes: &[u8]) -> u64 {
    let mut h: u64 = 0xcbf29ce484222325;
    for b in bytes {
        h ^= u64::from(*b);
        h = h.wrapping_mul(0x100000001b3);
    }
    h
}

pub fn now() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("laptoppiano-test-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        dir
    }

    #[test]
    fn state_round_trips() {
        let dir = temp_dir("state");
        let storage = Storage::at(&dir);
        assert!(storage.load().entries.is_empty());
        let mut state = State::default();
        state.entries.push(Entry {
            id: "builtin:小星星".into(),
            title: "小星星".into(),
            source: Source::Builtin {
                title: "小星星".into()
            },
            mode: "melody".into(),
            track: None,
            position: 12,
            total: 42,
            last_played: 1,
        });
        state.keymap = vec!["Z".into()];
        storage.save(&state).unwrap();
        let back = storage.load();
        assert_eq!(back.entries, state.entries);
        assert_eq!(back.keymap, state.keymap);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn midi_is_stored_by_content() {
        let dir = temp_dir("midi");
        let storage = Storage::at(&dir);
        let a = storage.store_midi(b"abc").unwrap();
        let b = storage.store_midi(b"abc").unwrap();
        assert_eq!(a, b);
        assert_eq!(storage.read_midi(&a).unwrap(), b"abc");
        storage.delete_midi(&a);
        assert!(storage.read_midi(&a).is_err());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn broken_file_gives_empty_state() {
        let dir = temp_dir("broken");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join(STATE_FILE), b"{not json").unwrap();
        assert!(Storage::at(&dir).load().entries.is_empty());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
