/**
 * At most one 3D scene at a time (pop-up, badge or album): PLAN-v050 §4.
 * Taking the lease first closes whoever holds it, so WebGL contexts never pile up.
 */
export interface SceneLease {
  /** Call when the scene is gone. Safe to call twice. */
  release: () => void;
  /** False once released or taken over: stop loading, do not create a renderer. */
  readonly active: boolean;
}

let current: { evict: () => void } | null = null;

/** `onEvict` must dispose the scene synchronously; it runs at most once, and never after release(). */
export function acquireScene(onEvict: () => void): SceneLease {
  const previous = current;
  const mine = { evict: onEvict };
  current = mine;
  previous?.evict();
  return {
    release: () => {
      if (current === mine) current = null;
    },
    get active() {
      return current === mine;
    },
  };
}
