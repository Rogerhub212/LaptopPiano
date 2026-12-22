/** 3D badge entry. three.js only comes in through the dynamic import below. */
import type { BadgeKind, CertView } from '../../../types/cards';
import { acquireScene } from '../sceneLease';

export interface MountedBadge {
  dispose(): void;
}

export interface MountBadgeOptions {
  kind: BadgeKind;
  cert: CertView;
  reduced: boolean;
  /**
   * After a good start the picture is gone and not by `dispose()`: the WebGL context was lost or
   * another 3D scene took over. Everything is already freed; show the flat card.
   */
  onLost: () => void;
  /** Closes the badge while it is still loading (the promise then rejects with an AbortError). */
  signal?: AbortSignal;
}

/**
 * Fills `host` with a spinning badge; arrow keys on `host` turn it. Rejects when the model fails to
 * load, WebGL is missing, or the badge was closed / taken over before it was ready.
 */
export async function mountBadge(host: HTMLElement, opts: MountBadgeOptions): Promise<MountedBadge> {
  const { kind, cert, reduced, onLost, signal } = opts;
  signal?.throwIfAborted();

  const stop = new AbortController();
  let closeStage: (() => void) | null = null;
  let ready = false;
  const close = (reason?: Error) => {
    if (stop.signal.aborted) return;
    signal?.removeEventListener('abort', cancel);
    lease.release();
    stop.abort(reason);
    closeStage?.();
  };
  const cancel = () => close();
  const lease = acquireScene(() => {
    close();
    if (ready) onLost();
  });
  signal?.addEventListener('abort', cancel);

  try {
    const { loadBadgeModel, openStage } = await import('./stage');
    stop.signal.throwIfAborted();
    const model = await loadBadgeModel(kind, stop.signal);
    if (stop.signal.aborted) {
      model.dispose();
      stop.signal.throwIfAborted();
    }
    const stage = openStage(host, model, {
      kind,
      cert,
      reduced,
      onLost: () => {
        close(new Error('WebGL context lost'));
        if (ready) onLost();
      },
    });
    closeStage = stage.dispose;
    await stage.ready;
    stop.signal.throwIfAborted();
  } catch (e) {
    close();
    throw e;
  }
  ready = true;
  return { dispose: cancel };
}
