import type { PianoDownloadId, PianoTierId, PianoTierState } from '../types/music';

export interface PianoTierApi {
  /** Null when there is no desktop backend to ask. */
  get(): Promise<PianoTierState | null>;
  set(id: PianoTierId): Promise<PianoTierState | null>;
  download(id: PianoDownloadId): Promise<PianoTierState | null>;
  cancelDownload(): Promise<PianoTierState | null>;
  listen(cb: (state: PianoTierState) => void): Promise<() => void>;
}

export interface PianoTierView {
  state: PianoTierState | null;
  /** Download the user stopped: say that it can be continued. */
  paused: PianoDownloadId | null;
  /** The first read failed, so there is no state to show yet. */
  failed: boolean;
}

export type PianoTierHint =
  | { kind: 'loading'; id: PianoTierId }
  | { kind: 'error'; message: string; dir: string | null }
  | { kind: 'paused'; id: PianoDownloadId }
  | { kind: 'custom'; name: string | null };

export type PianoDownloadCard =
  | {
      kind: 'progress';
      id: PianoDownloadId;
      verifying: boolean;
      percent: number;
      received: number;
      total: number;
      /** The other tier that has to wait for this download. */
      waiting: PianoDownloadId | null;
    }
  | { kind: 'failed'; id: PianoDownloadId; message: string; file: string; dir: string };

export function tierFileName(id: PianoTierId): string {
  return `piano-${id}.sf2`;
}

export function formatMegabytes(bytes: number): string {
  return String(Math.round(bytes / 1_000_000));
}

function isInstalled(state: PianoTierState, id: PianoTierId): boolean {
  return state.tiers.some((tier) => tier.id === id && tier.installed);
}

/** The download under way, or the last one that failed and is still needed. */
export function pianoDownloadCard(state: PianoTierState): PianoDownloadCard | null {
  const { download, downloadError } = state;
  if (download) {
    const { id, phase, received } = download;
    const total = download.total || state.tiers.find((tier) => tier.id === id)?.sizeBytes || 0;
    const verifying = phase === 'verifying';
    const done = total > 0 ? Math.floor((received / total) * 100) : 0;
    const other = id === 'pro' ? 'ultra' : 'pro';
    return {
      kind: 'progress',
      id,
      verifying,
      percent: verifying ? 100 : Math.max(0, Math.min(100, done)),
      received,
      total,
      waiting: isInstalled(state, other) ? null : other,
    };
  }
  if (downloadError && !isInstalled(state, downloadError.id)) {
    return {
      kind: 'failed',
      ...downloadError,
      file: tierFileName(downloadError.id),
      dir: state.soundfontDir,
    };
  }
  return null;
}

/** The message worth showing now, apart from the download card. */
export function pianoTierHint({ state, paused }: PianoTierView): PianoTierHint | null {
  if (!state) return null;
  if (state.loading) return { kind: 'loading', id: state.loading };
  if (state.error) {
    // File errors mention "the sound folder", so show where that is.
    return {
      kind: 'error',
      message: state.error,
      dir: state.error.includes('.sf2') ? state.soundfontDir : null,
    };
  }
  if (pianoDownloadCard(state)) return null;
  if (paused && !isInstalled(state, paused)) return { kind: 'paused', id: paused };
  if (state.active === 'custom') return { kind: 'custom', name: state.customName };
  return null;
}

export class PianoTierController {
  private readonly api: PianoTierApi;
  private readonly onChange: (view: PianoTierView) => void;
  private view: PianoTierView = { state: null, paused: null, failed: false };
  /** Grows with every request and event; a reply only counts if nothing newer came up. */
  private version = 0;
  /** Last tier asked for, until the backend has answered and finished loading. */
  private goal: PianoTierId | null = null;
  private sent = 0;
  private unanswered = 0;
  private disposed = false;
  private connection: Promise<void> | null = null;
  private unlisten: (() => void) | null = null;

  constructor(api: PianoTierApi, onChange: (view: PianoTierView) => void) {
    this.api = api;
    this.onChange = onChange;
  }

  /** Never rejects: a failure shows up as `failed`. Call again to retry or to re-read. */
  async start(): Promise<void> {
    try {
      // Subscribe first, so a load that finishes during startup is not missed.
      this.connection ??= this.connect();
      await this.connection;
      if (this.disposed) return;
      await this.refresh();
      this.update({ failed: false });
    } catch {
      this.update({ failed: !this.view.state });
    }
  }

  /** Re-reads the state; also picks up sound files added while the app is open. */
  async refresh(): Promise<PianoTierState | null> {
    return this.request(() => this.api.get());
  }

  async select(id: PianoTierId): Promise<void> {
    const { state } = this.view;
    if (!state) return;
    this.update({ paused: null });
    if (this.isRedundant(id, state)) return;
    await this.switchTo(id, () => this.api.set(id));
  }

  /** The backend switches to the tier when it is done, or at once if the file is already there. */
  async download(id: PianoDownloadId): Promise<void> {
    const { state } = this.view;
    if (!state || state.download) return;
    this.update({ paused: null });
    await this.switchTo(null, () => this.api.download(id));
  }

  async cancelDownload(): Promise<void> {
    const id = this.view.state?.download?.id;
    if (!id) return;
    // Not shown until the state says that the download is gone.
    this.update({ paused: id });
    try {
      await this.command(() => this.api.cancelDownload());
    } catch (err) {
      this.update({ paused: null });
      throw err;
    }
  }

  dispose(): void {
    this.disposed = true;
    this.unlisten?.();
    this.unlisten = null;
  }

  private async connect(): Promise<void> {
    try {
      const unlisten = await this.api.listen((state) => {
        this.version++;
        this.update({ state });
        this.settle();
      });
      if (this.disposed) unlisten();
      else this.unlisten = unlisten;
    } catch (err) {
      this.connection = null;
      throw err;
    }
  }

  /** While a switch is under way the known state may be old, so compare with the last request. */
  private isRedundant(id: PianoTierId, state: PianoTierState): boolean {
    if (this.goal) return this.goal === id;
    if (this.unanswered > 0) return false;
    if (state.loading) return state.loading === id;
    return state.active === id && !state.error;
  }

  private async switchTo(
    goal: PianoTierId | null,
    call: () => Promise<PianoTierState | null>,
  ): Promise<void> {
    const sent = ++this.sent;
    this.goal = goal;
    this.unanswered++;
    try {
      await (goal ? this.request(call) : this.command(call));
    } catch (err) {
      if (sent === this.sent) this.goal = null;
      throw err;
    } finally {
      this.unanswered--;
      this.settle();
    }
  }

  private settle(): void {
    if (this.unanswered === 0 && !this.view.state?.loading) this.goal = null;
  }

  private async request(
    call: () => Promise<PianoTierState | null>,
  ): Promise<PianoTierState | null> {
    const version = ++this.version;
    const state = await call();
    // An event or request made meanwhile is newer than this reply. Applying the reply could
    // bring back "loading" after the load has already finished or been cancelled.
    if (state && version === this.version) this.update({ state });
    return state;
  }

  /**
   * For starting and stopping a download. Progress events come several times a second, so one sent
   * before the command took effect can overtake its reply; then ask for the state once more.
   */
  private async command(call: () => Promise<PianoTierState | null>): Promise<void> {
    const version = this.version + 1;
    const state = await this.request(call);
    if (state && version !== this.version && !this.disposed) await this.refresh();
  }

  private update(change: Partial<PianoTierView>): void {
    if (this.disposed) return;
    this.view = { ...this.view, ...change };
    this.onChange(this.view);
  }
}
