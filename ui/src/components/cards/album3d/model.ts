// Geometry and materials of the album, ported from the final design (album3d/model.js @ 15aa967)
// and kept line for line where possible. Everything is built in code, there is no model file.
// Axes: the album lies flat, +Y is the cover, +Z the player's side, the hinge is at -Z; 10 units wide.
import * as THREE from 'three';
import type { Locale } from '../../../i18n';
import type { CardTier } from '../../../types/cards';
import { isBlack, type AlbumKeyCard } from './data';
import type { AlbumStrings } from './strings';

type Draw = (x: CanvasRenderingContext2D, w: number, h: number) => void;
type Hole = [number, number, number, number, number];
interface SlabOptions { r?: number; bev?: number; hole?: Hole; seg?: number }
type Uniforms = Record<string, THREE.IUniform>;
export interface AlbumKey { mesh: THREE.Mesh; u: Uniforms; black: boolean; x: number; down: number }
export interface AlbumBar { i: number; len: number; y: number; n: number; mesh: THREE.Mesh; u: Uniforms; halo: Uniforms; fade: number; touch: number; speed: number }
export interface AlbumModel {
  scene: THREE.Scene; book: THREE.Group; base: THREE.Group; lid: THREE.Group; keys: AlbumKey[]; cover: AlbumKey[];
  beams: { u: Uniforms; rest: number }[]; bars: AlbumBar[]; lamp: THREE.PointLight; dispose: () => void;
}

export const W = 10, H = 5.8, SEAM = .81;   // SEAM: where lid and base meet, also the hinge height
const LID_IN = .22, LID_TOP = .32, IN = .1; // lid hollow depth, lid thickness, page inset
const KEY_BACK = -1.42, KEY_FRONT = 2.52, KEY_TOP = .88, BLK_TOP = 1.0, BLK_LEN = 2.45;
const PITCH = 9.36 / 21, BLK_W = .3;
const COV = 9.66 / 21, COV_Z = 4.22, COV_LEN = 1.36; // relief keys on the cover (lid space, z from the hinge)
export const TIERS: Record<CardTier, { metal: number; dark: number; glow: number; css: string }> = {
  bronze: { metal: 0x866150, dark: 0x4c352b, glow: 0xff9a62, css: '#e0a27a' },
  silver: { metal: 0x94969b, dark: 0x4e5055, glow: 0xced4e0, css: '#e3e7ee' },
  gold: { metal: 0xd0a55c, dark: 0x6e5229, glow: 0xffc766, css: '#f0cf7c' },
  prism: { metal: 0xe6e6ee, dark: 0xb4b4c4, glow: 0xb7a6ff, css: '#cfc6ff' },
};
const PRISM = 'vec3 prism(float t){return .5+.5*cos(6.2832*(t+vec3(.0,.33,.67)));}\n';

// Prism key colours: violet, blue, cyan, green, yellow, pink, in a loop
const IRID = `const vec3 IR[6]=vec3[6](vec3(.32,.11,.74),vec3(.13,.22,.84),vec3(.08,.50,.74),vec3(.17,.58,.42),vec3(.82,.52,.20),vec3(.78,.17,.50));
vec3 irid(float t){t=fract(t)*6.;int i=int(t);t=fract(t);return mix(IR[i%6],IR[(i+1)%6],smoothstep(0.,1.,t));}\n`;

// ---- geometry helpers ----
function outline<P extends THREE.Path>(P: P, x0: number, z0: number, x1: number, z1: number, r: number | number[]): P { // r: [back left, back right, front right, front left]; shape y points at the hinge
  const [a, b, c, d] = Array.isArray(r) ? r : [r, r, r, r], t = -z0, u = -z1;
  P.moveTo(x0 + a, t); P.lineTo(x1 - b, t); P.quadraticCurveTo(x1, t, x1, t - b);
  P.lineTo(x1, u + c); P.quadraticCurveTo(x1, u, x1 - c, u); P.lineTo(x0 + d, u); P.quadraticCurveTo(x0, u, x0, u + d);
  P.lineTo(x0, t - a); P.quadraticCurveTo(x0, t, x0 + a, t); return P;
}
function slab(x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, { r = 0, bev = 0, hole, seg = 2 }: SlabOptions = {}): THREE.BufferGeometry {
  const S = outline(new THREE.Shape(), x0 + bev, z0 + bev, x1 - bev, z1 - bev, r);
  if (hole) S.holes.push(outline(new THREE.Path(), hole[0] - bev, hole[1] - bev, hole[2] + bev, hole[3] + bev, hole[4]));
  const g = new THREE.ExtrudeGeometry(S, { depth: y1 - y0 - 2 * bev, bevelEnabled: bev > 0, bevelSize: bev, bevelThickness: bev, bevelSegments: seg, curveSegments: 10 });
  g.rotateX(-Math.PI / 2); g.translate(0, y0 + bev, 0); return planar(g);
}
// Map by facing: brushing runs along u, same density everywhere
function planar(g: THREE.BufferGeometry, k = .25, along = false): THREE.BufferGeometry {
  const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const X = Math.abs(n.getX(i)), Y = Math.abs(n.getY(i)), Z = Math.abs(n.getZ(i)), x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    if (Y >= X && Y >= Z) { if (along) uv.setXY(i, z * k, x * k); else uv.setXY(i, x * k, z * k); }
    else if (X > Z) uv.setXY(i, z * k, y * k); else uv.setXY(i, x * k, y * k);
  }
  return g;
}
const rim = (x0: number, z0: number, x1: number, z1: number, r: number, y0: number, y1: number, w = .022) => slab(x0, z0, x1, z1, y0, y1, { r, hole: [x0 + w, z0 + w, x1 - w, z1 - w, r - w * .6] });
// A key: origin at the centre of the back top edge, z forward, top at y=0; black keys taper up and slope at the front
function keyGeo(w: number, len: number, h: number, bev: number, taper = 0): THREE.BufferGeometry {
  const g = slab(-w / 2, 0, w / 2, len, -h, 0, { r: .022, bev });
  if (taper) {
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const t = 1 + p.getY(i) / h; p.setX(i, p.getX(i) * (1 - .2 * t)); if (p.getZ(i) > len * .6) p.setZ(i, p.getZ(i) - taper * t); }
    g.computeVertexNormals();
  }
  return planar(g, .4, true);
}
const canvas = (w: number, h: number, f: Draw): HTMLCanvasElement => { const c = document.createElement('canvas'); c.width = w; c.height = h; f(c.getContext('2d')!, w, h); return c; };
const rnd = (s: number) => () => (s = (s * 16807) % 2147483647) / 2147483647;

// Back cover fonts: subsets of just the thanks text (fonts/README.md); change the text and fonts/subset.py must run again
type BackFont = [name: string, weight: string, style: string, url: string];
const BACK_FONTS: Record<Locale, BackFont[]> = {
  zh: [['AlbumSong', '200', 'normal', new URL('./fonts/noto-serif-sc-200.woff2', import.meta.url).href], ['AlbumSong', '300', 'normal', new URL('./fonts/noto-serif-sc-300.woff2', import.meta.url).href], ['AlbumLatin', '300', 'normal', new URL('./fonts/cormorant-300.woff2', import.meta.url).href]],
  en: [['AlbumLatin', '300', 'italic', new URL('./fonts/cormorant-300i.woff2', import.meta.url).href], ['AlbumLatin', '400', 'italic', new URL('./fonts/cormorant-400i.woff2', import.meta.url).href]],
};
const fontJobs = new Map<string, Promise<void>>(); // each font loads once; a failed one is tried again next time
const loadFont = ([name, weight, style, url]: BackFont): Promise<void> => {
  let job = fontJobs.get(url);
  if (!job) {
    // fetched here and not by FontFace, so that a stuck request is really cancelled after 4 s
    job = fetch(url, { signal: AbortSignal.timeout(4000) })
      .then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.arrayBuffer(); })
      .then(data => new FontFace(name, data, { weight, style }).load())
      .then(f => { document.fonts.add(f); }).catch(e => { fontJobs.delete(url); console.warn('album font skipped, using a system font:', e); });
    fontJobs.set(url, job);
  }
  return job;
};
/** Await this before buildAlbum, and before taking a WebGL context: it can take 4 s. Never rejects; without the fonts the text is drawn in a system font. */
export const loadBackFonts = async (locale: Locale): Promise<void> => { await Promise.all(BACK_FONTS[locale].map(loadFont)); };

// Signature image to an engraving mask: alpha for transparent images, darkness for ink on white; margins are cropped
async function signMask(src: string): Promise<HTMLCanvasElement> {
  const im = new Image(); im.crossOrigin = 'anonymous'; im.src = src; await im.decode();
  const k = Math.min(1, 1400 / Math.max(im.naturalWidth, im.naturalHeight)), w = Math.round(im.naturalWidth * k), h = Math.round(im.naturalHeight * k);
  if (!w || !h) throw new Error('image has no size');
  const c = canvas(w, h, x => x.drawImage(im, 0, 0, w, h)), x = c.getContext('2d')!, d = x.getImageData(0, 0, w, h), a = d.data;
  let clear = 0; for (let i = 3; i < a.length; i += 4) if (a[i] < 128) clear++;
  const cut = clear > w * h * .05; let l = w, t = h, r = -1, b = -1;
  for (let i = 0; i < a.length; i += 4) {
    const v = cut ? a[i + 3] : clamp01((225 - (a[i] * .3 + a[i + 1] * .59 + a[i + 2] * .11)) / 130) * 255, q = i / 4, X = q % w, Y = (q - X) / w;
    a[i] = a[i + 1] = a[i + 2] = v; a[i + 3] = 255; if (v > 40) { l = Math.min(l, X); r = Math.max(r, X); t = Math.min(t, Y); b = Math.max(b, Y); }
  }
  if (r < 0) throw new Error('image is empty');
  x.putImageData(d, 0, 0); return canvas(r - l + 9, b - t + 9, (y, W, H) => { y.fillStyle = '#000'; y.fillRect(0, 0, W, H); y.drawImage(c, 4 - l, 4 - t); });
}
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Key positions, shared by the keyboard and the cover relief: x is the key centre, 0 = middle of the row. */
export function layout(step: number): { black: boolean; x: number }[] {
  let w = 0; return Array.from({ length: 36 }, (_, i) => ({ black: isBlack(i), x: (isBlack(i) ? w : ++w - .5) * step - step * 10.5 }));
}

export async function buildAlbum(
  r: THREE.WebGLRenderer, cards: AlbumKeyCard[], engrave: (svg: string) => string, cert: { date?: string },
  { locale, strings, sign }: { locale: Locale; strings: AlbumStrings; sign?: string },
): Promise<AlbumModel> {
  const textures: THREE.Texture[] = [], aniso = Math.min(8, r.capabilities.getMaxAnisotropy());
  const tex = (c: HTMLCanvasElement, srgb = false, rep = false) => { const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; if (rep) t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso; textures.push(t); return t; };
  // Brushed metal: horizontal hairlines only
  const brush = tex(canvas(1024, 1024, (x, w, h) => {
    const R = rnd(77); x.fillStyle = '#b4b4b4'; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 9000; i++) { const v = R() < .5 ? 0 : 255, l = 120 + R() * 700, px = R() * w, py = Math.floor(R() * h); x.fillStyle = `rgba(${v},${v},${v},${.015 + R() * .035})`; x.fillRect(px, py, l, 1); x.fillRect(px - w, py, l, 1); }
  }), false, true);
  const fine = tex(canvas(1024, 1024, (x, w, h) => {
    const R = rnd(31); x.fillStyle = '#d8d8d8'; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 9000; i++) { const v = R() < .5 ? 0 : 255, l = 200 + R() * 800, px = R() * w, py = Math.floor(R() * h); x.fillStyle = `rgba(${v},${v},${v},${.01 + R() * .03})`; x.fillRect(px, py, l, 1); x.fillRect(px - w, py, l, 1); }
  }), false, true);
  const pages = tex(canvas(64, 512, (x, w, h) => { // fore edge: layers of paper
    const R = rnd(5); for (let y = 0; y < h; y += 4) { const v = 185 + R() * 70; x.fillStyle = `rgb(${v},${v * .97},${v * .9})`; x.fillRect(0, y, w, 4); x.fillStyle = `rgba(40,28,10,${.15 + R() * .3})`; x.fillRect(0, y, w, 1); }
  }), true, true);
  // All 36 emblems in one atlas
  const C = 256, imgs = await Promise.all(cards.map(c => new Promise<HTMLImageElement>((ok, no) => {
    const im = new Image(); im.onload = () => ok(im); im.onerror = () => no(new Error(`emblem ${c.displayNo} did not draw`));
    im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${C}" height="${C}" viewBox="0 0 200 200" fill="#fff" stroke="#fff" color="#fff" stroke-linecap="round" stroke-linejoin="round">${engrave(c.svg)}</svg>`);
  })));
  const atlas = tex(canvas(C * 6, C * 6, x => { x.fillStyle = '#000'; x.fillRect(0, 0, C * 6, C * 6); imgs.forEach((im, i) => x.drawImage(im, (i % 6) * C + 14, Math.floor(i / 6) * C + 14, C - 28, C - 28)); }), false, false);

  // ---- studio light ----
  const scene = new THREE.Scene(), st = new THREE.Scene(); st.background = new THREE.Color(0x0b0b0d);
  // Soft box: el counts from straight ahead up to overhead, az is left/right, w and h are its spread; edges fade so no hard line slides over the metal
  const box = (el: number, az: number, w: number, h: number, c: number, k: number) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w / 6, h / 6), new THREE.ShaderMaterial({ side: 2, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { c: { value: new THREE.Color(c).multiplyScalar(k) } },
    vertexShader: 'varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'uniform vec3 c;varying vec2 v;void main(){vec2 e=smoothstep(vec2(0.),vec2(.38),.5-abs(v-.5));gl_FragColor=vec4(c*e.x*e.y,1.);}' }));
    const E = el * Math.PI / 180, A = az * Math.PI / 180; m.position.set(Math.sin(A) * 10, Math.sin(E) * Math.cos(A) * 10, Math.cos(E) * Math.cos(A) * 10); m.lookAt(0, 0, 0); st.add(m); };
  box(88, -8, 200, 30, 0xfff6ea, 2.5); box(126, 20, 200, 20, 0xf2f4ff, 1.8); box(58, -10, 200, 16, 0xfff0dc, 1.6); // three overhead, for the keys
  box(20, -58, 26, 150, 0xe6ecff, 4); box(15, 62, 20, 150, 0xffe8cc, 4.5);                                        // two upright ones for edges and spine
  box(6, 0, 170, 40, 0xfff3e4, .7); box(-50, 40, 90, 44, 0xfff1e0, 1.9); box(-46, -40, 60, 50, 0xeef0ff, 1.5); box(-84, 0, 240, 40, 0xfff1de, 1.3); // front and below: the closed cover, key fronts and fore edge
  const pm = new THREE.PMREMGenerator(r), env = pm.fromScene(st, .03, .1, 50); pm.dispose();
  st.traverse(o => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); o.material.dispose(); } });
  scene.environment = env.texture;
  const lamp = new THREE.PointLight(0xfff0dc, 26, 60); lamp.position.set(-3, 6, 9); scene.add(lamp);

  // ---- materials ----
  const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ metalness: 1, ...o });
  const black = std({ color: 0x26262a, roughness: .52, roughnessMap: brush, map: brush });
  const inner = std({ color: 0x0c0c0e, roughness: .75, metalness: .6 });
  const goldLine = std({ color: 0xe3b866, roughness: .3, emissive: 0x7a5a24, emissiveIntensity: .4 });
  const paper = std({ color: 0xeccf96, roughness: .38, map: pages, emissive: 0x6e5a34, emissiveMap: pages, emissiveIntensity: .4 });
  const well = std({ color: 0x030303, roughness: 1, metalness: 0 });

  const book = new THREE.Group(), base = new THREE.Group(), lid = new THREE.Group(); scene.add(book); book.add(base, lid);
  lid.position.set(0, SEAM, -H / 2);
  const put = (p: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material | THREE.Material[], x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); p.add(o); return o; };
  const x0 = -W / 2, x1 = W / 2, z0 = -H / 2, z1 = H / 2;

  // ---- base ----
  put(base, slab(x0, z0, x1, z1, 0, .14, { r: .22, bev: .025 }), black);
  put(base, rim(x0 + .1, z0 + .1, x1 - .1, z1 - .1, .16, -.004, .004), goldLine);           // gold line on the back
  const wl: Hole = [x0 + .3, z0 + .3, x1 - .3, z1 - .3, .06];
  { const g = slab(x0 + IN, z0 + IN, x1 - IN, z1 - IN, .14, .74, { r: .14, hole: wl }), p = g.attributes.position, uv = g.attributes.uv; // gilded fore edge
    for (let i = 0; i < p.count; i++) uv.setXY(i, uv.getX(i), (p.getY(i) - .14) / .6 * .5); put(base, g, paper); }
  put(base, slab(x0 + .05, z0 + .05, x1 - .05, z1 - .05, .74, .8, { r: .18, bev: .012, hole: wl }), black);
  put(base, rim(x0 + .13, z0 + .13, x1 - .13, z1 - .13, .13, .798, .804), goldLine);
  put(base, new THREE.PlaneGeometry(W - .6, H - .6).rotateX(-Math.PI / 2), well, 0, .16, 0);
  { // spine on the left: rounded, covers the fore edge
    const S = new THREE.Shape(); S.moveTo(.22, .1); S.lineTo(.08, .1); S.quadraticCurveTo(-.05, .44, .08, .78); S.lineTo(.22, .78); S.closePath();
    const g = new THREE.ExtrudeGeometry(S, { depth: H - .36, bevelEnabled: false, curveSegments: 16 }); put(base, planar(g), black, x0, 0, z0 + .18); }
  put(base, slab(x0 + .3, z0 + .3, x1 - .3, KEY_BACK - .03, .3, .9, { bev: .015 }), black);   // rail behind the keyboard
  put(base, new THREE.BoxGeometry(W - .7, .012, .02), goldLine, 0, .9, KEY_BACK - .1);
  const label = (s: string, w: number, h: number, px: number, f: Draw): [THREE.PlaneGeometry, THREE.MeshStandardMaterial] => { const m = new THREE.MeshStandardMaterial({ map: tex(canvas(w * px, h * px, x => { x.textAlign = 'center'; x.textBaseline = 'middle'; f(x, w * px, h * px); }), true), transparent: true, metalness: .5, roughness: .45, emissive: 0xffffff, emissiveIntensity: .35, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }); m.emissiveMap = m.map; m.name = s; return [new THREE.PlaneGeometry(w, h), m]; };
  const word: Draw = (x, w, h) => { x.font = `300 ${h * .5}px Inter,"Segoe UI",sans-serif`; x.letterSpacing = h * .32 + 'px'; x.fillStyle = '#d9b060'; x.fillText(strings.wordmark, w / 2 + h * .16, h / 2); };
  { const [g, m] = label('word', 3.6, .36, 220, word); put(base, g.rotateX(-Math.PI / 2), m, 0, .903, (z0 + .3 + KEY_BACK) / 2); }

  // ---- back cover: thanks at top left, small wordmark at bottom left, signature at bottom right ----
  // Its own brushed black layer with a little light of its own, so it is never a black slab when backlit
  put(base, planar(new THREE.ShapeGeometry(outline(new THREE.Shape(), x0 + .03, z0 + .03, x1 - .03, z1 - .03, .2), 10).rotateX(Math.PI / 2)), std({ color: 0x3c3c42, roughness: .6, map: brush, roughnessMap: brush, emissive: 0x17171b, emissiveMap: brush, emissiveIntensity: .8 }), 0, -.002, 0).name = 'backplate';
  const cutGold = (c: HTMLCanvasElement) => { const m = std({ color: 0xe3b866, roughness: .34, emissive: 0xa87c36, emissiveIntensity: .75, alphaMap: tex(c), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }); return m; };
  // u, v: position as seen facing the back (right and up positive, 0 = centre), mirrored against the cover
  const back = (g: THREE.BufferGeometry, m: THREE.Material, u: number, v: number) => { const o = put(base, g.rotateX(Math.PI / 2).rotateY(Math.PI), m, -u, -.003, -v); o.name = 'back'; return o; };
  { const FAT = .004; // body strokes are thickened by this much in total, so thin ones survive slanted views and small windows; the title is not
    const bw = 8.4, bh = 4.8, px = 250, SYS = '"Segoe UI",Inter,"Microsoft YaHei","PingFang SC","Noto Sans SC",sans-serif';
    back(new THREE.PlaneGeometry(bw, bh), cutGold(canvas(bw * px, bh * px, (x, w, h) => {
      x.fillStyle = '#000'; x.fillRect(0, 0, w, h); x.fillStyle = x.strokeStyle = '#fff'; x.lineJoin = 'round'; x.textBaseline = 'alphabetic';
      // y baseline, size, sp letter spacing (in sizes), fat stroke width (album units); too wide: shrink the whole line
      const line = (s: string, y: number, size: number, sp: number, wt: number, fat: number, css = '') => {
        const run = (k: number, draw = false) => { let at = 4;
          for (const t of css ? [s] : s.match(/[，。]|[^\x00-\x7f，。]+|[\x00-\x7f]+/g) ?? []) { // Chinese line: thin serif, LaptopPiano in Cormorant, punctuation smaller and pulled in
            const dot = /[，。]/.test(t), e = size * px * k * (dot ? .8 : 1);
            x.font = css ? `${css} ${wt} ${e}px AlbumLatin,${SYS}` : /[\x00-\x7f]/.test(t) ? `300 ${e}px AlbumLatin,${SYS}` : `${dot ? 300 : wt} ${e}px AlbumSong,${SYS}`;
            x.letterSpacing = sp * size * px * k + 'px';
            if (draw) { x.fillText(t, at, y * px); if (fat) { x.lineWidth = fat * px; x.strokeText(t, at, y * px); } }
            at += x.measureText(t).width - (dot ? .25 * e : 0);
          } return at; };
        const n = run(1); run(n > w - 8 ? (w - 8) / n : 1, true); };
      const [a, b, c] = strings.thanks;
      if (locale !== 'en') { line(a, 1.02, .63, .113, 200, 0); line(b, 2.02, .29, .143, 300, FAT); line(c, 2.59, .29, .143, 300, FAT); }
      else { line(a, .91, .64, 0, 300, 0, 'italic'); line(b, 2.04, .352, .015, 400, FAT, 'italic'); line(c, 2.6, .352, .015, 400, FAT, 'italic'); }
      x.font = `300 ${.13 * px}px ${SYS}`; x.letterSpacing = .6 * .13 * px + 'px'; x.fillText(strings.wordmark, 4, 4.7 * px);
    })), 0, 0); }
  if (sign) try { // no image: nothing there; a broken image never breaks the album
    const c = await signMask(sign), k = Math.min(2.2 / c.width, 1.53 / c.height), sw = c.width * k, sh = c.height * k;
    back(new THREE.PlaneGeometry(sw, sh), cutGold(c), 4.35 - sw / 2, -2.42 + sh / 2).name = 'sign';
  } catch (e) { console.warn('album signature skipped:', e); }

  // ---- lid (z from the hinge) ----
  put(lid, slab(x0, 0, x1, H, 0, LID_IN, { r: .22, hole: [x0 + .16, .16, x1 - .16, H - .16, .12] }), black);
  put(lid, slab(x0, 0, x1, H, LID_IN, .27, { r: .22 }), [inner, black]);
  const gx = x0 + .17 + COV * 3;                                                          // spine groove, right between the E and F keys
  put(lid, slab(x0, 0, x1, H, .27, LID_TOP, { r: .2, bev: .022, seg: 3, hole: [gx - .025, .1, gx + .025, H - .1, .02] }), black); // stops short of the edge, or it reads as a notch from the side
  put(lid, rim(x0 + .07, .07, x1 - .07, H - .07, .17, LID_TOP - .002, LID_TOP + .006), goldLine);
  put(lid, rim(x0 + .09, .09, x1 - .09, H - .09, .15, -.005, .003), goldLine);
  // Hinge: one thick part each side, dark ends so they do not glint
  for (const s of [-1, 1]) { put(base, new THREE.CylinderGeometry(.075, .075, .9, 24).rotateZ(Math.PI / 2), [black, inner, inner], s * 4.1, SEAM, z0); put(base, new THREE.BoxGeometry(.8, .1, .16), black, s * 4.1, SEAM - .06, z0 + .07); }

  // ---- keys ----
  const keyMat = (tier: CardTier, dark: boolean, i: number, cover: boolean) => {
    const T = TIERS[tier], m = std({ color: cover && dark ? 0x141416 : dark ? T.dark : T.metal, roughness: tier === 'prism' ? .14 : dark ? .36 : .4, ...(tier === 'prism' ? {} : { roughnessMap: fine, map: fine }) }); // prism is glass, not brushed
    const u: Uniforms = m.userData.u = { own: { value: cards[i].owned ? 1 : 0 }, gC: { value: new THREE.Color(T.glow) }, glow: { value: 0 }, idle: { value: cover ? 0 : 1 }, atlas: { value: atlas }, cell: { value: new THREE.Vector2(i % 6, Math.floor(i / 6)) },
      gl: { value: cover ? new THREE.Vector3(0, 0, 0) : dark ? new THREE.Vector3(BLK_LEN - .37, .27, 1) : new THREE.Vector3(KEY_FRONT - KEY_BACK - .5, .41, 0) },
      ink: { value: new THREE.Color(T.css).multiplyScalar(1.25) }, pr: { value: tier === 'prism' && !(cover && dark) ? 1 : 0 }, len: { value: cover ? COV_LEN : dark ? BLK_LEN : KEY_FRONT - KEY_BACK }, cov: { value: cover ? 1 : 0 }, ox: { value: 0 }, hw: { value: 1 }, dk: { value: dark ? 1 : 0 }, bz: { value: cover ? .34 : tier === 'silver' ? .95 : .5 } };
    m.onBeforeCompile = s => {
      Object.assign(s.uniforms, u);
      s.vertexShader = 'attribute vec3 nb;varying vec3 kP,kN,kB,kX,kZ;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nkP=position;kN=normal;kB=nb;kX=normalMatrix*vec3(1.,0.,0.);kZ=normalMatrix*vec3(0.,0.,1.);');
      s.fragmentShader = 'uniform vec3 gC,ink,gl;uniform float own,glow,idle,pr,len,cov,ox,hw,dk,bz;uniform vec2 cell;uniform sampler2D atlas;varying vec3 kP,kN,kB,kX,kZ;\n' + PRISM + IRID + s.fragmentShader
        .replace('#include <color_fragment>', `#include <color_fragment>
          vec3 eye=normalize(vViewPosition);
          vec3 ex=normalize(kX),ez=normalize(kZ),pc=vec3(1.);
          if(pr>.5){ // two slanted colour bands, one on the surface and one inside the glass, shifted by the view
            vec2 vt=vec2(dot(eye,ex),dot(eye,ez)),dp=vt/max(dot(eye,normalize(cross(ez,ex))),.4)*.16;
            float cy=(cov>.5?.95:dk>.5?1.15:1.5)/len,fz=smoothstep(.6,.9,kN.z),vw=vt.x*1.2+vt.y+ox*.31;
            vec2 p=vec2(kP.x/hw,kP.z*cy),q=vec2((kP.x-dp.x)/hw,(kP.z-dp.y)*cy);
            float f1=p.y+p.x*.17+sin(p.y*7.+p.x*1.3+ox)*.07+sin(p.x*2.1-p.y*4.+ox*3.)*.05+vw+fz*(.35-kP.y*1.6);
            float f2=q.y*1.2-q.x*.13+sin(q.y*5.-q.x*1.7+ox*2.)*.09+vw*1.35+.2+fz*(.2-kP.y*2.4);
            pc=mix(irid(f1),irid(f2),.28+.14*sin(p.y*9.+p.x*2.+vw*4.));
          }
`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          { // slight crown plus the brushing, so light slides over each key
            float g=0.;
            #ifdef USE_ROUGHNESSMAP
            g=texture2D(roughnessMap,vRoughnessMapUv).g-.84;
            #endif
            float t=smoothstep(.6,.95,kN.y),c=kP.z/len-.5;
            normal=normalize(normal+kX*(t*(kP.x/hw*.05+(kP.x+ox)*.012)+g*.55*(1.-pr))+kZ*t*c*bz);
          }`)
        .replace('#include <opaque_fragment>', `
          float top=smoothstep(.6,.95,kN.y),fr=smoothstep(.6,.9,kN.z);
          float ao=mix(.12,1.,smoothstep(cov>.5?-.09:-.42,0.,kP.y));
          vec2 a=vec2(max(kP.x-kB.x,0.),max(kP.z-kB.z,0.)),b=vec2(max(kB.y-kP.x,0.),max(kP.z-kB.z,0.));
          float s=cov>.5?.035:.055;ao*=1.-.72*top*max(exp(-length(a)/s),exp(-length(b)/s));
          if(cov<.5)ao*=mix(.62,1.12,smoothstep(0.,1.,kP.z/len));
          outgoingLight*=ao;
          if(pr>.5){ // glass: tinted body, some reflection, a bright rim, clean bevels
            float dx=hw-abs(kP.x),bv=smoothstep(.12,.45,kN.y)*(1.-smoothstep(.85,.99,kN.y)),dz=len-kP.z,sc=cov>.5?.5:1.,thin=1.-.6*smoothstep(.12,.6,fwidth(kN.y)); // fade bevels thinner than a pixel, no shimmer
            float rim=max(exp(-dx/(.035*sc)),exp(-max(dz,0.)/(.05*sc)))*top,fv=pow(1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.),3.),sd=(1.-top)*(1.-fr)*(1.-bv);
            vec3 lt=mix(pc,vec3(.80,.88,1.),.55);
            outgoingLight=pc*mix(1.,ao,.6)*(.84-.28*sd)*(cov>.5?.70:mix(.68,1.,smoothstep(0.,.8,kP.z/len)))+outgoingLight/max(ao,.1)*mix(.3,1.,ao)*.10+lt*(rim*(cov>.5?.26:.42)*mix(.5,1.,thin)+fv*.15)*mix(.4,1.,ao);
            if(cov<.5)outgoingLight=mix(outgoingLight,pc*(.45+.75*smoothstep(-.05,-.34,kP.y))+lt*exp(-dx/.03)*.45,fr); // front: darker on top, lit edges show the thickness
            outgoingLight=mix(outgoingLight,mix(lt,vec3(.9,.95,1.),.45)*(cov>.5?.95:1.08)*mix(.55,1.,ao),bv*.85*thin);
          }else
          { // bevel highlights follow the light instead of a fixed outline
            float dx=hw-abs(kP.x),px=max(fwidth(kP.x),.0001),wd=max(.012,px*.9),bv=smoothstep(.2,.36,kN.y)*(1.-smoothstep(.93,.99,kN.y));
            float e=bv+(1.-smoothstep(0.,wd,dx))*fr;
            float side=(1.-top)*(1.-fr)*(1.-bv);outgoingLight*=1.-.7*side*(1.-smoothstep(0.,.03,-kP.y));
            outgoingLight+=mix(diffuseColor.rgb,vec3(1.,.95,.88),.12)*min(e,1.)*(.35+.65*smoothstep(0.,.9,kP.z/len))*mix(1.1,.7,dk)*mix(.35,1.,ao);
            outgoingLight*=1.+fr*(cov>.5?.2:1.7);
          }
          vec3 gc=pr>.5?mix(gC,pc,.65):gC;float lit=gl.z*(1.-pr); // prism black keys are bright, their emblem is dark
          if(gl.y>0.){vec2 q=vec2(kP.x,kP.z-gl.x)/gl.y+.5;
            if(q.x>0.&&q.x<1.&&q.y>0.&&q.y<1.){vec2 c=(cell+q)/6.;c.y=1.-c.y;vec2 e=vec2(0.,.0035);
              float k=texture2D(atlas,c).r*top,l=texture2D(atlas,c+e).r*top;
              outgoingLight+=lit>.5?vec3(0.):outgoingLight*max(l-k,0.)*.7;
              outgoingLight=mix(outgoingLight,lit>.5?ink*(.8+glow*.35):outgoingLight*.07,k);}}
          if(own<.5){outgoingLight=mix(vec3(dot(outgoingLight,vec3(.3,.59,.11))),outgoingLight,.2)*.2;gc*=.35;} // not earned yet: dark, still lights a little when played
          if(cov>.5)outgoingLight+=gc*glow*exp(-kP.z*2.2)*(gc.b>.6?.05:.12)*(.4+.6*top);
          else outgoingLight+=gc*((idle*.10+glow*.32)*fr*smoothstep(-.45,-.05,kP.y)+glow*top*(.05+.22*pow(clamp(kP.z/len,0.,1.),2.)));
          #include <opaque_fragment>`);
    };
    m.customProgramCacheKey = () => 'album-key'; return m;
  };
  const bank = (parent: THREE.Object3D, step: number, cover: boolean): AlbumKey[] => {
    const L = layout(step), wl = cover ? COV_LEN : KEY_FRONT - KEY_BACK, bl = cover ? .84 : BLK_LEN, bw = cover ? .22 : BLK_W, blk = keyGeo(bw, bl, cover ? .11 : .5, cover ? .012 : .02, cover ? .05 : .13);
    const tag = (g: THREE.BufferGeometry, a: number, b: number) => { const n = g.attributes.position.count, v = new Float32Array(n * 3); for (let i = 0; i < n; i++) v.set([a, b, bl], i * 3); g.setAttribute('nb', new THREE.BufferAttribute(v, 3)); return g; };
    tag(blk, -99, 99);
    return L.map((k, i) => {
      // Edges of the neighbouring black keys, for their contact shadow on the white key
      const l = k.black || !L[i - 1]?.black ? -99 : L[i - 1].x + bw / 2 - k.x, rr = k.black || !L[i + 1]?.black ? 99 : L[i + 1].x - bw / 2 - k.x;
      const g = k.black ? blk : tag(keyGeo(step - (cover ? .014 : .022), wl, cover ? .05 : .5, cover ? .01 : .02), l, rr), m = keyMat(cards[i].tier, k.black, i, cover);
      if (!k.black) { const nb = g.attributes.nb; for (let j = 0; j < nb.count; j++) { if (l < -9) nb.setX(j, -99); if (rr > 9) nb.setY(j, 99); } }
      m.userData.u.ox.value = k.x; g.computeBoundingBox(); m.userData.u.hw.value = g.boundingBox!.max.x;
      const o = cover ? put(parent, g, m, k.x, LID_TOP + (k.black ? .11 : .05), COV_Z) : put(parent, g, m, k.x, k.black ? BLK_TOP : KEY_TOP, KEY_BACK);
      o.userData.key = i; return { mesh: o, u: m.userData.u, black: k.black, x: k.x, down: 0 };
    });
  };
  const keys = bank(base, PITCH, false), cover = bank(lid, COV, true);

  // ---- light ----
  const lightMat = (tier: CardTier, frag: string, extra?: Uniforms) => new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, // adds light only, leaves canvas alpha alone
     uniforms: { c: { value: new THREE.Color(TIERS[tier].glow) }, i: { value: 0 }, pr: { value: tier === 'prism' ? 1 : 0 }, ...extra },
    vertexShader: 'varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: 'uniform vec3 c;uniform float i,pr,sd,op;varying vec2 v;\n' + PRISM + 'void main(){' + frag + '\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}',
  });
  // Beams inside the lid: thin bright core, faint halo, a small pool at the root
  const R = rnd(4242), beamG = new THREE.PlaneGeometry(1, 1).rotateX(Math.PI / 2).translate(0, 0, .5), beams = keys.map((k, i) => {
    const h = 2 + R() * 2.6, m = lightMat(cards[i].tier, `
      float x=(v.x-.5)*.9,y=v.y;vec3 k=pr>.5?mix(c,prism(y*1.3+sd),.75):c;
      float f=pow(1.-y,2.)*smoothstep(0.,.05,y);
      float s=exp(-x*x/.00007)*1.1+exp(-x*x/.0012)*.13;
      float b=exp(-(x*x*30.+pow(y*${h.toFixed(2)},2.)*30.))*.13*smoothstep(0.,.03,y);
      float edge=smoothstep(.5,.36,abs(v.x-.5));
      gl_FragColor=vec4(k*(s*f+b)*i*edge,1.);`, { sd: { value: R() } });
    const o = put(lid, beamG, m, k.x, LID_IN - .008, .17); o.scale.set(.9, 1, h); o.renderOrder = 2;
    return { u: m.uniforms, rest: (i % 3 === 1 ? .5 + R() * .35 : .08 + R() * .16) * (cards[i].owned ? 1 : 0) };
  });
  // Note bars on the cover and the light where they land
  const barG = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, 0, -.5), haloG = new THREE.PlaneGeometry(1.1, 1.1).rotateX(-Math.PI / 2);
  // [key, length, height above the keys]
  const bars = ([[1, .75, 0], [3, 1.15, 0], [5, .62, 1.5], [6, .85, 0], [8, .95, .55], [12, .4, .75], [15, .8, 0], [17, 1.05, 0], [19, 1.1, .7], [23, .72, 0], [25, .55, .85], [27, 2.75, 0], [30, .95, 0], [33, 1.25, 0], [35, .95, 1.15]] as [number, number, number][]).filter(([i]) => cards[i].owned).map(([i, len, y]) => {
    const t = cards[i].tier, m = lightMat(t, 'vec3 k=pr>.5?prism(v.y*.8+.55)*.8+.12:c*.5;float e=smoothstep(.5,.3,abs(v.x-.5));gl_FragColor=vec4(k*(.5+.5*e)*(.75+i*.6*pow(1.-v.y,4.)),op);', { op: { value: 1 } });
    m.blending = THREE.NormalBlending;
    const hm = lightMat(t, 'vec2 q=(v-.5)*2.;float d=dot(q,q);gl_FragColor=vec4(mix(c,prism(v.x*.5+.5),pr*.6)*(exp(-d*30.)*.08+exp(-d*9.)*.07)*smoothstep(1.,.5,d)*i*(c.b>.6?.6:1.),1.);');
    const x = cover[i].x, o = put(lid, barG, m, x, LID_TOP + .01, COV_Z - .012), ha = put(lid, haloG, hm, x, LID_TOP + .165, COV_Z - .02);
    o.renderOrder = 1; ha.renderOrder = 3;
    return { i, len, y, n: 0, mesh: o, u: m.uniforms, halo: hm.uniforms, fade: 1, touch: y === 0 ? 1 : 0, speed: .07 + (i * 7 % 5) * .012 };
  });

  // ---- certificate: small plate at the top inside the lid; a missing date is simply not drawn ----
  { const cw = 2.7, ch = 1.2, cz = H - .42 - ch / 2, y = LID_IN;
    put(lid, slab(-cw / 2, cz - ch / 2, cw / 2, cz + ch / 2, y - .012, y + .02, { r: .08 }), std({ color: 0x1b1b1e, roughness: .6, map: brush }));
    put(lid, rim(-cw / 2 + .05, cz - ch / 2 + .05, cw / 2 - .05, cz + ch / 2 - .05, .05, y - .016, y - .011, .012), goldLine);
    const [g, m] = label('cert', cw - .2, ch - .16, 400, (x, w, h) => {
      const F = 'Inter,"Microsoft YaHei",sans-serif';
      const t = (s: string, py: number, weight: string, size: number, font: string, sp: number, c = '#e2bd72') => { // too wide: shrink the whole line
        const set = (k: number) => { x.font = `${weight} ${size * k}px ${font}`; x.letterSpacing = sp * k + 'px'; }; set(1);
        const n = x.measureText(s).width, k = Math.min(1, w * .92 / n); if (k < 1) set(k); x.fillStyle = c; x.fillText(s, w / 2 + sp * k / 2, py); };
      const dy = cert.date ? .06 : .13; // the design's "awarded to" line is gone: keep the rest centred
      t(strings.certTitle, h * (.22 + dy), '300', h * .25, F, 34); t(strings.certSub, h * (.455 + dy), '400', h * .1, F, 8, '#b99a5e');
      x.fillStyle = 'rgba(226,189,114,.5)'; x.fillRect(w * .4, h * (.57 + dy), w * .2, 2);
      if (cert.date) t(cert.date, h * .8, '400', h * .095, '"JetBrains Mono",Consolas,monospace', 5, '#b99a5e'); });
    put(lid, g.rotateX(Math.PI / 2), m, 0, y - .017, cz); }

  return {
    scene, book, base, lid, keys, cover, beams, bars, lamp,
    dispose() {
      const seen = new Set<{ dispose: () => void }>(); scene.traverse(o => { if (o instanceof THREE.Mesh) { seen.add(o.geometry); for (const m of [o.material].flat()) seen.add(m); } });
      for (const x of seen) x.dispose(); for (const t of textures) t.dispose(); env.dispose(); scene.environment = null; scene.clear();
    },
  };
}

/** Cover idle motion: bars sink onto their keys, a touched key glows softly, then a new bar starts. `calm` = still. */
export function dropBars(M: AlbumModel, dt: number, calm: boolean): void {
  const near = (a: number, b: number, k: number) => a + (b - a) * (1 - Math.exp(-dt * k));
  for (const b of M.bars) {
    if (!calm) {
      b.y -= b.speed * dt; b.fade = Math.min(1, b.fade + dt / 2.5);
      if (b.y + b.len <= 0) { b.n += 1; b.len = .5 + ((b.i * 13 + b.n * 7) % 10) / 10 * .9; b.y = 1.3 + ((b.i * 5 + b.n * 3) % 8) / 8 * .9; b.fade = 0; }
    }
    const lo = Math.max(0, b.y), len = Math.max(.001, b.y + b.len - lo); b.touch = near(b.touch, b.y <= 0 && b.y + b.len > .06 ? 1 : 0, 2.2);
    b.mesh.position.z = 4.208 - lo; b.mesh.scale.set(.05, 1, len); b.u.op.value = b.fade; b.u.i.value = b.touch;
    b.halo.i.value = b.touch * .8; const u = M.cover[b.i].u; u.glow.value = Math.max(u.glow.value, b.touch * .8);
  }
}
