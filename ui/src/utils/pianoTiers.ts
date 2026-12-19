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
}

export type PianoTierHint =
  | { kind: 'missing'; id: PianoTierId; file: string; dir: string }
  | { kind: 'loading'; id: PianoTierId }
  | { kind: 'error'; message: string; dir: string | null }
  | { kind: 'custom'; name: string | null };

export function tierFileName(id: PianoTierId): string {
  return `piano-${id}.sf2`;
}

/** The single message worth showing now. What the user just clicked comes first. */
export function pianoTierHint({ state, missing }: PianoTierView): PianoTierHint | null {
  if (!state) return null;
  if (missing && !state.tiers.find((tier) => tier.id === missing)?.installed) {
    return { kind: 'missing', id: missing, file: tierFileName(missing), dir: state.soundfontDir };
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
  private view: PianoTierView = { state: null, missing: null };
  private events = 0;
  private clicks = 0;
  private disposed = false;
  private unlisten: (() => void) | null = null;

  constructor(api: PianoTierApi, onChange: (view: PianoTierView) => void) {
    this.api = api;
    this.onChange = onChange;
  }

  async start(): Promise<void> {
    // Subscribe first, so a load that finishes during startup is not missed.
    const unlisten = await this.api.listen((state) => {
      this.events++;
      this.update({ state });
    });
    if (this.disposed) {
      unlisten();
      return;
    }
    this.unlisten = unlisten;
    await this.refresh();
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
    if (state.loading === id) return;
    if (state.active === id && !state.loading && !state.error) return;
    await this.request(() => this.api.set(id));
  }

  dispose(): void {
    this.disposed = true;
    this.unlisten?.();
    this.unlisten = null;
  }

  private async request(
    call: () => Promise<PianoTierState | null>,
  ): Promise<PianoTierState | null> {
    const before = this.events;
    const state = await call();
    // An event that arrived meanwhile is newer than this reply. Applying the reply could
    // bring back "loading" after the load has already finished.
    if (state && before === this.events) this.update({ state });
    return state;
  }

  private update(change: Partial<PianoTierView>): void {
    if (this.disposed) return;
    this.view = { ...this.view, ...change };
    this.onChange(this.view);
  }
}
