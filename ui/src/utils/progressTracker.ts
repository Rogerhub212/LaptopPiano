export interface ProgressTrackerOptions {
  saveProgress: (songId: string, progressPct: number) => Promise<void>;
  onPersisted?: (songId: string, progressPct: number) => void;
  onError?: (songId: string, progressPct: number, error: unknown) => void;
}

interface SongProgressEntry {
  confirmedPct: number;
  retryTimer: ReturnType<typeof setTimeout> | null;
  failures: number;
  retryAfter: number;
  failedPct: number;
  queuedPct: number | null;
  inFlightPct: number | null;
  inFlightPromise: Promise<void> | null;
}

/** Clamps a finite numeric progress value to an integer in `0..100`, or `null` if non-finite. */
export function normalizeProgressPct(rawPct: number): number | null {
  if (!Number.isFinite(rawPct)) return null;
  return Math.max(0, Math.min(100, Math.round(rawPct)));
}

/** Maps playback position to integer `0..100`, only reaching `100` once `timeSec >= totalTimeSec`. */
export function computePlaybackProgressPct(timeSec: number, totalTimeSec: number): number {
  if (!Number.isFinite(timeSec) || !Number.isFinite(totalTimeSec) || totalTimeSec <= 0) {
    return 0;
  }
  return Math.min(100, Math.max(0, Math.floor((timeSec / totalTimeSec) * 100)));
}

/** Returns the 10% milestone bucket (`0, 10, 20, ..., 90, 100`) for a clamped progress percentage. */
export function progressMilestoneBucket(pct: number): number {
  if (pct >= 100) return 100;
  if (pct <= 0) return 0;
  return Math.floor(pct / 10) * 10;
}

/**
 * Tracks monotonic high-water song practice progress, persists only when crossing
 * 10% bucket boundaries or reaching 100% completion, deduplicates in-flight saves
 * per song, and allows retry after save failures.
 */
export class ProgressTracker {
  private readonly options: ProgressTrackerOptions;
  private readonly entries = new Map<string, SongProgressEntry>();

  constructor(options: ProgressTrackerOptions) {
    this.options = options;
  }

  /** Seeds a song's confirmed progress from loaded metadata without ever downgrading it. */
  seedSongProgress(songId: string, existingPct: number): number {
    const entry = this.getOrCreateEntry(songId);
    const clamped = normalizeProgressPct(existingPct);
    if (clamped !== null && clamped > entry.confirmedPct) {
      entry.confirmedPct = clamped;
    }
    return entry.confirmedPct;
  }

  getConfirmedProgress(songId: string): number {
    return this.entries.get(songId)?.confirmedPct ?? 0;
  }

  forgetSong(songId: string): void {
    const entry = this.entries.get(songId);
    if (entry?.retryTimer != null) clearTimeout(entry.retryTimer);
    this.entries.delete(songId);
  }

  dispose(): void {
    for (const id of this.entries.keys()) this.forgetSong(id);
  }

  reportPlaybackTime(songId: string, timeSec: number, totalTimeSec: number): boolean {
    return this.reportProgress(songId, computePlaybackProgressPct(timeSec, totalTimeSec));
  }

  reportProgress(songId: string, rawPct: number): boolean {
    if (!songId) return false;
    const pct = normalizeProgressPct(rawPct);
    if (pct === null) return false;

    const targetBucket = progressMilestoneBucket(pct);
    if (targetBucket < 10) return false;

    const entry = this.getOrCreateEntry(songId);
    if (entry.retryTimer !== null || Date.now() < entry.retryAfter) {
      entry.failedPct = Math.max(entry.failedPct, pct);
      return false;
    }
    const baselinePct = Math.max(
      entry.confirmedPct,
      entry.inFlightPct ?? 0,
      entry.queuedPct ?? 0,
    );
    const baselineBucket = progressMilestoneBucket(baselinePct);
    if (targetBucket <= baselineBucket) {
      return false;
    }

    if (entry.inFlightPct !== null) {
      entry.queuedPct = Math.max(entry.queuedPct ?? 0, pct);
      return true;
    }

    this.startSave(songId, entry, Math.max(entry.failedPct, pct));
    return true;
  }

  async waitForIdle(songId?: string): Promise<void> {
    if (songId !== undefined) {
      await this.entries.get(songId)?.inFlightPromise;
      return;
    }
    await Promise.all(
      [...this.entries.values()]
        .map((e) => e.inFlightPromise)
        .filter((p): p is Promise<void> => p !== null),
    );
  }

  private getOrCreateEntry(songId: string): SongProgressEntry {
    let entry = this.entries.get(songId);
    if (!entry) {
      entry = {
        confirmedPct: 0,
        retryTimer: null,
        failures: 0,
        retryAfter: 0,
        failedPct: 0,
        queuedPct: null,
        inFlightPct: null,
        inFlightPromise: null,
      };
      this.entries.set(songId, entry);
    }
    return entry;
  }

  private startSave(songId: string, entry: SongProgressEntry, initialPct: number): void {
    entry.inFlightPct = initialPct;
    const promise = (async () => {
      let currentPct: number | null = initialPct;
      while (currentPct !== null) {
        entry.inFlightPct = currentPct;
        try {
          await this.options.saveProgress(songId, currentPct);
          if (this.entries.get(songId) !== entry) return;
          entry.failures = entry.retryAfter = entry.failedPct = 0;
          if (currentPct > entry.confirmedPct) {
            entry.confirmedPct = currentPct;
            this.options.onPersisted?.(songId, currentPct);
          }
        } catch (err) {
          if (this.entries.get(songId) !== entry) return;
          entry.failedPct = Math.max(currentPct, entry.queuedPct ?? 0);
          entry.queuedPct = null;
          entry.failures++;
          if (entry.failures === 1) this.options.onError?.(songId, currentPct, err);
          // Retry even when the playback loop has stopped at 100%. Bound background work.
          if (entry.failures <= 3) {
            entry.retryTimer = setTimeout(() => {
              entry.retryTimer = null;
              if (this.entries.get(songId) === entry && entry.failedPct > entry.confirmedPct) {
                this.startSave(songId, entry, entry.failedPct);
              }
            }, 1000 * 2 ** (entry.failures - 1));
          } else {
            entry.retryAfter = Date.now() + 30_000;
          }
          break;
        }

        const queued = entry.queuedPct;
        entry.queuedPct = null;
        if (
          queued !== null &&
          progressMilestoneBucket(queued) > progressMilestoneBucket(entry.confirmedPct)
        ) {
          currentPct = queued;
        } else {
          currentPct = null;
        }
      }

      if (this.entries.get(songId) === entry) {
        entry.inFlightPct = null;
        entry.inFlightPromise = null;
      }
    })();
    entry.inFlightPromise = promise;
  }
}
