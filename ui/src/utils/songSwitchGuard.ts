import type { LayoutMode } from '../types/music';

export interface SongLoadRequest {
  id: string;
  layout: LayoutMode;
  track: number | null;
  autoPlay: boolean;
}

export interface SongSwitchCoordinatorDeps<TSong> {
  loadSong: (id: string, layout: LayoutMode, track: number | null) => Promise<TSong>;
  applyLoadedSong: (song: TSong, request: SongLoadRequest) => void;
  onError: (error: unknown, request: SongLoadRequest) => void;
}

/**
 * Tracks a monotonically increasing request sequence number so async song/layout/track
 * responses or failures from superseded requests are ignored.
 */
export class MonotonicRequestGuard {
  private latestSeq = 0;

  nextRequest(): number {
    this.latestSeq += 1;
    return this.latestSeq;
  }

  isLatest(seq: number): boolean {
    return seq > 0 && seq === this.latestSeq;
  }

  invalidate(): void {
    this.latestSeq += 1;
  }

  get currentSeq(): number {
    return this.latestSeq;
  }
}

/**
 * Coordinates async song/layout/track loads so only the latest request may reset
 * audio/playback state, apply song data, or surface load errors.
 */
export class SongSwitchCoordinator<TSong> {
  private readonly guard = new MonotonicRequestGuard();
  private readonly deps: SongSwitchCoordinatorDeps<TSong>;

  constructor(deps: SongSwitchCoordinatorDeps<TSong>) {
    this.deps = deps;
  }

  get currentSeq(): number {
    return this.guard.currentSeq;
  }

  invalidate(): void {
    this.guard.invalidate();
  }

  async load(request: SongLoadRequest): Promise<boolean> {
    const seq = this.guard.nextRequest();
    let loaded: TSong;
    try {
      loaded = await this.deps.loadSong(request.id, request.layout, request.track);
    } catch (err) {
      if (!this.guard.isLatest(seq)) {
        return false;
      }
      this.deps.onError(err, request);
      return false;
    }

    if (!this.guard.isLatest(seq)) {
      return false;
    }
    this.deps.applyLoadedSong(loaded, request);
    return true;
  }
}

/** An import may update the library, but only the latest intent may change playback. */
export class ImportSelectionGuard {
  private latest: string | null = null;

  begin(): string {
    this.latest = crypto.randomUUID();
    return this.latest;
  }

  invalidate(): void {
    this.latest = null;
  }

  isLatest(id: string): boolean {
    return this.latest === id;
  }

  async finish(id: string, refresh: () => Promise<unknown>, select: () => Promise<boolean>): Promise<boolean> {
    await refresh();
    if (!this.isLatest(id)) return false;
    this.invalidate();
    return select();
  }
}
