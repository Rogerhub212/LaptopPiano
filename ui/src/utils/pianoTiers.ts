import type { PianoTierId, PianoTierState } from '../types/music';

export interface PianoTierApi {
  /** Null when there is no desktop backend to ask. */
  get(): Promise<PianoTierState | null>;
  set(id: PianoTierId): Promise<PianoTierState | null>;
  listen(cb: (state: PianoTierState) => void): Promise<() => void>;
}

export interface PianoTierView {
  state: PianoTierState | null;
  /** Tier the user clicked whose sound file is not there: explain how to install it. */
  missing: PianoTierId | null;
  /** The first read failed, so there is no state to show yet. */
  failed: boolean;
}

export type PianoTierHint =
  | { kind: 'missing'; id: PianoTierId; file: string; dir: string; error: string | null }
  | { kind: 'loading'; id: PianoTierId }
  | { kind: 'error'; message: string; dir: string | null }
  | { kind: 'custom'; name: string | null };

export function tierFileName(id: PianoTierId): string {
  return `piano-${id}.sf2`;
}

/** The message worth showing now. Install help never hides a backend error: it carries it along. */
export function pianoTierHint({ state, missing }: PianoTierView): PianoTierHint | null {
  if (!state) return null;
  if (missing && !state.tiers.find((tier) => tier.id === missing)?.installed) {
    return {
      kind: 'missing',
      id: missing,
      file: tierFileName(missing),
      dir: state.soundfontDir,
      error: state.error,
    };
  }
  if (state.loading) return { kind: 'loading', id: state.loading };
  if (state.error) {
    // File errors mention "the sound folder", so show where that is.
    return {
      kind: 'error',
      message: state.error,
      dir: state.error.includes('.sf2') ? state.soundfontDir : null,
    };
  }
  if (state.active === 'custom') return { kind: 'custom', name: state.customName };
  return null;
}

export class PianoTierController {
  private readonly api: PianoTierApi;
  private readonly onChange: (view: PianoTierView) => void;
  private view: PianoTierView = { state: null, missing: null, failed: false };
  /** Grows with every request and event; a reply only counts if nothing newer came up. */
  private version = 0;
  private clicks = 0;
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
    const click = ++this.clicks;
    let state = this.view.state;
    if (!state) return;
    if (!state.tiers.find((tier) => tier.id === id)?.installed) {
      state = await this.refresh();
      if (click !== this.clicks || this.disposed || !state) return;
      if (!state.tiers.find((tier) => tier.id === id)?.installed) {
        this.update({ missing: id });
        return;
      }
    }
    this.update({ missing: null });
    if (this.isRedundant(id, state)) return;
    const sent = ++this.sent;
    this.goal = id;
    this.unanswered++;
    try {
      await this.request(() => this.api.set(id));
    } catch (err) {
      if (sent === this.sent) this.goal = null;
      throw err;
    } finally {
      this.unanswered--;
      this.settle();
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

  private update(change: Partial<PianoTierView>): void {
    if (this.disposed) return;
    this.view = { ...this.view, ...change };
    this.onChange(this.view);
  }
}
