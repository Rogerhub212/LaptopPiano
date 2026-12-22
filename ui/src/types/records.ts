/**
 * v0.4.0 achievement data contract (stars / best score / segments).
 * Frozen by PLAN.md §2. Rust mirror: src-tauri/src/records.rs (snake_case JSON on disk and over IPC).
 * Change only through PLAN.md; every task imports these types instead of redefining them.
 */

// ---------- Per-run input (collected by App.tsx, task C) ----------

/** Outcome of one judgeable note in one run. Times are score time (timeline `time_ms`, no preroll). */
export interface NoteResult {
  time_ms: number;
  /** Pressed correctly (by the player, not auto-filled). */
  hit: boolean;
  /** follow mode: |press time − note time| in ms. Absent when not hit or in wait mode. */
  offset_ms?: number;
  /**
   * wait mode: ms between the note becoming the waited note and the correct press,
   * counted only while playback is running (pauses excluded). Absent in follow mode.
   */
  wait_ms?: number;
  /** Hold note released before 65% of its length. */
  hold_short?: boolean;
  /** forgiving-wait filled this note in after a wrong key. Counts as not hit for `lit`. */
  assisted?: boolean;
  /** A wrong key was pressed while this note was due. Silent; kept for future 零失误 cards. Never shown. */
  wrong_before?: boolean;
}

export type RunScope = 'full' | 'segment' | 'from_position';

export interface RunReport {
  song_id: string;
  /** Saved into the record so cards can still name a deleted song. */
  title: string;
  source_type: 'builtin' | 'midi' | 'transcribed' | 'work';
  mode: 'wait' | 'follow';
  scope: RunScope;
  /** Covered score-time range in ms. `full` = 0..song end with no seek in between. */
  range_start_ms: number;
  range_end_ms: number;
  /** Lowest playback speed in effect while a note was judged (speed changes before the first note do not count). */
  min_speed: number;
  /** Longest combo reached in this run. */
  max_combo: number;
  /** Beat length in ms (60000 / bpm), used by wait-mode scoring. */
  beat_ms: number;
  notes: NoteResult[];
}

// ---------- Segments (task A: segments.ts) ----------

export interface Segment {
  index: number;
  /** First / last node anchor time inside the segment; coverage is judged on these (±50ms). */
  first_note_ms: number;
  last_note_ms: number;
  start_ms: number;
  /** Exclusive. Last segment ends at song end. */
  end_ms: number;
}

export interface SegmentPlan {
  /** `v1:<count>:<nodeCount>` — no exact times, so tiny timing drift does not reset segments. */
  fingerprint: string;
  segments: Segment[];
}

// ---------- Persisted record (task B stores, task A computes) ----------

export interface SegmentRecord {
  lit: boolean;
  /** Unix seconds of first time lit; null until then. */
  first_lit_at: number | null;
  /** 0..100, never decreases. */
  best_score: number;
  /** Last ≤5 segment scores, oldest first. */
  recent_scores: number[];
  attempts: number;
}

export interface RunSummaryEntry {
  /** Unix seconds. */
  at: number;
  score: number;
  stars: number;
  slow: boolean;
  /** min_speed × 100, rounded. */
  speed_pct: number;
}

export interface SongRecord {
  /** Full runs finished. */
  play_count: number;
  /** 0..100, never decreases. Full runs only. */
  best_score: number;
  /** 0..3, never decreases. Any mode / speed. */
  best_stars: number;
  /** 0..3, never decreases. Only follow mode with min_speed >= 1.0. 「慢速通过」 = best_stars > best_full_speed_stars. */
  best_full_speed_stars: number;
  /** Never decreases. Any scope. */
  best_combo: number;
  first_played_at: number;
  last_played_at: number;
  segment_fingerprint: string;
  segments: SegmentRecord[];
  /** Last ≤20 full runs, oldest first (for the later growth curve / cards). */
  recent_runs: RunSummaryEntry[];
  /** Latest known title / source, so achievement cards can still name a deleted song. */
  title_snapshot: string;
  source_type: 'builtin' | 'midi' | 'transcribed' | 'work';
  /** First-time timestamps (unix seconds, null until reached; backend keeps the earliest). For later cards. */
  first_star_at: number | null;
  first_three_stars_at: number | null;
  all_lit_at: number | null;
  first_combo_100_at: number | null;
  /** Full run where every note was hit and none assisted (wrong presses ignored). Never shown now. */
  first_zero_miss_at: number | null;
  /** Score of the first full run (set once; backend keeps an existing non-null value). Optional for old records. PLAN-next §2.1. */
  first_score?: number | null;
}

/**
 * Whole `records.json` (B). `global` and `achievements` are reserved for 成就卡 / 随心弹作品;
 * this stage only preserves them. Unknown fields must survive a load/save round trip.
 */
export interface RecordsFile {
  schema_version: 1;
  songs: Record<string, SongRecord>;
  global: Record<string, number>;
  achievements: Record<string, AchievementEntry>;
}

// ---------- v0.4.0 next: cards + global counters (PLAN-next §2.5–2.6) ----------

/** Values of the run that unlocked a card, as they were then. Never filled in later. */
export interface AchievementCert {
  song_title?: string;
  score?: number;
  stars?: number;
}

/** Keyed by CardDef.id. Never removed once written. */
export interface AchievementEntry {
  /** Unix seconds. */
  unlocked_at: number;
  song_id?: string;
  tier?: string;
  /** Granted by the startup backfill instead of a run (toast, no pop-up). */
  backfilled?: boolean;
  /** Only on cards granted by a finished run since v0.5.0. */
  cert?: AchievementCert;
}

/**
 * `global` keys (all only-up): play_ms, works_saved, transcribed_added, segment_runs, best_combo_any.
 * Backend merge: numbers take max; achievements union, earliest unlocked_at wins.
 */
export interface RecordsMeta {
  global: Record<string, number>;
  achievements: Record<string, AchievementEntry>;
}

// ---------- Result view (task A: records.ts applyRun → task C renders) ----------

export type TimelineTone = 'stable' | 'improved' | 'unsteady' | 'empty';

export type Milestone =
  | { kind: 'first_three_stars' }
  | { kind: 'all_segments_lit' }
  | { kind: 'first_star' }
  | { kind: 'segment_first_lit'; segment: number }
  | { kind: 'best_score_up'; from: number; to: number }
  | { kind: 'combo_100' }
  | { kind: 'first_play' };

export type Suggestion =
  | { kind: 'slow_down'; segment: number; speed_pct: number }
  | { kind: 'practice_segment'; segment: number }
  | { kind: 'try_full_speed' }
  | { kind: 'keep_going' };

export interface SegmentRunResult {
  index: number;
  /** Fully inside the run range. Uncovered segments have score null and are not updated. */
  covered: boolean;
  score: number | null;
  lit_now: boolean;
  newly_lit: boolean;
  /** Segment best score before / after this run (for the segment-practice card line). */
  best_before: number;
  best_after: number;
  tone: TimelineTone;
}

export interface RunOutcome {
  scope: RunScope;
  /** Run score 0..100 over the covered range. */
  score: number;
  /** 0..3 for full runs; 0 for other scopes. */
  stars: number;
  slow: boolean;
  max_combo: number;
  /** Best score before this run (null = never finished before). */
  best_before: number | null;
  best_after: number;
  best_stars_after: number;
  slow_badge: boolean;
  segments: SegmentRunResult[];
  /** Fixed-length (48) score-time buckets across the whole song for the B timeline. */
  timeline: TimelineTone[];
  /** Sorted by priority; result page shows only the first as its one line. */
  milestones: Milestone[];
  suggestion: Suggestion;
}

export interface ApplyRunResult {
  record: SongRecord;
  outcome: RunOutcome;
}
