/**
 * v0.4.0 随心弹 (Freestyle) recording contract. Frozen by PLAN-next.md §2.2.
 * Change only through PLAN-next.md.
 */

/** One recorded note. Times are ms from the start of the take (after count-in). */
export interface TakeNote {
  start_ms: number;
  end_ms: number;
  /** Sounding pitch (transpose and octave shift already applied). */
  pitch: number;
  /** 1..127 */
  velocity: number;
  /** 0 = right hand / single voice, 1 = left hand with its own voice. */
  channel: number;
  /** GM program number (0 = acoustic grand). */
  program: number;
}

export interface TakePedal {
  time_ms: number;
  down: boolean;
}

export interface RecordedTake {
  notes: TakeNote[];
  pedals: TakePedal[];
  /** Metronome bpm when it was on while recording, else 120. */
  bpm: number;
  /** Always 4 for now. */
  beats_per_bar: number;
  duration_ms: number;
}

/** 30 minutes. Recording stops itself after this. */
export const MAX_TAKE_MS = 30 * 60 * 1000;
