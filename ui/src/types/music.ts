export type PlayMode = 'wait' | 'follow' | 'demo';
export type LayoutMode = 'flow' | '21' | '36' | 'cluster';
export type HarmonyMode = 'off' | 'soft' | 'rich';
export type TranscribePreset = 'piano' | 'vocal' | 'full';
export type NoteRole = 'melody' | 'accompaniment';

export interface SongSummary {
  id: string;
  title: string;
  subtitle: string;
  source_type: 'builtin' | 'midi' | 'transcribed' | 'work';
  bpm: number;
  beats_per_bar: number;
  progress_pct: number;
}

export interface TrackInfo {
  index: number;
  name: string;
  note_count: number;
}

export interface TimelinePedalEvent {
  time_ms: number;
  down: boolean;
}

export type BeatAccent = 'strong' | 'medium' | 'weak';

export interface TimelineBeatEvent {
  time_ms: number;
  bar_index: number;
  beat_in_bar: number;
  accent: BeatAccent;
}

export interface TimelineNote {
  id: number;
  time_ms: number;
  duration_ms: number;
  beat: number;
  pitch: number;
  sound_pitch?: number;
  original_pitch: number;
  velocity: number;
  role: NoteRole;
  is_black: boolean;
  channel?: number;
  program?: number;
  is_drum?: boolean;
  harmony_pitches?: number[];
  /** Flow key: 0..=5 (A S D | J K L) for flow6, 0..=7 for flow8; lane 0 is leftmost. */
  flow_lane?: number;
}

export interface TimelineMapped {
  notes: TimelineNote[];
  bpm: number;
  beats_per_bar: number;
  total_ms: number;
  transpose: number;
  snapped: number;
  folded: number;
  uses_black_keys: boolean;
  tracks: TrackInfo[];
  pedal_events?: TimelinePedalEvent[];
  beat_events?: TimelineBeatEvent[];
  has_band_instruments?: boolean;
  detected_key?: string;
  scale_tonic?: number;
  scale_is_minor?: boolean;
}

export interface LoadedSong {
  id: string;
  title: string;
  subtitle: string;
  timeline: TimelineMapped;
}

export interface RuntimeNote extends TimelineNote {
  /** Time in seconds including PREROLL_SEC */
  time: number;
  /** Duration in seconds */
  dur: number;
  /** True when note requires holding (>= 0.55s) rather than a quick tap */
  isHold: boolean;
  hit: boolean;
  autoPlayed: boolean;
  /** Follow mode: slid past its window unplayed and was counted as missed once. */
  missed?: boolean;
  holdState?: 'idle' | 'holding' | 'completed' | 'short';
  holdProgress?: number;
}

export interface AudioSettings {
  reverb: number;
  natural_tail_ms: number;
  master_volume: number;
  accomp_volume: number;
  accomp_mode: 'band' | 'piano';
}

export type PianoTierId = 'plus' | 'pro' | 'ultra';
/** Tiers that are not part of the app and have to be downloaded. */
export type PianoDownloadId = Exclude<PianoTierId, 'plus'>;

/** Mirrors PianoTierState in src-tauri/src/audio/tiers.rs. */
export interface PianoTierState {
  tiers: { id: PianoTierId; name: string; installed: boolean; sizeBytes: number }[];
  active: PianoTierId | 'custom';
  loading: PianoTierId | null;
  /** Ready to show to the user as is. */
  error: string | null;
  customName: string | null;
  soundfontDir: string;
  download: {
    id: PianoDownloadId;
    received: number;
    total: number;
    phase: 'downloading' | 'verifying';
  } | null;
  /** `message` is ready to show to the user as is. Cleared when the next download starts. */
  downloadError: { id: PianoDownloadId; message: string } | null;
}

export interface TranscribeProgress {
  job_id: string;
  title: string;
  progress: number;
}

export interface TranscribeDone {
  job_id: string;
  ok: boolean;
  song?: SongSummary | null;
  error?: string | null;
}

export interface BeamEffect {
  x: number;
  w: number;
  color: string;
  life: number;
  /** `hit` (default): thin edge light on a correct press. `afterglow`: pedal-sustained release. */
  kind?: 'hit' | 'afterglow';
  /** Afterglow owner (`p<pitch>` / `l<lane>`), so pressing the key again clears it. */
  key?: string;
}
