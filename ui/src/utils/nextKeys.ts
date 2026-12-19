import type { LayoutMode, NoteRole, PlayMode } from '../types/music';

/** Wait mode stops for notes up to this far ahead, so these count as one chord. */
const CHORD_EPS_SEC = 0.055;
/** Follow mode accepts a key less than this far from its note, early or late. */
const FOLLOW_HIT_SEC = 0.3;
/**
 * A missed note leaves the hints well before it stops counting. Showing it for the whole scoring
 * window would light it together with the notes after it, which reads as one chord.
 */
const LATE_GRACE_SEC = 0.06;
const PLAYING_LEAD_SEC = 0.5;

interface PlayableNote {
  time: number;
  pitch: number;
  hit: boolean;
  role: NoteRole;
  is_drum?: boolean;
}

interface PlayState {
  time: number;
  playing: boolean;
  mode: PlayMode;
  autoAccomp: boolean;
}

/** Unplayed notes the player is responsible for between two times; drums never need a key. */
function notesToPlay<T extends PlayableNote>(
  notes: readonly T[],
  from: number,
  to: number,
  autoAccomp: boolean,
): T[] {
  const found: T[] = [];
  for (const n of notes) {
    if (n.time > to) break;
    if (n.time < from || n.hit || n.is_drum) continue;
    if (autoAccomp && n.role === 'accompaniment') continue;
    found.push(n);
  }
  return found;
}

/**
 * Notes a key press is judged against right now. Both the judge and the on-screen hints read
 * this, so a lit key is a key that counts. Notes must be sorted by time.
 */
export function judgeableNotes<T extends PlayableNote>(notes: readonly T[], state: PlayState): T[] {
  const { time, autoAccomp } = state;
  if (state.mode === 'wait') return notesToPlay(notes, -Infinity, time + CHORD_EPS_SEC, autoAccomp);
  if (state.mode !== 'follow' || !state.playing) return [];
  // The scan reaches past the window so that only the strict check below decides the edges.
  return notesToPlay(notes, -Infinity, time + 2 * FOLLOW_HIT_SEC, autoAccomp).filter(
    (n) => Math.abs(n.time - time) < FOLLOW_HIT_SEC,
  );
}

/**
 * Pitches to press together next. Paused: the next chord however far away it is.
 * Playing: only once it is about to be due.
 */
export function nextChordPitches(notes: readonly PlayableNote[], state: PlayState): Set<number> {
  const { time, autoAccomp } = state;
  const wait = state.mode === 'wait';
  let chord = wait ? judgeableNotes(notes, state) : [];
  if (chord.length === 0) {
    const from = wait ? -Infinity : time - LATE_GRACE_SEC;
    const latest = state.playing ? time + PLAYING_LEAD_SEC : Infinity;
    const first = notesToPlay(notes, from, latest, autoAccomp).at(0);
    if (first) {
      // Wait mode stops as soon as the first note is in reach; later notes may not be yet.
      const chordEnd = wait ? first.time : first.time + CHORD_EPS_SEC;
      chord = notesToPlay(notes, first.time, chordEnd, autoAccomp);
    }
  }
  return new Set(chord.map((n) => n.pitch));
}

/** Slot waiting for a new key. Only the 8-key layout has slots, so no other layout captures. */
export function activeCaptureLane(lane: number | null, layout: LayoutMode): number | null {
  return layout === 'flow' ? lane : null;
}
