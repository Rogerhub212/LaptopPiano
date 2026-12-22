use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use crate::storage;

const RECORDS_FILE: &str = "records.json";

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct SegmentRecord {
    pub lit: bool,
    pub first_lit_at: Option<u64>,
    pub best_score: u32,
    pub recent_scores: Vec<u32>,
    pub attempts: u32,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct RunSummaryEntry {
    pub at: u64,
    pub score: u32,
    pub stars: u32,
    pub slow: bool,
    pub speed_pct: u32,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct SongRecord {
    pub play_count: u32,
    pub best_score: u32,
    pub best_stars: u32,
    pub best_full_speed_stars: u32,
    pub best_combo: u32,
    pub first_played_at: u64,
    pub last_played_at: u64,
    pub segment_fingerprint: String,
    pub segments: Vec<SegmentRecord>,
    pub recent_runs: Vec<RunSummaryEntry>,
    pub title_snapshot: String,
    pub source_type: String,
    pub first_star_at: Option<u64>,
    pub first_three_stars_at: Option<u64>,
    pub all_lit_at: Option<u64>,
    pub first_combo_100_at: Option<u64>,
    pub first_zero_miss_at: Option<u64>,
    /// Score of the first full run; set once (PLAN-next §2.1).
    pub first_score: Option<u32>,
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct RecordsFile {
    pub schema_version: u32,
    pub songs: HashMap<String, SongRecord>,
    pub global: Map<String, Value>,
    pub achievements: Map<String, Value>,
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

impl Default for RecordsFile {
    fn default() -> Self {
        Self {
            schema_version: 1,
            songs: HashMap::new(),
            global: Map::new(),
            achievements: Map::new(),
            extra: Map::new(),
        }
    }
}

/// Global counters + achievement unlocks stored alongside song records (PLAN-next §2.5–§2.6).
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct RecordsMeta {
    pub global: Map<String, Value>,
    pub achievements: Map<String, Value>,
}

pub struct RecordsStore {
    path: Option<PathBuf>,
    records: Mutex<RecordsFile>,
    notice: Mutex<Option<String>>,
    write_blocked: AtomicBool,
    #[cfg(test)]
    fail_replace: AtomicBool,
}

impl RecordsStore {
    pub fn user() -> Self {
        Self::with_dir(storage::data_dir())
    }

    pub fn at(dir: impl AsRef<Path>) -> Self {
        Self::with_dir(Some(dir.as_ref().to_path_buf()))
    }

    #[cfg(test)]
    fn set_fail_replace(&self, fail: bool) {
        self.fail_replace.store(fail, Ordering::SeqCst);
    }

    fn with_dir(dir: Option<PathBuf>) -> Self {
        let path = dir.map(|dir| dir.join(RECORDS_FILE));
        let (records, write_blocked, notice) = match path.as_deref() {
            None => (RecordsFile::default(), false, None),
            Some(path) => match std::fs::read(path) {
                Ok(bytes) => match serde_json::from_slice(&bytes) {
                    Ok(records) => (records, false, None),
                    Err(err) => {
                        eprintln!("[laptoppiano] 解析成绩记录失败：{err}");
                        let backup = path.with_file_name(format!(
                            "records.corrupt.{}.json",
                            storage::now_secs()
                        ));
                        match storage::write_atomic(&backup, &bytes, false) {
                            Ok(()) => (RecordsFile::default(), false, Some("backed_up".to_string())),
                            Err(backup_err) => {
                                eprintln!(
                                    "[laptoppiano] 备份损坏成绩记录失败 {}：{backup_err}",
                                    backup.display()
                                );
                                (RecordsFile::default(), true, Some("unreadable".to_string()))
                            }
                        }
                    }
                },
                Err(err) if err.kind() == std::io::ErrorKind::NotFound => {
                    (RecordsFile::default(), false, None)
                }
                Err(err) => {
                    eprintln!("[laptoppiano] 读取成绩记录失败：{err}");
                    (RecordsFile::default(), true, Some("unreadable".to_string()))
                }
            },
        };

        Self {
            path,
            records: Mutex::new(records),
            notice: Mutex::new(notice),
            write_blocked: AtomicBool::new(write_blocked),
            #[cfg(test)]
            fail_replace: AtomicBool::new(false),
        }
    }

    pub fn all(&self) -> HashMap<String, SongRecord> {
        self.records
            .lock()
            .unwrap_or_else(|err| err.into_inner())
            .songs
            .clone()
    }

    pub fn take_notice(&self) -> Option<String> {
        self.notice
            .lock()
            .unwrap_or_else(|err| err.into_inner())
            .take()
    }

    pub fn save(&self, id: String, incoming: SongRecord) -> Result<SongRecord, String> {
        if self.write_blocked.load(Ordering::SeqCst) {
            return Err("成绩记录此前读取失败，已禁止覆盖原文件".to_string());
        }

        let mut records = self.records.lock().unwrap_or_else(|err| err.into_inner());
        let merged = guard_merge(records.songs.get(&id), incoming);
        let mut next_records = records.clone();
        if next_records.schema_version == 0 {
            next_records.schema_version = 1;
        }
        next_records.songs.insert(id, merged.clone());

        if let Some(path) = &self.path {
            if let Some(parent) = path.parent() {
                std::fs::create_dir_all(parent)
                    .map_err(|err| format!("创建成绩记录目录失败：{err}"))?;
            }
            let bytes = serde_json::to_vec_pretty(&next_records)
                .map_err(|err| format!("序列化成绩记录失败：{err}"))?;
            #[cfg(test)]
            let simulate_fail = self.fail_replace.load(Ordering::SeqCst);
            #[cfg(not(test))]
            let simulate_fail = false;
            storage::write_atomic(path, &bytes, simulate_fail)
                .map_err(|err| format!("保存成绩记录失败：{err}"))?;
        }

        *records = next_records;
        Ok(merged)
    }

    pub fn meta(&self) -> RecordsMeta {
        let records = self.records.lock().unwrap_or_else(|err| err.into_inner());
        meta_of(&records)
    }

    /// Guard-merge `incoming` into the stored meta and persist atomically.
    /// Holds the records lock for the whole operation; never calls `meta()` (would deadlock).
    pub fn save_meta(&self, incoming: RecordsMeta) -> Result<RecordsMeta, String> {
        if self.write_blocked.load(Ordering::SeqCst) {
            return Err("成绩记录此前读取失败，已禁止覆盖原文件".to_string());
        }

        let mut records = self.records.lock().unwrap_or_else(|err| err.into_inner());
        let mut next_records = records.clone();
        if next_records.schema_version == 0 {
            next_records.schema_version = 1;
        }
        next_records.global = merge_global(&records.global, &incoming.global);
        next_records.achievements = merge_achievements(&records.achievements, &incoming.achievements);
        self.persist(&next_records)?;

        let merged = meta_of(&next_records);
        *records = next_records;
        Ok(merged)
    }

    fn persist(&self, next_records: &RecordsFile) -> Result<(), String> {
        let Some(path) = &self.path else {
            return Ok(());
        };
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).map_err(|err| format!("创建成绩记录目录失败：{err}"))?;
        }
        let bytes = serde_json::to_vec_pretty(next_records).map_err(|err| format!("序列化成绩记录失败：{err}"))?;
        #[cfg(test)]
        let simulate_fail = self.fail_replace.load(Ordering::SeqCst);
        #[cfg(not(test))]
        let simulate_fail = false;
        storage::write_atomic(path, &bytes, simulate_fail).map_err(|err| format!("保存成绩记录失败：{err}"))
    }
}

fn meta_of(records: &RecordsFile) -> RecordsMeta {
    RecordsMeta {
        global: records.global.clone(),
        achievements: records.achievements.clone(),
    }
}

/// `global`: every numeric key only goes up. Non-numeric incoming values are ignored;
/// an existing non-numeric value is kept as-is (unknown future data, never clobbered).
pub fn merge_global(existing: &Map<String, Value>, incoming: &Map<String, Value>) -> Map<String, Value> {
    let mut merged = existing.clone();
    for (key, value) in incoming {
        let Some(new_num) = value.as_f64() else {
            continue;
        };
        match merged.get(key) {
            None => {
                merged.insert(key.clone(), value.clone());
            }
            Some(old) => {
                if let Some(old_num) = old.as_f64() {
                    if new_num > old_num {
                        merged.insert(key.clone(), value.clone());
                    }
                }
            }
        }
    }
    merged
}

/// `achievements`: union by key. On a shared key the existing entry wins on every field,
/// except `unlocked_at` which becomes the earlier of the two numeric values.
pub fn merge_achievements(existing: &Map<String, Value>, incoming: &Map<String, Value>) -> Map<String, Value> {
    let mut merged = existing.clone();
    for (key, value) in incoming {
        match merged.get_mut(key) {
            None => {
                if value.is_object() {
                    merged.insert(key.clone(), value.clone());
                }
            }
            Some(Value::Object(old)) => {
                let new_at = value.get("unlocked_at").and_then(Value::as_f64);
                let old_at = old.get("unlocked_at").and_then(Value::as_f64);
                let take_new = match (old_at, new_at) {
                    (_, None) => false,
                    (None, Some(_)) => true,
                    (Some(old_at), Some(new_at)) => new_at < old_at,
                };
                if take_new {
                    if let Some(at) = value.get("unlocked_at") {
                        old.insert("unlocked_at".to_string(), at.clone());
                    }
                }
            }
            Some(_) => {}
        }
    }
    merged
}

pub fn guard_merge(existing: Option<&SongRecord>, mut incoming: SongRecord) -> SongRecord {
    let Some(existing) = existing else {
        return incoming;
    };

    incoming.play_count = incoming.play_count.max(existing.play_count);
    incoming.best_score = incoming.best_score.max(existing.best_score);
    incoming.best_stars = incoming.best_stars.max(existing.best_stars);
    incoming.best_full_speed_stars = incoming.best_full_speed_stars.max(existing.best_full_speed_stars);
    incoming.best_combo = incoming.best_combo.max(existing.best_combo);
    incoming.first_played_at = earliest_nonzero(existing.first_played_at, incoming.first_played_at);
    incoming.last_played_at = incoming.last_played_at.max(existing.last_played_at);
    incoming.first_star_at = earliest_optional(existing.first_star_at, incoming.first_star_at);
    incoming.first_three_stars_at =
        earliest_optional(existing.first_three_stars_at, incoming.first_three_stars_at);
    incoming.all_lit_at = earliest_optional(existing.all_lit_at, incoming.all_lit_at);
    incoming.first_combo_100_at =
        earliest_optional(existing.first_combo_100_at, incoming.first_combo_100_at);
    incoming.first_zero_miss_at =
        earliest_optional(existing.first_zero_miss_at, incoming.first_zero_miss_at);
    if existing.first_score.is_some() {
        incoming.first_score = existing.first_score;
    }
    incoming.extra = merge_extra(&existing.extra, &incoming.extra);

    if incoming.segment_fingerprint == existing.segment_fingerprint {
        incoming.segments = merge_segments(&existing.segments, &incoming.segments);
    }

    incoming
}

fn merge_segments(existing: &[SegmentRecord], incoming: &[SegmentRecord]) -> Vec<SegmentRecord> {
    let length = existing.len().max(incoming.len());
    (0..length)
        .map(|index| match (existing.get(index), incoming.get(index)) {
            (Some(existing), Some(incoming)) => SegmentRecord {
                lit: existing.lit || incoming.lit,
                first_lit_at: earliest_optional(existing.first_lit_at, incoming.first_lit_at),
                best_score: existing.best_score.max(incoming.best_score),
                recent_scores: incoming.recent_scores.clone(),
                attempts: existing.attempts.max(incoming.attempts),
            },
            (Some(existing), None) => existing.clone(),
            (None, Some(incoming)) => incoming.clone(),
            (None, None) => unreachable!(),
        })
        .collect()
}

fn earliest_nonzero(existing: u64, incoming: u64) -> u64 {
    match (existing, incoming) {
        (0, value) => value,
        (value, 0) => value,
        (existing, incoming) => existing.min(incoming),
    }
}

fn earliest_optional(existing: Option<u64>, incoming: Option<u64>) -> Option<u64> {
    match (existing, incoming) {
        (None, value) => value,
        (value, None) => value,
        (Some(existing), Some(incoming)) => Some(existing.min(incoming)),
    }
}

fn merge_extra(existing: &Map<String, Value>, incoming: &Map<String, Value>) -> Map<String, Value> {
    let mut merged = existing.clone();
    merged.extend(incoming.clone());
    merged
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU64, Ordering};

    static TEST_DIR_SEQ: AtomicU64 = AtomicU64::new(0);

    struct TempDir(PathBuf);

    impl TempDir {
        fn new(label: &str) -> Self {
            let sequence = TEST_DIR_SEQ.fetch_add(1, Ordering::Relaxed);
            let path = std::env::temp_dir().join(format!(
                "laptoppiano-records-test-{label}-{}-{sequence}",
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
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    fn sample_song() -> SongRecord {
        SongRecord {
            play_count: 2,
            best_score: 70,
            best_stars: 2,
            best_full_speed_stars: 1,
            best_combo: 12,
            first_played_at: 100,
            last_played_at: 120,
            segment_fingerprint: "v1:1".to_string(),
            segments: vec![SegmentRecord {
                lit: false,
                first_lit_at: None,
                best_score: 70,
                recent_scores: vec![60],
                attempts: 1,
            }],
            recent_runs: vec![RunSummaryEntry {
                at: 120,
                score: 70,
                stars: 2,
                slow: false,
                speed_pct: 100,
            }],
            title_snapshot: "Sample Song".to_string(),
            source_type: "builtin".to_string(),
            first_star_at: Some(110),
            first_three_stars_at: None,
            all_lit_at: None,
            first_combo_100_at: None,
            first_zero_miss_at: None,
            first_score: None,
            extra: Map::new(),
        }
    }

    #[test]
    fn missing_file_is_empty_and_can_be_saved() {
        let dir = TempDir::new("missing");
        let store = RecordsStore::at(dir.path());

        assert!(store.all().is_empty());
        assert_eq!(store.take_notice(), None);
        let saved = store.save("song-a".to_string(), sample_song()).unwrap();
        assert_eq!(saved.best_score, 70);
        assert_eq!(store.all().len(), 1);
        assert!(dir.path().join(RECORDS_FILE).is_file());

        let reloaded = RecordsStore::at(dir.path());
        assert_eq!(reloaded.take_notice(), None);
        assert_eq!(reloaded.all().get("song-a").unwrap().best_score, 70);
    }

    #[test]
    fn round_trip_preserves_unknown_fields() {
        let dir = TempDir::new("unknown-fields");
        let path = dir.path().join(RECORDS_FILE);
        let mut song = serde_json::to_value(sample_song()).unwrap();
        song["future_song_field"] = serde_json::json!({"keep": true});
        let source = serde_json::json!({
            "schema_version": 1,
            "songs": {"song-a": song},
            "global": {"future_global": 7},
            "achievements": {"future_achievement": {"tier": "gold"}},
            "future_file_field": "preserve me"
        });
        std::fs::write(&path, serde_json::to_vec(&source).unwrap()).unwrap();

        let store = RecordsStore::at(dir.path());
        let mut record = store.all().remove("song-a").unwrap();
        record.best_score = 80;
        store.save("song-a".to_string(), record).unwrap();

        let result: Value = serde_json::from_slice(&std::fs::read(path).unwrap()).unwrap();
        assert_eq!(result["songs"]["song-a"]["future_song_field"]["keep"], true);
        assert_eq!(result["global"]["future_global"], 7);
        assert_eq!(result["achievements"]["future_achievement"]["tier"], "gold");
        assert_eq!(result["future_file_field"], "preserve me");
    }

    #[test]
    fn corrupt_file_is_backed_up_and_can_be_overwritten() {
        let dir = TempDir::new("corrupt");
        let path = dir.path().join(RECORDS_FILE);
        let corrupt_bytes = b"{broken records json";
        std::fs::write(&path, corrupt_bytes).unwrap();

        let store = RecordsStore::at(dir.path());
        assert!(store.all().is_empty());
        assert_eq!(store.take_notice().as_deref(), Some("backed_up"));
        assert_eq!(store.take_notice(), None);
        store.save("song-a".to_string(), sample_song()).unwrap();
        assert_ne!(std::fs::read(&path).unwrap(), corrupt_bytes);
        let backups: Vec<_> = std::fs::read_dir(dir.path())
            .unwrap()
            .filter_map(|entry| entry.ok())
            .filter(|entry| entry.file_name().to_string_lossy().starts_with("records.corrupt."))
            .collect();
        assert_eq!(backups.len(), 1);
        assert_eq!(std::fs::read(backups[0].path()).unwrap(), corrupt_bytes);
    }

    #[test]
    fn io_read_error_blocks_overwrite_and_keeps_original_bytes() {
        let dir = TempDir::new("io-read-err");
        let path = dir.path().join(RECORDS_FILE);

        let initial_store = RecordsStore::at(dir.path());
        initial_store.save("song-a".to_string(), sample_song()).unwrap();
        let original_bytes = std::fs::read(&path).unwrap();

        #[cfg(windows)]
        let lock = {
            use std::os::windows::fs::OpenOptionsExt;
            std::fs::OpenOptions::new()
                .read(true)
                .share_mode(0)
                .open(&path)
                .expect("lock records.json exclusively")
        };

        #[cfg(not(windows))]
        {
            std::fs::remove_file(&path).unwrap();
            std::fs::create_dir(&path).unwrap();
        }

        let store = RecordsStore::at(dir.path());
        assert!(store.all().is_empty());
        assert_eq!(store.take_notice().as_deref(), Some("unreadable"));
        assert_eq!(store.take_notice(), None);
        let error = store.save("song-a".to_string(), sample_song()).unwrap_err();
        assert!(error.contains("禁止覆盖"));
        assert!(store.all().is_empty());

        #[cfg(windows)]
        {
            drop(lock);
            assert_eq!(std::fs::read(&path).unwrap(), original_bytes);
            let recovered = RecordsStore::at(dir.path());
            assert_eq!(recovered.all().get("song-a").unwrap().best_score, 70);
        }
    }

    #[test]
    fn guard_merge_only_raises_monotonic_fields_and_merges_segments() {
        let existing = sample_song();
        let incoming = SongRecord {
            play_count: 1,
            best_score: 65,
            best_stars: 1,
            best_full_speed_stars: 0,
            best_combo: 8,
            first_played_at: 0,
            last_played_at: 200,
            segment_fingerprint: existing.segment_fingerprint.clone(),
            segments: vec![SegmentRecord {
                lit: true,
                first_lit_at: Some(90),
                best_score: 80,
                recent_scores: vec![80, 75],
                attempts: 3,
            }],
            recent_runs: vec![RunSummaryEntry {
                at: 200,
                score: 65,
                stars: 1,
                slow: true,
                speed_pct: 80,
            }],
            title_snapshot: "Renamed Song".to_string(),
            source_type: "midi".to_string(),
            first_star_at: Some(150),
            first_three_stars_at: None,
            all_lit_at: Some(200),
            first_combo_100_at: None,
            first_zero_miss_at: None,
            first_score: None,
            extra: {
                let mut extra = Map::new();
                extra.insert("incoming_field".to_string(), serde_json::json!(true));
                extra
            },
        };

        let merged = guard_merge(Some(&existing), incoming);
        assert_eq!(merged.play_count, 2);
        assert_eq!(merged.best_score, 70);
        assert_eq!(merged.best_stars, 2);
        assert_eq!(merged.best_full_speed_stars, 1);
        assert_eq!(merged.best_combo, 12);
        assert_eq!(merged.first_played_at, 100);
        assert_eq!(merged.last_played_at, 200);
        assert_eq!(merged.title_snapshot, "Renamed Song");
        assert_eq!(merged.source_type, "midi");
        assert_eq!(merged.first_star_at, Some(110));
        assert_eq!(merged.all_lit_at, Some(200));
        assert!(merged.segments[0].lit);
        assert_eq!(merged.segments[0].first_lit_at, Some(90));
        assert_eq!(merged.segments[0].best_score, 80);
        assert_eq!(merged.segments[0].recent_scores, vec![80, 75]);
        assert_eq!(merged.segments[0].attempts, 3);
        assert_eq!(merged.recent_runs[0].score, 65);
        assert_eq!(merged.extra["incoming_field"], true);

        let mut existing_with_lit = existing;
        existing_with_lit.all_lit_at = Some(130);
        existing_with_lit.segments[0].lit = true;
        existing_with_lit.segments[0].first_lit_at = Some(120);

        let same_fp_unlit = SongRecord {
            segments: vec![SegmentRecord {
                lit: false,
                first_lit_at: Some(180),
                best_score: 50,
                recent_scores: vec![50],
                attempts: 1,
            }],
            ..sample_song()
        };
        let lit_merged = guard_merge(Some(&existing_with_lit), same_fp_unlit);
        assert!(lit_merged.segments[0].lit);
        assert_eq!(lit_merged.segments[0].first_lit_at, Some(120));
        assert_eq!(lit_merged.segments[0].best_score, 70);

        let changed = SongRecord {
            segment_fingerprint: "v1:2".to_string(),
            segments: vec![SegmentRecord {
                best_score: 10,
                ..Default::default()
            }],
            all_lit_at: None,
            ..sample_song()
        };
        let changed_merged = guard_merge(Some(&existing_with_lit), changed);
        assert_eq!(changed_merged.segment_fingerprint, "v1:2");
        assert_eq!(changed_merged.segments[0].best_score, 10);
        assert_eq!(changed_merged.all_lit_at, Some(130));
    }

    #[test]
    fn first_played_at_zero_is_treated_as_missing() {
        let existing = SongRecord {
            first_played_at: 0,
            ..sample_song()
        };
        let incoming = SongRecord {
            first_played_at: 200,
            ..sample_song()
        };
        assert_eq!(guard_merge(Some(&existing), incoming).first_played_at, 200);

        let existing = SongRecord {
            first_played_at: 200,
            ..sample_song()
        };
        let incoming = SongRecord {
            first_played_at: 0,
            ..sample_song()
        };
        assert_eq!(guard_merge(Some(&existing), incoming).first_played_at, 200);
    }

    #[test]
    fn achievement_timestamps_keep_the_earliest_nonempty_value() {
        let existing = SongRecord {
            first_star_at: Some(20),
            first_three_stars_at: None,
            all_lit_at: Some(40),
            first_combo_100_at: Some(60),
            first_zero_miss_at: Some(80),
            first_score: None,
            ..sample_song()
        };
        let incoming = SongRecord {
            first_star_at: Some(30),
            first_three_stars_at: Some(50),
            all_lit_at: Some(10),
            first_combo_100_at: None,
            first_zero_miss_at: Some(70),
            first_score: None,
            title_snapshot: "Updated title".to_string(),
            source_type: "midi".to_string(),
            ..sample_song()
        };

        let merged = guard_merge(Some(&existing), incoming);
        assert_eq!(merged.first_star_at, Some(20));
        assert_eq!(merged.first_three_stars_at, Some(50));
        assert_eq!(merged.all_lit_at, Some(10));
        assert_eq!(merged.first_combo_100_at, Some(60));
        assert_eq!(merged.first_zero_miss_at, Some(70));
        assert_eq!(merged.title_snapshot, "Updated title");
        assert_eq!(merged.source_type, "midi");
    }

    #[test]
    fn failed_write_does_not_update_memory() {
        let dir = TempDir::new("write-fail");
        let data_dir = dir.path().join("data");
        let store = RecordsStore::at(&data_dir);
        let before = store.save("song-a".to_string(), sample_song()).unwrap();

        store.set_fail_replace(true);
        let mut incoming = sample_song();
        incoming.best_score = 95;
        assert!(store.save("song-a".to_string(), incoming).is_err());
        assert_eq!(store.all().get("song-a").unwrap().best_score, before.best_score);
        assert_eq!(
            RecordsStore::at(&data_dir).all().get("song-a").unwrap().best_score,
            before.best_score
        );
        store.set_fail_replace(false);

        std::fs::remove_dir_all(&data_dir).unwrap();
        std::fs::write(&data_dir, b"not a directory").unwrap();
        let mut incoming = sample_song();
        incoming.best_score = 99;
        assert!(store.save("song-a".to_string(), incoming).is_err());
        assert_eq!(store.all().get("song-a").unwrap().best_score, before.best_score);
    }

    /// A file the player (or a sync tool) really marked read-only, not a simulated failure.
    #[cfg(windows)]
    #[test]
    fn read_only_file_is_kept_and_the_card_is_saved_later() {
        let dir = TempDir::new("read-only");
        let path = dir.path().join(RECORDS_FILE);
        let store = RecordsStore::at(dir.path());
        store.save("song-a".to_string(), sample_song()).unwrap();
        let original = std::fs::read(&path).unwrap();
        let set_read_only = |on: bool| {
            let mut permissions = std::fs::metadata(&path).unwrap().permissions();
            permissions.set_readonly(on);
            std::fs::set_permissions(&path, permissions).unwrap();
        };
        let card = || {
            meta_from(serde_json::json!({"achievements": {"card_37": {"unlocked_at": 1}}}))
        };

        set_read_only(true);
        let refused = store.save_meta(card());
        let during = std::fs::read(&path).unwrap();
        set_read_only(false);
        assert!(refused.is_err());
        assert_eq!(during, original);
        assert!(store.meta().achievements.is_empty());

        store.save_meta(card()).unwrap();
        let reopened = RecordsStore::at(dir.path());
        assert!(reopened.meta().achievements.contains_key("card_37"));
        assert!(reopened.all().contains_key("song-a"));
    }

    fn meta_from(value: Value) -> RecordsMeta {
        serde_json::from_value(value).unwrap()
    }

    #[test]
    fn meta_global_takes_max_and_ignores_non_numeric() {
        let existing = meta_from(serde_json::json!({
            "global": {"play_ms": 5000, "works_saved": 3, "future_text": "keep"},
            "achievements": {}
        }));
        let incoming = meta_from(serde_json::json!({
            "global": {
                "play_ms": 4000,
                "works_saved": 4,
                "segment_runs": 1,
                "best_combo_any": "oops",
                "future_text": 9
            },
            "achievements": {}
        }));
        let merged = merge_global(&existing.global, &incoming.global);
        assert_eq!(merged["play_ms"], 5000);
        assert_eq!(merged["works_saved"], 4);
        assert_eq!(merged["segment_runs"], 1);
        assert!(!merged.contains_key("best_combo_any"));
        assert_eq!(merged["future_text"], "keep");
    }

    #[test]
    fn meta_achievements_union_and_earliest_unlock_keeps_existing_fields() {
        let existing = meta_from(serde_json::json!({
            "global": {},
            "achievements": {
                "card_01": {"unlocked_at": 200, "song_id": "builtin:A", "tier": "bronze"},
                "card_02": {"unlocked_at": 100, "tier": "silver"}
            }
        }));
        let incoming = meta_from(serde_json::json!({
            "global": {},
            "achievements": {
                "card_01": {"unlocked_at": 150, "song_id": "builtin:B", "tier": "gold", "backfilled": true},
                "card_02": {"unlocked_at": 300, "tier": "prism"},
                "card_03": {"unlocked_at": 400},
                "card_04": "not an object"
            }
        }));
        let merged = merge_achievements(&existing.achievements, &incoming.achievements);
        assert_eq!(merged.len(), 3);
        assert_eq!(merged["card_01"]["unlocked_at"], 150);
        assert_eq!(merged["card_01"]["song_id"], "builtin:A");
        assert_eq!(merged["card_01"]["tier"], "bronze");
        assert!(merged["card_01"].get("backfilled").is_none());
        assert_eq!(merged["card_02"]["unlocked_at"], 100);
        assert_eq!(merged["card_02"]["tier"], "silver");
        assert_eq!(merged["card_03"]["unlocked_at"], 400);
        assert!(!merged.contains_key("card_04"));
    }

    #[test]
    fn save_meta_persists_merged_meta_and_keeps_songs() {
        let dir = TempDir::new("meta-save");
        let store = RecordsStore::at(dir.path());
        store.save("song-a".to_string(), sample_song()).unwrap();
        store
            .save_meta(meta_from(serde_json::json!({
                "global": {"play_ms": 1000},
                "achievements": {"card_01": {"unlocked_at": 50}}
            })))
            .unwrap();

        let returned = store
            .save_meta(meta_from(serde_json::json!({
                "global": {"play_ms": 10, "works_saved": 2},
                "achievements": {"card_01": {"unlocked_at": 90}, "card_05": {"unlocked_at": 60}}
            })))
            .unwrap();
        assert_eq!(returned.global["play_ms"], 1000);
        assert_eq!(returned.global["works_saved"], 2);
        assert_eq!(returned.achievements["card_01"]["unlocked_at"], 50);
        assert_eq!(returned.achievements["card_05"]["unlocked_at"], 60);
        assert_eq!(store.meta(), returned);

        let reloaded = RecordsStore::at(dir.path());
        assert_eq!(reloaded.meta(), returned);
        assert_eq!(reloaded.all().get("song-a").unwrap().best_score, 70);
    }

    #[test]
    fn achievement_cert_survives_reload_and_same_key_merge() {
        let dir = TempDir::new("achievement-cert");
        let store = RecordsStore::at(dir.path());
        store
            .save_meta(meta_from(serde_json::json!({
                "global": {},
                "achievements": {
                    "card_37": {
                        "unlocked_at": 50,
                        "song_id": "song-a",
                        "cert": {"song_title": "First", "score": 91, "stars": 3}
                    }
                }
            })))
            .unwrap();

        let reloaded = RecordsStore::at(dir.path());
        assert_eq!(
            reloaded.meta().achievements["card_37"]["cert"]["song_title"],
            "First"
        );
        reloaded
            .save_meta(meta_from(serde_json::json!({
                "global": {},
                "achievements": {
                    "card_37": {
                        "unlocked_at": 80,
                        "cert": {"song_title": "Replacement", "score": 10}
                    },
                    "unknown_future_card": {"unlocked_at": 90, "future": true}
                }
            })))
            .unwrap();

        let final_meta = RecordsStore::at(dir.path()).meta();
        assert_eq!(final_meta.achievements["card_37"]["unlocked_at"], 50);
        assert_eq!(final_meta.achievements["card_37"]["cert"]["score"], 91);
        assert_eq!(final_meta.achievements["unknown_future_card"]["future"], true);
    }

    #[test]
    fn save_meta_failed_write_keeps_memory() {
        let dir = TempDir::new("meta-write-fail");
        let store = RecordsStore::at(dir.path());
        store
            .save_meta(meta_from(
                serde_json::json!({"global": {"play_ms": 5}, "achievements": {}}),
            ))
            .unwrap();
        store.set_fail_replace(true);
        assert!(store
            .save_meta(meta_from(
                serde_json::json!({"global": {"play_ms": 50}, "achievements": {}})
            ))
            .is_err());
        assert_eq!(store.meta().global["play_ms"], 5);
    }

    #[test]
    fn save_meta_blocked_after_read_error_with_save_song_record_message() {
        let dir = TempDir::new("meta-io-read-err");
        let path = dir.path().join(RECORDS_FILE);
        RecordsStore::at(dir.path())
            .save("song-a".to_string(), sample_song())
            .unwrap();
        let original_bytes = std::fs::read(&path).unwrap();

        #[cfg(windows)]
        let lock = {
            use std::os::windows::fs::OpenOptionsExt;
            std::fs::OpenOptions::new()
                .read(true)
                .share_mode(0)
                .open(&path)
                .expect("lock records.json exclusively")
        };
        #[cfg(not(windows))]
        {
            std::fs::remove_file(&path).unwrap();
            std::fs::create_dir(&path).unwrap();
        }

        let store = RecordsStore::at(dir.path());
        let song_err = store.save("song-a".to_string(), sample_song()).unwrap_err();
        let meta_err = store
            .save_meta(meta_from(
                serde_json::json!({"global": {"play_ms": 1}, "achievements": {}}),
            ))
            .unwrap_err();
        assert_eq!(meta_err, song_err);
        assert!(meta_err.contains("禁止覆盖"));
        assert!(store.meta().global.is_empty());

        #[cfg(windows)]
        {
            drop(lock);
            assert_eq!(std::fs::read(&path).unwrap(), original_bytes);
        }
        #[cfg(not(windows))]
        let _ = original_bytes;
    }
}
