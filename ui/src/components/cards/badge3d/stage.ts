import * as THREE from 'three';
import type { BadgeKind, CertView } from '../../../types/cards';
import { attachSpin, BADGE_DISTANCE, BADGE_FOV, createBadgeObject, loadBadgeModel, type BadgeModel } from './object';

export { loadBadgeModel };

const MAX_PIXEL_RATIO = 1.5;
const KEY_TURN = Math.PI / 6;
/** Host narrower than this (width / height): step back so the badge still fits. */
const FULL_WIDTH: Record<BadgeKind, number> = { heart: 1, run: 0.6, orbit: 1 };

export interface StageOptions {
  kind: BadgeKind;
  cert: CertView;
  reduced: boolean;
  /** The context died; the stage has already cleaned up. */
  onLost: () => void;
}

export interface Stage {
  /** Resolves after the first frame is on the canvas. */
  ready: Promise<void>;
  dispose(): void;
}

/** One badge on its own canvas in `host`. `dispose()` is synchronous and safe at any moment. */
export function openStage(host: HTMLElement, model: BadgeModel, opts: StageOptions): Stage {
  const { kind, cert, reduced, onLost } = opts;
  const undo: (() => void)[] = [];
  let dead = false;
  const dispose = () => {
    if (dead) return;
    dead = true;
    for (const free of undo.splice(0).reverse()) free();
  };

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  } catch (e) {
    model.dispose();
    throw e;
  }
  const canvas = renderer.domElement;
  undo.push(() => {
    renderer.dispose();
    // Already lost: the extension is gone and three.js would warn.
    if (!renderer.getContext().isContextLost()) renderer.forceContextLoss();
    canvas.remove();
  });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1;
  canvas.style.cssText = 'display:block;width:100%;height:100%;touch-action:none;cursor:grab';
  const lost = () => {
    dispose();
    onLost();
  };
  canvas.addEventListener('webglcontextlost', lost);
  undo.push(() => canvas.removeEventListener('webglcontextlost', lost));

  const start = async () => {
    const badge = await createBadgeObject(renderer, kind, cert, model);
    if (dead) {
      badge.dispose();
      return;
    }
    undo.push(badge.dispose);
    const spin = attachSpin(canvas, badge.grp, badge.key, () => true, reduced);
    undo.push(spin.dispose);

    const camera = new THREE.PerspectiveCamera(BADGE_FOV, 1, 0.1, 60);
    const draw = () => {
      badge.keyDir.copy(badge.key.position).normalize();
      renderer.render(badge.scene, camera);
    };
    const fit = () => {
      const { clientWidth: w, clientHeight: h } = host;
      if (!w || !h) return;
      camera.aspect = w / h;
      camera.position.z = BADGE_DISTANCE * Math.max(1, FULL_WIDTH[kind] / camera.aspect);
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(Math.min(devicePixelRatio, MAX_PIXEL_RATIO));
      renderer.setSize(w, h, false);
      // Resizing clears the canvas: redraw before the browser paints.
      draw();
    };
    host.appendChild(canvas);
    fit();
    const resize = new ResizeObserver(fit);
    resize.observe(host);
    undo.push(() => resize.disconnect());

    const off = new AbortController();
    undo.push(() => off.abort());
    canvas.addEventListener('pointerdown', () => (canvas.style.cursor = 'grabbing'), { signal: off.signal });
    for (const type of ['pointerup', 'pointercancel']) {
      canvas.addEventListener(type, () => (canvas.style.cursor = 'grab'), { signal: off.signal });
    }
    host.addEventListener(
      'keydown',
      (e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        e.stopPropagation();
        spin.turn(e.key === 'ArrowLeft' ? -KEY_TURN : KEY_TURN);
      },
      { signal: off.signal },
    );

    let last = performance.now();
    const frame = (now: number) => {
      const dt = Math.min(0.05, Math.max(0, now - last) / 1000);
      last = now;
      spin.step(dt);
      draw();
    };
    const run = () => {
      last = performance.now();
      renderer.setAnimationLoop(document.hidden ? null : frame);
    };
    document.addEventListener('visibilitychange', run, { signal: off.signal });
    undo.push(() => renderer.setAnimationLoop(null));
    run();
  };
  return { ready: start(), dispose };
}
