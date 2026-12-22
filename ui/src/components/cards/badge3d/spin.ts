import * as THREE from 'three';

export interface Spin {
  /** Kills all motion, including the idle sway. */
  stop(): void;
  reset(): void;
  /** Turns left or right by `angle` radians, gliding there unless `reduced`. */
  turn(angle: number): void;
  step(dt: number): void;
  dispose(): void;
}

const DAMPING = 4.5;
const KEY_REACH = 4.5;

/** Drag as if held in the hand: any direction, inertia on release, a gentle sway after a pause. */
export function attachSpin(
  el: HTMLElement,
  grp: THREE.Object3D,
  key: THREE.Object3D,
  on: () => boolean = () => true,
  /** Reduced motion: follows the hand only, no inertia and no sway. */
  reduced = false,
): Spin {
  const off = new AbortController();
  const listen = { signal: off.signal };
  let moved = 0;
  let drag: [number, number] | null = null;
  let vx = 0;
  let vy = 0;
  let idle = 0;
  let time = 0;
  const q = new THREE.Quaternion();
  const X = new THREE.Vector3(1, 0, 0);
  const Y = new THREE.Vector3(0, 1, 0);
  const spin = (dx: number, dy: number) => {
    grp.quaternion.premultiply(q.setFromAxisAngle(Y, dx)).premultiply(q.setFromAxisAngle(X, dy));
  };
  const reach = (v: number) => THREE.MathUtils.clamp(v, -KEY_REACH, KEY_REACH);

  el.addEventListener(
    'pointerdown',
    (e) => {
      if (!on()) return;
      drag = [e.clientX, e.clientY];
      vx = vy = 0;
      el.setPointerCapture(e.pointerId);
    },
    listen,
  );
  el.addEventListener(
    'pointermove',
    (e) => {
      const box = el.getBoundingClientRect();
      key.position.set(
        reach(((e.clientX - box.left) / box.width - 0.5) * 9),
        reach(-((e.clientY - box.top) / box.height - 0.5) * 9),
        5,
      );
      if (!drag) return;
      vx = (e.clientX - drag[0]) * 0.007;
      vy = (e.clientY - drag[1]) * 0.007;
      drag = [e.clientX, e.clientY];
      spin(vx, vy);
      idle = 0;
      moved = performance.now();
    },
    listen,
  );
  const up = () => {
    if (reduced || performance.now() - moved > 80) vx = vy = 0;
    drag = null;
  };
  el.addEventListener('pointerup', up, listen);
  el.addEventListener('pointercancel', up, listen);

  return {
    dispose: () => off.abort(),
    stop: () => {
      vx = vy = 0;
      idle = -1e9;
    },
    reset: () => {
      vx = vy = idle = 0;
      drag = null;
    },
    turn: (angle) => {
      idle = 0;
      if (reduced) spin(angle, 0);
      else vx += (angle * DAMPING) / 60;
    },
    step: (dt) => {
      time += dt;
      if (drag || reduced) return;
      const s = dt * 60;
      spin(vx * s, vy * s);
      const k = Math.exp(-dt * DAMPING);
      vx *= k;
      vy *= k;
      idle += dt;
      if (idle > 1.2) spin(Math.cos(time * 0.6) * 0.0016 * s, Math.sin(time * 0.8) * 0.0007 * s);
    },
  };
}
