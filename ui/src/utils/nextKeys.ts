import type { NoteRole, PlayMode } from '../types/music';

/** Notes this close together are one chord, matching the wait-mode judge window. */
const CHORD_EPS_SEC = 0.055;
const LATE_GRACE_SEC = 0.06;
const PLAYING_LEAD_SEC = 0.5;

interface UpcomingNote {
  time: number;
  pitch: number;
  hit: boolean;
  role: NoteRole;
  is_drum?: boolean;
}

/**
 * Pitches to press together next. Paused: the next chord however far away it is.
 * Playing: only once it is about to be due. Notes must be sorted by time.
 */
export function nextChordPitches(
  notes: readonly UpcomingNote[],
  state: { time: number; playing: boolean; mode: PlayMode; autoAccomp: boolean },
): Set<number> {
  const pitches = new Set<number>();
  // Wait mode holds the song until overdue notes are played, so they stay next.
  const earliest = state.mode === 'wait' ? -Infinity : state.time - LATE_GRACE_SEC;
  const latest = state.playing ? state.time + PLAYING_LEAD_SEC : Infinity;
  let chordTime: number | null = null;
  for (const n of notes) {
    if (n.time > latest || (chordTime !== null && n.time > chordTime + CHORD_EPS_SEC)) break;
    if (n.hit || n.is_drum || n.time < earliest) continue;
    if (state.autoAccomp && n.role === 'accompaniment') continue;
    chordTime ??= n.time;
    pitches.add(n.pitch);
  }
  return pitches;
}
