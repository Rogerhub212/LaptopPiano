import type { PlayMode, RuntimeNote } from '../types/music';
import type { SmartHarmonyController } from './smartHarmony';

export const MIN_SPANNING_DEMO_REMAINING_SEC = 0.08;

export interface RuntimePedalEvent {
  time: number;
  down: boolean;
  fired: boolean;
}

export interface PlaybackResettableState {
  notes: RuntimeNote[];
  pedalEvents: RuntimePedalEvent[];
  time: number;
  totalTime: number;
  bpm: number;
  beatsPerBar: number;
  mode: PlayMode;
  autoPedal: boolean;
  playing: boolean;
  pedalDown: boolean;
  manualPedalDown: boolean;
  sustainedPitches: Set<number>;
  pressedPitches: Set<number>;
  pressedFlowLanes: Set<number>;
  activeHoldByLane: Map<number, RuntimeNote>;
  activeHoldByPitch: Map<number, RuntimeNote>;
  lastBeatTicked: number;
  beams: unknown[];
}

export interface PedalSyncEffects {
  onBackendSetPedal: (down: boolean) => void;
  onReactPedalDown?: (down: boolean) => void;
  onRefreshSustainIndicators?: (down: boolean) => void;
}

export interface PlaybackResetEffects<TTimer = number> extends PedalSyncEffects {
  clearAutoTimers: () => void;
  harmonyController: Pick<SmartHarmonyController<TTimer>, 'releaseAll'>;
  allNotesOff: () => void;
  onClearKeyHighlights?: () => void;
  onClearJudge?: () => void;
  onResetPedalCue?: () => void;
  onSeekBeatCursor?: (targetTime: number) => void;
}

export interface ResetPlaybackOptions {
  /** Reset holdState/holdProgress across all notes (seek/restart) vs only active `'holding'` notes (pause). */
  clearAllNotesHold?: boolean;
}

export interface SeekNotesResult {
  spanningDemoNotes: RuntimeNote[];
}

/**
 * Computes the sustain pedal state at `targetTime` from CC64 events.
 * When `markFired` is true, updates `ev.fired = ev.time <= targetTime` so both forward
 * and backward seeks keep future pedal events properly armed.
 */
export function computePedalStateAtTime(
  pedalEvents: readonly RuntimePedalEvent[],
  targetTime: number,
  markFired = true,
): boolean {
  let activeDown = false;
  let latestTime = -Infinity;
  for (const ev of pedalEvents) {
    const reached = ev.time <= targetTime;
    if (markFired) {
      ev.fired = reached;
    }
    if (reached && ev.time >= latestTime) {
      latestTime = ev.time;
      activeDown = ev.down;
    }
  }
  return activeDown;
}

/**
 * Updates frontend + backend pedal state while deduplicating identical transitions.
 * Because `resetPlaybackState` resets `state.pedalDown = false` to match backend `AllOff`,
 * subsequent `applyPedalState(state, true, ...)` calls are never skipped by stale state.
 */
export function applyPedalState(
  state: Pick<PlaybackResettableState, 'pedalDown' | 'sustainedPitches' | 'pressedPitches'>,
  down: boolean,
  effects: PedalSyncEffects,
): boolean {
  if (state.pedalDown === down) return false;
  state.pedalDown = down;
  effects.onReactPedalDown?.(down);
  effects.onBackendSetPedal(down);
  if (!down) {
    state.sustainedPitches.clear();
  } else {
    state.pressedPitches.forEach((p) => state.sustainedPitches.add(p));
  }
  effects.onRefreshSustainIndicators?.(down);
  return true;
}

/**
 * Shared playback reset used by pause, seek, replay, and song-switch paths.
 * Cancels timers & pending smart harmony, silences backend notes (which forces
 * native/WebAudio pedal to up), resyncs `state.pedalDown` to `false`, and clears
 * hold judgements, key highlights, pressed key sets, and metronome beat cache.
 */
export function resetPlaybackState<TTimer = number>(
  state: PlaybackResettableState,
  effects: PlaybackResetEffects<TTimer>,
  options?: ResetPlaybackOptions,
): void {
  effects.clearAutoTimers();
  effects.harmonyController.releaseAll();
  effects.allNotesOff();

  // Keep frontend pedal state synchronized with backend AllOff (native & WebAudio reset pedal to false).
  state.pedalDown = false;
  state.sustainedPitches.clear();
  effects.onReactPedalDown?.(false);
  effects.onRefreshSustainIndicators?.(false);
  effects.onResetPedalCue?.();

  state.pressedPitches.clear();
  state.pressedFlowLanes.clear();
  state.activeHoldByLane.clear();
  state.activeHoldByPitch.clear();

  const clearAll = options?.clearAllNotesHold ?? false;
  for (const n of state.notes) {
    if (clearAll || n.holdState === 'holding') {
      n.holdState = 'idle';
      n.holdProgress = 0;
    }
  }

  state.lastBeatTicked = -1;
  state.beams.length = 0;
  effects.onClearKeyHighlights?.();
  effects.onClearJudge?.();
}

/**
 * Updates per-note seek state with separate policies for Demo vs Practice modes:
 * - Practice (`wait`/`follow`): past and seek-spanning notes are marked `hit = true, autoPlayed = true`
 *   with clean `idle` hold state so past onsets never block Wait mode or trigger stale hold judgements.
 * - Demo (`demo`): already-finished notes (`n.time + n.dur <= targetTime`) are skipped; non-drum notes
 *   spanning `targetTime` (`n.time < targetTime < n.time + n.dur`) are returned in `spanningDemoNotes`
 *   so Demo mode can backfill their remaining duration when playing.
 */
export function applySeekNoteStates(
  notes: RuntimeNote[],
  targetTime: number,
  mode: PlayMode,
): SeekNotesResult {
  const spanningDemoNotes: RuntimeNote[] = [];

  for (const n of notes) {
    n.holdState = 'idle';
    n.holdProgress = 0;
    n.missed = false;

    if (n.time >= targetTime) {
      n.hit = false;
      n.autoPlayed = false;
    } else if (mode === 'demo' && !n.is_drum && n.time + n.dur > targetTime) {
      n.hit = true;
      if (n.time + n.dur - targetTime >= MIN_SPANNING_DEMO_REMAINING_SEC) {
        n.autoPlayed = false;
        spanningDemoNotes.push(n);
      } else {
        n.autoPlayed = true;
      }
    } else {
      n.hit = true;
      n.autoPlayed = true;
    }
  }

  return { spanningDemoNotes };
}

/** Returns any non-drum notes spanning `targetTime` that have not yet been auto-played in Demo mode. */
export function collectSpanningDemoNotes(notes: readonly RuntimeNote[], targetTime: number): RuntimeNote[] {
  const result: RuntimeNote[] = [];
  for (const n of notes) {
    if (
      !n.autoPlayed &&
      !n.is_drum &&
      n.time < targetTime &&
      n.time + n.dur - targetTime >= MIN_SPANNING_DEMO_REMAINING_SEC
    ) {
      result.push(n);
    }
  }
  return result;
}

/**
 * Synchronizes pedal state for the current mode and score time:
 * - Demo or Auto-Pedal mode: derives pedal from the latest CC64 event at or before `state.time`
 *   (or `fallbackCuePedalDown` when a song has no explicit CC64 events).
 * - Manual mode: follows `state.manualPedalDown`.
 */
export function syncPedalForPlaybackState(
  state: PlaybackResettableState,
  effects: PedalSyncEffects,
  fallbackCuePedalDown = false,
): boolean {
  let desiredDown: boolean;
  if (state.mode === 'demo' || state.autoPedal) {
    if (state.pedalEvents.length > 0) {
      desiredDown = computePedalStateAtTime(state.pedalEvents, state.time, true);
    } else {
      desiredDown = state.playing ? fallbackCuePedalDown : false;
    }
  } else {
    desiredDown = state.manualPedalDown;
  }
  applyPedalState(state, desiredDown, effects);
  return desiredDown;
}

export function pausePlayback<TTimer = number>(
  state: PlaybackResettableState,
  effects: PlaybackResetEffects<TTimer>,
): void {
  state.playing = false;
  resetPlaybackState(state, effects, { clearAllNotesHold: false });
  // AllOff silenced even the demo voices whose onsets have already fired.
  if (state.mode === 'demo') applySeekNoteStates(state.notes, state.time, state.mode);
}

export function resumePlayback(
  state: PlaybackResettableState,
  effects: PedalSyncEffects,
  fallbackCuePedalDown = false,
): RuntimeNote[] {
  state.playing = true;
  syncPedalForPlaybackState(state, effects, fallbackCuePedalDown);
  if (state.mode === 'demo') {
    return collectSpanningDemoNotes(state.notes, state.time);
  }
  return [];
}

export function seekPlayback<TTimer = number>(
  state: PlaybackResettableState,
  targetTime: number,
  effects: PlaybackResetEffects<TTimer>,
  fallbackCuePedalDown = false,
): RuntimeNote[] {
  const clamped = Math.max(0, Math.min(state.totalTime, targetTime));
  resetPlaybackState(state, effects, { clearAllNotesHold: true });
  state.time = clamped;
  effects.onSeekBeatCursor?.(clamped);
  const { spanningDemoNotes } = applySeekNoteStates(state.notes, clamped, state.mode);
  syncPedalForPlaybackState(state, effects, fallbackCuePedalDown);
  return state.playing && state.mode === 'demo' ? spanningDemoNotes : [];
}

export function restartPlayback<TTimer = number>(
  state: PlaybackResettableState,
  autoPlay: boolean,
  effects: PlaybackResetEffects<TTimer>,
  fallbackCuePedalDown = false,
): void {
  resetPlaybackState(state, effects, { clearAllNotesHold: true });
  state.time = 0;
  state.playing = autoPlay;
  effects.onSeekBeatCursor?.(0);
  for (const n of state.notes) {
    n.hit = false;
    n.autoPlayed = false;
    n.holdState = 'idle';
    n.holdProgress = 0;
    n.missed = false;
  }
  for (const p of state.pedalEvents) {
    p.fired = false;
  }
  syncPedalForPlaybackState(state, effects, fallbackCuePedalDown);
}
