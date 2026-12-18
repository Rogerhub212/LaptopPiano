import type { BeatAccent, TimelineBeatEvent } from '../types/music';

export const DEFAULT_PREROLL_SEC = 1.6;

export interface RuntimeBeatEvent {
  /** Score playback time in seconds (including preroll offset). */
  time: number;
  barIndex: number;
  beatInBar: number;
  accent: BeatAccent;
}

export interface MetronomeTick {
  time: number;
  barIndex: number;
  beatInBar: number;
  accent: BeatAccent;
  /** True for bar downbeats (`strong`), false for secondary/weak beats. */
  isAccented: boolean;
}

export interface MetronomeFallbackConfig {
  bpm: number;
  beatsPerBar: number;
}

export interface MetronomeCursorOptions {
  prerollSec?: number;
  onBeat?: (tick: MetronomeTick) => void;
}

/**
 * Converts mapper score-time `beat_events` (`time_ms` in unscaled score milliseconds)
 * into sorted runtime beat events on the playback score timeline (`prerollSec + time_ms / 1000`).
 */
export function buildRuntimeBeatEvents(
  rawEvents: readonly TimelineBeatEvent[] | undefined,
  prerollSec = DEFAULT_PREROLL_SEC,
): RuntimeBeatEvent[] {
  if (!rawEvents || rawEvents.length === 0) return [];
  const mapped: RuntimeBeatEvent[] = [];
  for (const ev of rawEvents) {
    if (!Number.isFinite(ev.time_ms) || ev.time_ms < 0) continue;
    mapped.push({
      time: prerollSec + ev.time_ms / 1000,
      barIndex: ev.bar_index,
      beatInBar: ev.beat_in_bar,
      accent: ev.accent,
    });
  }
  mapped.sort((a, b) => a.time - b.time || a.barIndex - b.barIndex || a.beatInBar - b.beatInBar);
  return mapped;
}

/**
 * Advances a score-time metronome cursor against playback time `t` (which is already
 * scaled by playback speed by the caller), resyncing cleanly on seek/restart/song load
 * and falling back gracefully when `beat_events` is absent or empty.
 */
export class MetronomeCursor {
  private readonly prerollSec: number;
  private readonly onBeat?: (tick: MetronomeTick) => void;
  private events: RuntimeBeatEvent[] = [];
  private cursor = 0;
  private fallbackBpm = 90;
  private fallbackBeatsPerBar = 4;
  private lastFallbackBeatIdx = -1;

  constructor(options?: MetronomeCursorOptions) {
    this.prerollSec = options?.prerollSec ?? DEFAULT_PREROLL_SEC;
    this.onBeat = options?.onBeat;
  }

  setEvents(
    rawEvents: readonly TimelineBeatEvent[] | undefined,
    fallback?: MetronomeFallbackConfig,
    prerollSec = this.prerollSec,
  ): void {
    this.events = buildRuntimeBeatEvents(rawEvents, prerollSec);
    if (fallback) {
      this.fallbackBpm = Math.max(20, fallback.bpm || 90);
      this.fallbackBeatsPerBar = Math.max(1, fallback.beatsPerBar || 4);
    }
    this.seekTo(0);
  }

  get usingBeatEvents(): boolean {
    return this.events.length > 0;
  }

  get nextEventIndex(): number {
    return this.cursor;
  }

  /**
   * Repositions the cursor so the next beat fired is the first beat at or after `targetTimeSec`
   * (never replaying beats strictly before `targetTimeSec`).
   */
  seekTo(targetTimeSec: number): void {
    const safeTime = Number.isFinite(targetTimeSec) ? Math.max(0, targetTimeSec) : 0;

    if (this.events.length > 0) {
      let lo = 0;
      let hi = this.events.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (this.events[mid].time < safeTime) {
          lo = mid + 1;
        } else {
          hi = mid;
        }
      }
      this.cursor = lo;
    } else {
      this.cursor = 0;
    }

    const elapsed = safeTime - this.prerollSec;
    if (elapsed <= 0) {
      this.lastFallbackBeatIdx = -1;
    } else {
      const beatSec = 60 / Math.max(20, this.fallbackBpm);
      const exactBeat = elapsed / beatSec;
      const nextBeatIdx =
        Math.abs(exactBeat - Math.round(exactBeat)) < 1e-9
          ? Math.round(exactBeat)
          : Math.ceil(exactBeat);
      this.lastFallbackBeatIdx = nextBeatIdx - 1;
    }
  }

  /**
   * Advances the cursor up to `scoreTimeSec`, emitting any crossed beats when `emit` is true.
   * Even when `emit` is false (metronome muted), the cursor advances so toggling metronome on
   * mid-song never dumps past beats.
   */
  advanceTo(scoreTimeSec: number, emit = true): MetronomeTick[] {
    if (!Number.isFinite(scoreTimeSec)) return [];

    if (this.events.length > 0) {
      const fired: MetronomeTick[] = [];
      while (this.cursor < this.events.length && this.events[this.cursor].time <= scoreTimeSec) {
        const ev = this.events[this.cursor++];
        if (emit) {
          const tick: MetronomeTick = {
            time: ev.time,
            barIndex: ev.barIndex,
            beatInBar: ev.beatInBar,
            accent: ev.accent,
            isAccented: ev.accent === 'strong',
          };
          fired.push(tick);
          this.onBeat?.(tick);
        }
      }
      return fired;
    }

    if (scoreTimeSec < this.prerollSec) return [];
    const beatSec = 60 / Math.max(20, this.fallbackBpm);
    const beatIdx = Math.floor((scoreTimeSec - this.prerollSec) / beatSec);
    if (beatIdx <= this.lastFallbackBeatIdx || beatIdx < 0) {
      return [];
    }

    const startIdx = this.lastFallbackBeatIdx + 1;
    this.lastFallbackBeatIdx = beatIdx;
    if (!emit) return [];

    const bpb = Math.max(1, this.fallbackBeatsPerBar);
    const fired: MetronomeTick[] = [];
    for (let idx = startIdx; idx <= beatIdx; idx++) {
      const beatInBar = idx % bpb;
      const accent: BeatAccent = beatInBar === 0 ? 'strong' : 'weak';
      const tick: MetronomeTick = {
        time: this.prerollSec + idx * beatSec,
        barIndex: Math.floor(idx / bpb),
        beatInBar,
        accent,
        isAccented: accent === 'strong',
      };
      fired.push(tick);
      this.onBeat?.(tick);
    }
    return fired;
  }
}
