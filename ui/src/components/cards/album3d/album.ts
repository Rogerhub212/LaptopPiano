// The album you can turn, open and play, ported from the final design (album3d/album.js @ 15aa967).
// Loaded on demand by index.ts; sound goes out through noteOn / noteOff only.
import * as THREE from 'three';
import { albumCards, engrave, isAlbumKey, keyIndex, LOW } from './data';
import { loadEmblems } from './emblems';
import type { MountAlbumOptions, MountedAlbum } from './index';
import { buildAlbum, dropBars, loadBackFonts, TIERS, type AlbumModel } from './model';

const RAD = Math.PI / 180, OPEN_SEC = 1.45, FLIP_SEC = 1.9, LID_DEG = 98, SLOP = 6; // SLOP: px a finger may move before it counts as a drag
const mix = (a: number, b: number, t: number) => a + (b - a) * t, ease = (t: number) => t * t * t * (t * (t * 6 - 15) + 10), clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const CSS = `.alb{position:relative;overflow:hidden;background:radial-gradient(ellipse at 50% 55%,#17171a 0,#0a0a0c 55%,#060607 100%);color:#d8d4cc;font-family:Inter,"Noto Sans SC","Microsoft YaHei",sans-serif}
.alb canvas{position:absolute;inset:0;display:block;touch-action:none;cursor:grab}.alb canvas.hit{cursor:pointer}.alb canvas.drag{cursor:grabbing}
.alb-info{position:absolute;left:50%;bottom:26px;transform:translateX(-50%);display:flex;align-items:center;gap:16px;width:max-content;max-width:calc(100% - 340px);pointer-events:none;opacity:0;transition:opacity .35s;text-shadow:0 1px 6px #000}
.alb-info.on{opacity:1}.alb-info svg{flex:none;width:44px;height:44px;color:var(--c);fill:var(--c);stroke:var(--c);stroke-linecap:round;stroke-linejoin:round}
.alb-info b{display:block;font-weight:300;font-size:24px;letter-spacing:5px;color:#f2eee6}.alb-info span{display:block;font:13px/1.7 "JetBrains Mono",Consolas,"Microsoft YaHei",monospace;color:var(--c);letter-spacing:1px}
@media(max-width:1100px),(max-height:700px){.alb-info{box-sizing:border-box;padding:6px 14px;bottom:16px;border-radius:8px;background:rgba(6,6,7,.8)}}
.alb-btn,.alb-flip{position:absolute;right:24px;bottom:28px;padding:9px 20px;border:1px solid rgba(226,176,78,.45);border-radius:6px;background:rgba(12,12,14,.7);color:#e6c472;font:14px/1.4 inherit;font-family:inherit;letter-spacing:2px;cursor:pointer}.alb-flip{bottom:80px}
.alb-btn:hover,.alb-flip:hover{background:rgba(60,46,18,.6)}.alb-btn:focus-visible,.alb-flip:focus-visible{outline:2px solid #e6c472;outline-offset:3px}`;

type Pair = [number, number];
type Options = MountAlbumOptions & { onDispose: () => void };
const pad3 = (n: number) => String(n).padStart(3, '0');

/** What createAlbum returns; everything past MountedAlbum is for tools/check-album3d.mjs. */
export interface AlbumHandle extends MountedAlbum {
  /** Fixed angle and opening progress (0–1), one still frame. */
  pose(yaw: number, pitch: number, progress: number): void;
  /** Where key `i` is on screen. */
  keyAt(i: number): Pair;
  readonly model: AlbumModel;
  readonly renderer: THREE.WebGLRenderer;
}

/** `alive` turning false while loading (closed, or another scene took over) drops everything and rejects. */
export async function createAlbum(root: HTMLElement, opts: Options, alive: () => boolean): Promise<AlbumHandle> {
  const check = () => { if (!alive()) throw new Error('album closed while loading'); };
  const S = opts.strings, calm = opts.reduced, [emblems] = await Promise.all([loadEmblems(opts.locale), loadBackFonts(opts.locale)]); check();
  const cards = albumCards(opts.cards, emblems);
  const off = new AbortController(), L = { signal: off.signal };
  const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'default' });
  r.toneMapping = THREE.ACESFilmicToneMapping; r.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  let built: AlbumModel | null = null;
  try { built = await buildAlbum(r, cards, engrave, opts.cert, opts); check(); if (r.getContext().isContextLost()) throw new Error('WebGL context lost while loading'); }
  catch (e) { built?.dispose(); r.dispose(); r.forceContextLoss(); throw e; }
  const M = built;

  const ui = document.createElement('div'); ui.className = 'alb'; ui.style.cssText = 'width:100%;height:100%';
  ui.innerHTML = `<style>${CSS}</style><div class="alb-info" aria-live="polite"></div><button class="alb-btn" type="button"></button><button class="alb-flip" type="button"></button>`;
  root.append(ui); const el = r.domElement, info = ui.querySelector<HTMLElement>('.alb-info')!, btn = ui.querySelector<HTMLElement>('.alb-btn')!, flipBtn = ui.querySelector<HTMLElement>('.alb-flip')!; ui.prepend(el);
  btn.textContent = S.open; flipBtn.textContent = S.seeBack;

  // View: `stand` is upright (90) or flat (0), tilt is how far down we look; dragging only adds to yaw / pitch
  const cam = new THREE.PerspectiveCamera(28, 1, 1, 90), tilt = new THREE.Group(), turn = new THREE.Group(), stand = new THREE.Group();
  M.scene.add(tilt); tilt.add(turn); turn.add(stand); stand.add(M.book);
  let p = 0, want = 0, yaw = 22, pitch = 11, vy = 0, vp = 0, zoom = 1, home: Pair | null = null, dead = false;
  const HOME: Record<string, Pair> = { closed: [22, 11], open: [-10, -11], closedBack: [168, 4], openBack: [172, -124] };
  let spin: { t: number; a: number[]; b: number[] } | null = null, back = false; // spin: turning over; back: the back cover is what we see
  const low = () => want ? -140 : Math.min(-70, pitch); // open: can be dragged all the way under to the back cover
  // 8 corners each of base and lid set the camera distance and height every frame, so the album always fits
  const corners = [M.base, M.lid].map(g => {
    M.book.updateMatrixWorld(true); const inv = g.matrixWorld.clone().invert(), box = new THREE.Box3(), one = new THREE.Box3();
    g.traverse(o => { if (!(o instanceof THREE.Mesh) || o.material.transparent) return; for (let q: THREE.Object3D | null = o; q && q !== g; q = q.parent) if (q === M.lid) return; o.geometry.computeBoundingBox(); box.union(one.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld).applyMatrix4(inv)); });
    return { g, pts: Array.from({ length: 8 }, (_, i) => new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z)) };
  }), v3 = new THREE.Vector3();
  const place = () => {
    const e = ease(p);
    M.lid.rotation.x = -LID_DEG * RAD * e;
    stand.rotation.x = mix(90, 0, e) * RAD; turn.rotation.y = yaw * RAD; tilt.rotation.x = (mix(15, 50, e) + pitch) * RAD;
    M.book.position.set(0, -mix(.56, 2.0, e), -mix(0, -1.0, e));
    tilt.updateMatrixWorld(true);
    const t = Math.tan(14 * RAD), tx = t * cam.aspect * .93, up = t * mix(.93, .97, e), dn = t * mix(.9, .87, e); let far = 0, hi = -1e9, lo = 1e9; // open: leaves room for the caption below
    for (const c of corners) for (const q of c.pts) { v3.copy(q).applyMatrix4(c.g.matrixWorld); far = Math.max(far, Math.abs(v3.x) / tx + v3.z); hi = Math.max(hi, v3.y + v3.z * up); lo = Math.min(lo, v3.y - v3.z * dn); }
    const need = (hi - lo) / (up + dn), d = Math.max(far, need, 17), z = mix(1, zoom, e);
    cam.position.set(0, (hi - d * up + lo + d * dn) / 2 - (z - 1) * 2.1, d / z);
  };
  const fit = () => { const w = ui.clientWidth || 1, h = ui.clientHeight || 1; cam.aspect = w / h; cam.updateProjectionMatrix(); r.setSize(w, h); };
  const ro = new ResizeObserver(() => { fit(); place(); r.render(M.scene, cam); }); ro.observe(ui); fit();

  // ---- playing ----
  const K = cards.map(() => ({ held: false, hit: 0, wave: 0, until: 0 })), held = new Map<string, number>();
  let T = 0, intro = -1, hideAt = 0;
  const show = (i: number) => {
    const c = cards[i], fact = !c.owned ? S.locked.replace('{how}', () => c.how) : c.date ? S.earned.replace('{date}', () => c.date!) : ''; ui.style.setProperty('--c', c.owned ? TIERS[c.tier].css : '#8d8a84');
    info.innerHTML = `<svg viewBox="0 0 200 200">${engrave(c.svg)}</svg><div><b></b><span></span></div>`;
    info.querySelector('b')!.textContent = c.name; info.querySelector('span')!.textContent = [`${pad3(c.displayNo)} / ${pad3(cards.length)}`, fact].filter(Boolean).join(' · ');
    info.classList.add('on'); hideAt = T + 6;
  };
  const press = (i: number, vel = .8) => { if (dead || !want || !K[i] || K[i].held) return false; K[i].held = true; K[i].hit = 1; K[i].until = 0; opts.noteOn(LOW + i, vel); show(i); return true; };
  const release = (i: number) => { const k = K[i]; if (!k?.held) return; k.held = false; opts.noteOff(LOW + i); };
  const tap = (i: number) => { release(i); if (press(i)) K[i].until = T + .32; };
  const releaseAll = () => { held.clear(); K.forEach((_, i) => release(i)); };

  // ---- opening and closing ----
  const go = (to: number) => {
    if (dead || want === to) return; want = to; btn.textContent = to ? S.close : S.open; spin = null;
    vy = vp = 0; zoom = 1; home = HOME[to ? 'open' : 'closed']; yaw = ((yaw % 360) + 540) % 360 - 180; intro = -1;
    if (!to) { releaseAll(); info.classList.remove('on'); }
    if (calm) { p = to; [yaw, pitch] = home; home = null; }
  };
  btn.addEventListener('click', () => go(want ? 0 : 1), L);
  // ---- turning over: works open or closed and does not change that ----
  const side = (b: boolean) => { if (b !== back) { back = b; flipBtn.textContent = b ? S.seeFront : S.seeBack; } };
  const flip = (to = !back) => {
    if (dead) return; const h = HOME[(want ? 'open' : 'closed') + (to ? 'Back' : '')], y = h[0] + 360 * Math.round((yaw - h[0]) / 360); // the shorter way round
    home = null; vy = vp = 0; side(to);
    if (calm) { yaw = y; pitch = h[1]; zoom = 1; spin = null; } else spin = { t: 0, a: [yaw, pitch, zoom], b: [y, h[1], 1] };
  };
  flipBtn.addEventListener('click', () => flip(), L);

  // ---- mouse / touch: only a press that did not move is a click, otherwise it turns the album ----
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  const pick = (e: PointerEvent) => { const b = el.getBoundingClientRect(); ndc.set((e.clientX - b.left) / b.width * 2 - 1, 1 - (e.clientY - b.top) / b.height * 2); ray.setFromCamera(ndc, cam);
    const h = ray.intersectObject(M.book, true).find(h => !((h.object as THREE.Mesh).material as THREE.Material).transparent); if (!h) return null;
    let lid = false; for (let o: THREE.Object3D | null = h.object; o; o = o.parent) if (o === M.lid) lid = true;
    return { lid, key: lid ? -1 : (h.object.userData.key as number | undefined) ?? -1 }; };
  let drag: { id: number; x: number; y: number; sx: number; sy: number; moved: boolean; t: number } | null = null, hover: PointerEvent | null = null;
  el.addEventListener('pointerdown', e => { if (drag || e.button) return; drag = { id: e.pointerId, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, moved: false, t: 0 }; vy = vp = 0; el.setPointerCapture(e.pointerId); }, L);
  el.addEventListener('pointermove', e => {
    if (!drag) { hover = e; return; } if (e.pointerId !== drag.id) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > SLOP) { drag.moved = true; home = spin = null; el.classList.add('drag'); }
    if (drag.moved) { vy = (e.clientX - drag.x) * .32; vp = (e.clientY - drag.y) * .26; yaw += vy; pitch = clamp(pitch + vp, low(), want ? 44 : 70); drag.t = performance.now(); }
    drag.x = e.clientX; drag.y = e.clientY;
  }, L);
  el.addEventListener('pointerup', e => {
    if (!drag || e.pointerId !== drag.id) return; const d = drag; drag = null; el.classList.remove('drag');
    if (d.moved) { if (calm || performance.now() - d.t > 80) vy = vp = 0; return; }
    const h = pick(e); if (!h) return;
    if (!want) go(1); else if (h.key >= 0) { if (p === 1) tap(h.key); } else if (h.lid) go(0);
  }, L);
  el.addEventListener('pointercancel', () => { drag = null; vy = vp = 0; el.classList.remove('drag'); }, L);
  el.addEventListener('pointerleave', () => { hover = null; el.classList.remove('hit'); }, L);
  el.addEventListener('wheel', e => { if (!want) return; e.preventDefault(); zoom = clamp(zoom * Math.exp(-e.deltaY * .001), 1, 2); }, { passive: false, signal: off.signal });

  // ---- computer keyboard: capture phase, so nothing else on the page hears a key while the album is up ----
  // Esc turns back to the front, then closes the lid; with the lid closed it is left to the owner.
  const taken = new Set<string>(), CAP = { capture: true, signal: off.signal };
  addEventListener('keydown', e => {
    if (!isAlbumKey(e) || (e.key === 'Escape' && !back && !want && !taken.has(e.code))) return;
    e.stopImmediatePropagation(); taken.add(e.code);
    if (e.repeat) { if (keyIndex(e) >= 0) e.preventDefault(); return; }
    if (e.key === 'Escape') { e.preventDefault(); if (back) flip(false); else go(0); return; }
    const i = keyIndex(e); if (i < 0) return; e.preventDefault(); if (!want || p < 1 || held.has(e.code)) return;
    if (K[i].held) release(i); if (press(i)) held.set(e.code, i);
  }, CAP);
  addEventListener('keyup', e => { // a key that went down before the album opened still reaches the app
    if (taken.delete(e.code)) e.stopImmediatePropagation();
    const i = held.get(e.code); if (i === undefined) return; held.delete(e.code); if (![...held.values()].includes(i)) release(i);
  }, CAP);
  addEventListener('blur', () => { releaseAll(); taken.clear(); }, L);

  // ---- every frame ----
  const near = (a: number, b: number, dt: number, k: number) => a + (b - a) * (1 - Math.exp(-dt * k));
  const step = (dt: number) => {
    T += dt;
    if (p !== want) {
      p = want ? Math.min(1, p + dt / OPEN_SEC) : Math.max(0, p - dt / OPEN_SEC);
      if (p === 1) intro = calm ? -1 : 0;
    }
    if (!drag) {
      if (spin) { spin.t = Math.min(1, spin.t + dt / FLIP_SEC); const k = ease(spin.t), { a, b } = spin; yaw = mix(a[0], b[0], k); pitch = mix(a[1], b[1], k); zoom = mix(a[2], b[2], k); if (spin.t === 1) spin = null; }
      else if (home) { yaw = near(yaw, home[0], dt, 4.5); pitch = near(pitch, home[1], dt, 4.5); if (Math.abs(yaw - home[0]) + Math.abs(pitch - home[1]) < .02) { [yaw, pitch] = home; home = null; } }
      else { yaw += vy * dt * 60; pitch = clamp(pitch + vp * dt * 60, low(), want ? 44 : 70); const k = Math.exp(-dt * 5); vy *= k; vp *= k; }
    }
    // Opening: keys light up left to right, then the whole row once
    let all = 0; if (intro >= 0) { intro += dt; const t = intro - 36 * .05 - .35; if (t > 0) all = Math.sin(Math.min(1, t / 1.3) * Math.PI) ** 2; if (t > 1.3) intro = -1; }
    const lit = ease(clamp((p - .55) / .45, 0, 1));
    M.keys.forEach((k, i) => {
      const s = K[i]; if (s.until && T > s.until) { s.until = 0; release(i); }
      s.hit = near(s.hit, s.held ? .8 : 0, dt, s.held ? 5 : 2.6);
      const own = cards[i].owned ? 1 : 0, w = intro >= 0 ? intro - i * .05 : -1; s.wave = w > 0 ? Math.min(1, w / .12) * Math.exp(-Math.max(0, w - .12) * 2.6) : 0;
      k.down = near(k.down, s.held ? 1 : 0, dt, 32); k.mesh.rotation.x = k.down * (k.black ? .024 : .017);
      const g = Math.max(s.hit, s.wave * .8 * own, all * .6 * own); k.u.glow.value = g * lit; k.u.idle.value = lit * own;
      M.beams[i].u.i.value = (M.beams[i].rest * (intro >= 0 ? .35 + .65 * clamp((intro - i * .05) * 3, 0, 1) : 1) + g * (own ? .8 : .3)) * lit;
    });
    for (const k of M.cover) k.u.glow.value = 0;
    if (p < 1 || Math.abs(yaw) > 60) dropBars(M, dt, calm);
    if (hideAt && T > hideAt && !K.some(k => k.held)) { hideAt = 0; info.classList.remove('on'); }
    if (hover && !drag) { const h = pick(hover); el.classList.toggle('hit', !!h && (!want || h.lid || h.key >= 0)); hover = null; }
    place();
    if (!spin) { const f = M.book.matrixWorld.elements[6]; if (Math.abs(f) > .08) side(f < 0); } // dragged to the other side: the button follows
  };
  let last = 0;
  const frame = (n: number) => { const dt = Math.min(.05, Math.max(0, (n - last) / 1000)); last = n; step(dt); r.render(M.scene, cam); };
  const run = () => { last = performance.now(); r.setAnimationLoop(document.hidden ? null : frame); };
  document.addEventListener('visibilitychange', () => { if (document.hidden) { releaseAll(); taken.clear(); } run(); }, L);
  el.addEventListener('webglcontextlost', () => opts.onLost(), L);
  step(0); run();

  return {
    open: () => go(1), close: () => go(0), flip, get isOpen() { return want === 1; }, get isBack() { return back; }, releaseAll,
    dispose() {
      if (dead) return; releaseAll(); dead = true; r.setAnimationLoop(null); off.abort(); ro.disconnect();
      M.dispose(); r.dispose(); r.forceContextLoss(); ui.remove(); opts.onDispose();
    },
    pose(y, pi, prog) {
      yaw = y; pitch = pi; home = spin = null; vy = vp = 0; p = prog; want = prog > 0 ? 1 : 0; intro = -1; btn.textContent = want ? S.close : S.open;
      r.setAnimationLoop(null); step(0); r.render(M.scene, cam);
    },
    keyAt(i) { const b = el.getBoundingClientRect(), k = M.keys[i], v = k.mesh.localToWorld(new THREE.Vector3(0, 0, k.black ? 1.6 : 3.4)).project(cam); return [b.left + (v.x + 1) / 2 * b.width, b.top + (1 - v.y) / 2 * b.height]; },
    model: M, renderer: r,
  };
}
