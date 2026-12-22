import * as THREE from 'three';
import type { Locale } from '../../../i18n';
import type { BadgeKind, CertView } from '../../../types/cards';
import { createAlbumCover } from '../album3d/cover';
import { ALBUM_STRINGS, type AlbumCard } from '../album3d/index';
import { attachSpin, createBadgeObject, loadBadgeModel, type BadgeObject } from '../badge3d/object';
import { TIER_TIMING } from '../unlockQueue';
import { clamp01, easeOut, smooth } from './ease';
import { BURST, IGNITE, IGNITE_STEP, WASH } from './sound';

const END = TIER_TIMING.prism.settle / 1000;
const FOV = 28;
const DISTANCE = 14;
const MAX_PIXEL_RATIO = 1.5;
const DUST = 340;
const RAYS_Z = -3.6;
/** Middle of the badge, a little above the middle of the page (the caption is below). */
const LIFT = 0.28;
/** The closed album is 10 wide; a badge is about 5.5. */
const ALBUM_SCALE = 0.6;

export type UnlockSubject =
  | { kind: BadgeKind; cert: CertView }
  | { kind: 'album'; cards: AlbumCard[]; cert: { date?: string }; locale: Locale; sign?: string };

export interface UnlockScene {
  /** Draws second `t` of the show; after the end the hand (or a slow sway) turns the badge. */
  frame: (t: number, dt: number) => void;
  /** Draws the exit, `x` 0..1, flying to a point of the page. */
  leave: (t: number, x: number, target: { x: number; y: number }) => void;
  dispose: () => void;
}

const ADD: THREE.ShaderMaterialParameters = {
  transparent: true,
  depthWrite: false,
  blending: THREE.CustomBlending,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.OneFactor,
  blendSrcAlpha: THREE.ZeroFactor,
  blendDstAlpha: THREE.OneFactor,
};

function makeRays(): THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial> {
  return new THREE.Mesh(
    new THREE.PlaneGeometry(30, 30),
    new THREE.ShaderMaterial({
      ...ADD,
      uniforms: { k: { value: 0 }, h: { value: 0 }, t: { value: 0 }, g: { value: 0 } },
      vertexShader:
        'varying vec2 p;void main(){p=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: `varying vec2 p;uniform float k,h,t,g;void main(){float r=length(p),a=atan(p.y,p.x);
  float s=.5+.22*sin(a*5.+t*.13)+.16*sin(a*8.-t*.19+1.7)+.12*sin(a*13.+t*.11+.6)+.08*sin(a*21.-t*.23);s=pow(clamp(s,0.,1.),3.2);
  float d=exp(-max(r-2.2,0.)*.42)*smoothstep(g,g-3.,r);vec3 c=vec3(1.,.74,.40)*s*d*k+vec3(1.,.66,.34)*exp(-r*r*.075)*h;
  c+=(fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5)-.5)/255.*step(.002,k+h);gl_FragColor=vec4(max(c,0.),1.);}`,
    }),
  );
}

/** Gold dust: every position comes from the time, so it costs the CPU nothing. */
function makeDust(count: number): THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial> {
  const seeds = new Float32Array(count * 4);
  let q = 7;
  for (let i = 0; i < seeds.length; i++) {
    q = (q * 16807) % 2147483647;
    seeds[i] = q / 2147483647;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geometry.setAttribute('s', new THREE.BufferAttribute(seeds, 4));
  const dust = new THREE.Points(
    geometry,
    new THREE.ShaderMaterial({
      ...ADD,
      uniforms: { t: { value: -1 }, px: { value: 1 }, f: { value: 1 } },
      vertexShader: `attribute vec4 s;uniform float t,px,f;varying float a;void main(){float A=s.x*6.2832,e=1.-exp(-max(t,0.)*(1.3+s.z*1.6)),R=2.1+e*(1.+5.*s.y*s.y);
  vec3 p=vec3(cos(A)*R,sin(A)*R-.05*t*t*s.w-.08*t,(s.z-.5)*3.*e);p.x+=.12*sin(t*.8+s.w*20.);a=step(0.,t)*smoothstep(0.,.12,t)*(1.-smoothstep(2.+3.*s.w,3.5+4.*s.w,t))*(.35+.65*pow(.5+.5*sin(t*(3.+5.*s.z)+s.x*40.),2.))*f;
  vec4 m=modelViewMatrix*vec4(p,1.);gl_Position=projectionMatrix*m;gl_PointSize=px*(2.6+7.*s.w*s.w)*14./-m.z;}`,
      fragmentShader:
        'varying float a;void main(){float d=length(gl_PointCoord-.5)*2.;float v=pow(max(1.-d,0.),2.)*a;gl_FragColor=vec4(vec3(1.,.8,.48)*v*1.6,1.);}',
    }),
  );
  dust.frustumCulled = false;
  return dust;
}

/** The star that flashes on a gem the moment it lights up. */
function makeGlints(at: { x: number; y: number; z: number }[]): THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial> {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(at.flatMap((p) => [p.x, p.y, p.z]), 3));
  geometry.setAttribute('k', new THREE.Float32BufferAttribute(at.map(() => 0), 1));
  const glints = new THREE.Points(
    geometry,
    new THREE.ShaderMaterial({
      ...ADD,
      uniforms: { px: { value: 1 } },
      vertexShader:
        'attribute float k;varying float v;uniform float px;void main(){v=k;vec4 m=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*m;gl_PointSize=px*(20.+60.*k)*14./-m.z;}',
      fragmentShader:
        'varying float v;void main(){vec2 p=abs(gl_PointCoord-.5)*2.;float s=max(0.,1.-p.x)*exp(-p.y*26.)+max(0.,1.-p.y)*exp(-p.x*26.)+.8*exp(-dot(p,p)*26.);gl_FragColor=vec4(vec3(1.,.95,.86)*s*v,1.);}',
    }),
  );
  glints.frustumCulled = false;
  return glints;
}

const turn = (p: { x: number; y: number }) => (Math.atan2(p.x, p.y) + 2 * Math.PI) % (2 * Math.PI);
const pulse = (t: number, at: number) => (t < at ? 0 : Math.exp(-(t - at) * 3.4) * smooth(0, 0.07, t - at));

/**
 * The prism show on its own canvas in `host`. Everything made so far is freed when it rejects, when
 * `signal` aborts, and on `dispose()`; `onLost` = the context died and the scene is already gone.
 */
export async function openUnlockScene(
  host: HTMLElement,
  subject: UnlockSubject,
  opts: { reduced: boolean; signal: AbortSignal; onLost: () => void },
): Promise<UnlockScene> {
  const { reduced, signal, onLost } = opts;
  const model = subject.kind === 'album' ? null : await loadBadgeModel(subject.kind, signal);
  const undo: (() => void)[] = [];
  let dead = false;
  const dispose = () => {
    if (dead) return;
    dead = true;
    signal.removeEventListener('abort', dispose);
    for (const free of undo.splice(0).reverse()) free();
  };
  signal.addEventListener('abort', dispose);

  try {
    let renderer: THREE.WebGLRenderer;
    try {
      signal.throwIfAborted();
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch (e) {
      model?.dispose();
      throw e;
    }
    const canvas = renderer.domElement;
    undo.push(() => {
      renderer.dispose();
      if (!renderer.getContext().isContextLost()) renderer.forceContextLoss();
      canvas.remove();
    });
    renderer.setClearColor(0, 0);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    let ready = false;
    const lost = () => {
      dispose();
      if (ready) onLost();
    };
    canvas.addEventListener('webglcontextlost', lost);
    undo.push(() => canvas.removeEventListener('webglcontextlost', lost));

    let badge: BadgeObject | null = null;
    let scene: THREE.Scene;
    let grp: THREE.Group;
    let key: THREE.PointLight;
    if (subject.kind === 'album') {
      const { cards, cert, locale, sign } = subject;
      const cover = await createAlbumCover(renderer, { cards, cert, locale, strings: ALBUM_STRINGS[locale], sign });
      if (dead) cover.dispose();
      else undo.push(cover.dispose);
      ({ scene, grp, key } = cover);
    } else {
      badge = await createBadgeObject(renderer, subject.kind, subject.cert, model!);
      if (dead) badge.dispose();
      else undo.push(badge.dispose);
      ({ scene, grp, key } = badge);
    }
    if (dead) throw new Error('The unlock scene closed while loading');

    const gems = badge?.gems ?? [];
    const front = gems.filter((g) => g.front && !g.heart).sort((a, b) => turn(a.pos) - turn(b.pos));
    const heart = gems.filter((g) => g.heart);
    const back = gems.filter((g) => !g.front && !g.heart);
    // Every front gem is lit before the wash is over, however many the badge has.
    const step = Math.min(IGNITE_STEP, (BURST - IGNITE - 0.25) / Math.max(1, front.length));

    const rays = makeRays();
    // Behind everything that turns, enlarged to look as big as the design's plane at -1.2.
    rays.position.set(0, LIFT, RAYS_Z);
    rays.scale.setScalar((DISTANCE - RAYS_Z) / (DISTANCE + 1.2));
    const dust = makeDust(reduced ? 0 : DUST);
    dust.position.y = LIFT;
    const glints = makeGlints([
      ...front.map((g) => ({ x: g.pos.x, y: g.pos.y, z: 0.45 })),
      ...heart.slice(0, 1).map((g) => ({ x: g.pos.x, y: g.pos.y, z: 0.8 })),
    ]);
    for (const extra of [rays, dust, glints]) {
      scene.add(extra);
      undo.push(() => {
        scene.remove(extra);
        extra.geometry.dispose();
        extra.material.dispose();
      });
    }

    const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 60);
    const fit = () => {
      const { clientWidth: w, clientHeight: h } = host;
      if (!w || !h) return;
      const ratio = Math.min(devicePixelRatio, MAX_PIXEL_RATIO);
      renderer.setPixelRatio(ratio);
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.position.z = DISTANCE * Math.max(1, h / w);
      camera.updateProjectionMatrix();
      dust.material.uniforms.px.value = glints.material.uniforms.px.value = (ratio * h) / 900;
    };

    const pose = (t: number, free: boolean) => {
      const beat = pulse(t, 0.75) + 0.6 * pulse(t, 1.02) + pulse(t, 1.6) + 0.6 * pulse(t, 1.87);
      const burst = t < BURST ? 0 : Math.exp(-(t - BURST) * 1.5) * smooth(0, 0.12, t - BURST);
      const on = smooth(1.5, 2.5, t);
      const lit = smooth(WASH, BURST, t);
      for (const g of heart) g.glow.value = 0.95 * beat * (1 - on) + on + 0.9 * burst;
      const flash = glints.geometry.attributes.k as THREE.BufferAttribute;
      front.forEach((g, i) => {
        const x = t - (IGNITE + i * step);
        g.glow.value = smooth(0, 0.25, x) * (1 + 1.1 * Math.exp(-Math.max(x, 0) * 3)) + 0.7 * burst;
        flash.setX(i, x < 0 ? 0 : smooth(0, 0.06, x) * Math.exp(-x * 5.5));
      });
      if (heart.length > 0) flash.setX(front.length, 0.9 * burst);
      flash.needsUpdate = true;
      for (const g of back) g.glow.value = lit;
      if (badge) {
        badge.light.heart.value = (2.6 * beat + 0.9 * on) * (1 - lit);
        badge.light.R.value = t >= BURST + 0.5 ? 99 : 0.2 + 3.6 * smooth(WASH, BURST + 0.3, t);
        badge.light.band.value = 2.2 * smooth(WASH, WASH + 0.2, t) * (1 - smooth(BURST, BURST + 0.35, t));
      }
      // The album has no gems to light: it comes out of the dark with the same wash.
      const shade = badge ? 1 : 0.06 + 0.12 * Math.min(1, beat) * (1 - on) + 0.14 * on + 0.8 * lit;
      renderer.toneMappingExposure = shade + 0.55 * burst;
      const u = rays.material.uniforms;
      u.t.value = t;
      u.g.value = 2 + 13 * easeOut((t - BURST + 0.15) / 1.1);
      u.k.value = 1.15 * burst + 0.16 * smooth(BURST, BURST + 1.2, t);
      u.h.value = 0.5 * burst + 0.07 * smooth(BURST, BURST + 1, t);
      dust.material.uniforms.t.value = t - BURST;
      if (!free) {
        const e = 1 - (1 - clamp01((t - BURST + 0.1) / 2.3)) ** 2.6;
        grp.rotation.set(0.1 * (1 - e), (-0.42 + 0.3 * smooth(0.4, BURST, t)) * (1 - e) + e * 2 * Math.PI, 0);
        key.position.set(-5 + 10 * clamp01((t - WASH) / 2.4), 2.5, 5);
        if (t >= END - 0.02) key.position.set(2, 2, 5);
      }
      const z = 0.84 + 0.1 * smooth(0.3, BURST, t) + 0.06 * easeOut((t - BURST) / 0.9);
      grp.scale.setScalar(z * (badge ? 1 : ALBUM_SCALE));
      grp.position.set(0, LIFT, 0);
    };
    const render = () => {
      if (badge) {
        badge.keyDir.copy(key.position).normalize();
        badge.sync();
      }
      glints.position.copy(grp.position);
      glints.quaternion.copy(grp.quaternion);
      glints.scale.copy(grp.scale);
      renderer.render(scene, camera);
    };

    canvas.className = 'unlock-canvas';
    host.appendChild(canvas);
    fit();
    let settled = false;
    let last: (() => void) | null = null;
    const resize = new ResizeObserver(() => {
      fit();
      last?.();
    });
    resize.observe(host);
    undo.push(() => resize.disconnect());
    const spin = attachSpin(canvas, grp, key, () => settled, reduced);
    undo.push(spin.dispose);

    // Compile everything and draw one frame now, so the show does not stutter on its first one.
    pose(END, false);
    render();
    const gl = renderer.getContext();
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    if (dead) throw new Error('The WebGL context was lost');
    pose(0, false);
    render();
    ready = true;

    return {
      frame: (t, dt) => {
        if (dead) return;
        const free = t >= END;
        // The first settled frame still puts the badge in its final place.
        pose(t, free && settled);
        settled = free;
        if (free) spin.step(dt);
        last = render;
        render();
      },
      leave: (t, x, target) => {
        if (dead) return;
        settled = false;
        pose(Math.max(t, END), true);
        const e = x * x * (3 - 2 * x);
        const half = Math.tan(((FOV / 2) * Math.PI) / 180) * camera.position.z;
        const tx = ((target.x / host.clientWidth) * 2 - 1) * half * camera.aspect;
        const ty = (1 - (target.y / host.clientHeight) * 2) * half;
        grp.position.set(tx * e, LIFT + (ty - LIFT) * e + 0.36 * Math.sin(e * Math.PI), 0);
        grp.scale.setScalar((1 - 0.955 * e) * (badge ? 1 : ALBUM_SCALE));
        const fade = Math.max(0, 1 - x * 2.5);
        rays.material.uniforms.k.value *= fade;
        rays.material.uniforms.h.value *= fade;
        dust.material.uniforms.f.value = 1 - x;
        render();
      },
      dispose,
    };
  } catch (e) {
    dispose();
    throw e;
  }
}
