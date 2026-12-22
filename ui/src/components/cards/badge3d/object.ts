import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { BadgeKind, CertView } from '../../../types/cards';
import { drawCert } from './cert';
import { gemMaterial, type GemKind } from './gem';
import { dressOrbit } from './orbit';

export { attachSpin, type Spin } from './spin';

/** Same camera for every badge: fov 28, distance 12, badge centred at the origin facing +Z. */
export const BADGE_FOV = 28;
export const BADGE_DISTANCE = 12;

export interface BadgeGem {
  kind: GemKind | 'diamond';
  /** The big heart-shaped ruby (心曲 only). */
  heart: boolean;
  front: boolean;
  pos: THREE.Vector3;
  /** Brightness, 1 = normal. */
  glow: THREE.IUniform<number>;
}

/** Light washing over the metal: lit inside radius R with a brighter rim. R = 99 is plain material. */
export interface BadgeLight {
  R: THREE.IUniform<number>;
  band: THREE.IUniform<number>;
  heart: THREE.IUniform<number>;
  M: THREE.IUniform<THREE.Matrix4>;
}

export interface BadgeObject {
  scene: THREE.Scene;
  grp: THREE.Group;
  key: THREE.PointLight;
  /** Set it to `key.position` normalized before each frame: the gems read it. */
  keyDir: THREE.Vector3;
  gems: BadgeGem[];
  light: BadgeLight;
  /** Call after turning `grp` while `light.R` is in use. */
  sync(): void;
  /** Frees everything made here; the renderer stays the caller's. */
  dispose(): void;
}

export interface BadgeModel {
  root: THREE.Object3D;
  dispose(): void;
}

const PLATE_MESH: Record<BadgeKind, { geometry: () => THREE.BufferGeometry; pos: [number, number, number] }> = {
  heart: { geometry: () => new THREE.CircleGeometry(1.36, 64), pos: [0, 0, -0.226] },
  run: { geometry: () => new THREE.PlaneGeometry(0.926, 2.045), pos: [0, -0.3025, -0.1765] },
  orbit: { geometry: () => new THREE.CircleGeometry(1.03, 96), pos: [0, 0, -0.4545] },
};

const isMesh = (o: THREE.Object3D): o is THREE.Mesh => (o as THREE.Mesh).isMesh;

const texturesOf = (m: THREE.Material) =>
  Object.values(m).filter((v): v is THREE.Texture => Boolean((v as THREE.Texture | null)?.isTexture));

function freeTexture(t: THREE.Texture) {
  t.dispose();
  (t.image as Partial<ImageBitmap> | null)?.close?.();
}

function freeTree(root: THREE.Object3D) {
  root.traverse((o) => {
    const { geometry, material } = o as Partial<THREE.Mesh>;
    geometry?.dispose();
    for (const m of material ? [material].flat() : []) {
      texturesOf(m).forEach(freeTexture);
      m.dispose();
    }
  });
}

/** Downloads and decodes a model. Needs no renderer, so a closed badge can stop here. */
export async function loadBadgeModel(kind: BadgeKind, signal?: AbortSignal): Promise<BadgeModel> {
  // ui/public/badges/ is served at the app root, like /cards/.
  const res = await fetch(`/badges/${kind}.bin`, { signal });
  if (!res.ok) throw new Error(`Badge model ${kind}: HTTP ${res.status}`);
  const data = await res.arrayBuffer();
  // A missing file may come back as index.html with status 200.
  if (new TextDecoder().decode(data.slice(0, 4)) !== 'glTF') throw new Error(`Badge model ${kind}: not a glb`);
  const { scene } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(data, '');
  // Taken now: some materials are swapped for shaders later and would drop out of the tree.
  const materials = new Set<THREE.Material>();
  scene.traverse((o) => {
    if (isMesh(o)) [o.material].flat().forEach((m) => materials.add(m));
  });
  const model: BadgeModel = {
    root: scene,
    dispose: () => {
      scene.traverse((o) => {
        if (isMesh(o)) o.geometry.dispose();
      });
      for (const m of materials) {
        texturesOf(m).forEach(freeTexture);
        m.dispose();
      }
    },
  };
  if (signal?.aborted) {
    model.dispose();
    throw signal.reason;
  }
  return model;
}

/** Soft boxes in a dark room: metal needs the contrast. */
function buildStudio() {
  const studio = new THREE.Scene();
  studio.background = new THREE.Color(0x4a4036);
  const gemRoom = new THREE.Scene();
  gemRoom.background = new THREE.Color(0x4a4846);
  const panel = (to: THREE.Scene, x: number, y: number, z: number, w: number, h: number, c: number, k: number) => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), side: THREE.DoubleSide }),
    );
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    to.add(m);
  };
  for (const to of [studio, gemRoom]) {
    panel(to, -5, 6, 5, 5, 3, 0xfff0d8, 9);
    panel(to, 7, 2, 4, 1.6, 7, 0xffe2b8, 8);
    panel(to, -7, -1, 3, 1.2, 6, 0xbfd0ff, 5);
    panel(to, 0, -7, 3, 7, 1.5, 0xffb870, 4);
    panel(to, 2, 7, -3, 6, 2, 0xffffff, 6);
    panel(to, 5, 3, -7, 3, 4, 0xffe6c4, 7);
    panel(to, -6, -2, -6, 2, 6, 0xffd9a8, 6);
  }
  panel(studio, 0, 0, 12, 3, 3, 0xfff4e2, 1.6);
  // Many small lamps for the gems' fire.
  for (let i = 0; i < 46; i++) {
    const y = 1 - (2 * (i + 0.5)) / 46;
    const q = Math.sqrt(1 - y * y);
    const a = i * 2.39996;
    const s = 0.35 + (0.5 * ((i * 7) % 5)) / 5;
    const color = i % 3 ? 0xffffff : 0xffe9c8;
    panel(gemRoom, 9 * q * Math.cos(a), 9 * y, 9 * q * Math.sin(a), s, s, color, 14 + ((i * 5) % 4) * 5);
  }
  return { studio, gemRoom };
}

export async function createBadgeObject(
  renderer: THREE.WebGLRenderer,
  kind: BadgeKind,
  cert: CertView,
  /** Already loaded model; owned (and freed) by the badge from here on. */
  loaded?: BadgeModel,
): Promise<BadgeObject> {
  const model = loaded ?? (await loadBadgeModel(kind));
  const undo: (() => void)[] = [model.dispose];
  const dispose = () => {
    for (const free of undo.splice(0)) free();
  };
  try {
    return build(renderer, kind, cert, model, undo, dispose);
  } catch (e) {
    dispose();
    throw e;
  }
}

function build(
  renderer: THREE.WebGLRenderer,
  kind: BadgeKind,
  cert: CertView,
  model: BadgeModel,
  undo: (() => void)[],
  dispose: () => void,
): BadgeObject {
  const scene = new THREE.Scene();
  const gems: BadgeGem[] = [];
  const light: BadgeLight = {
    R: { value: 99 },
    band: { value: 0 },
    heart: { value: 0 },
    M: { value: new THREE.Matrix4() },
  };
  undo.push(() => {
    scene.environment = null;
    scene.clear();
    gems.length = 0;
  });

  const wash = (m: THREE.Material) => {
    if (m.userData.w) return;
    m.userData.w = 1;
    m.onBeforeCompile = (s) => {
      s.uniforms.lR = light.R;
      s.uniforms.lB = light.band;
      s.uniforms.lH = light.heart;
      s.uniforms.lM = light.M;
      s.vertexShader =
        'uniform mat4 lM;varying vec2 lP;\n' +
        s.vertexShader.replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\nlP=(lM*modelMatrix*vec4(position,1.)).xy;',
        );
      s.fragmentShader =
        'uniform float lR,lB,lH;varying vec2 lP;\n' +
        s.fragmentShader.replace(
          '#include <opaque_fragment>',
          'float lr=length(lP);outgoingLight*=.006+.994*smoothstep(lR,lR-.7,lr)+lB*exp(-pow((lr-lR+.35)/.22,2.))+vec3(1.,.10,.07)*lH*exp(-lr*1.5);\n#include <opaque_fragment>',
        );
    };
  };

  const { studio, gemRoom } = buildStudio();
  undo.push(() => {
    freeTree(studio);
    freeTree(gemRoom);
  });
  const pmrem = new THREE.PMREMGenerator(renderer);
  undo.push(() => pmrem.dispose());
  const env = pmrem.fromScene(studio, 0.015, 0.1, 50);
  undo.push(() => env.dispose());
  scene.environment = env.texture;
  const key = new THREE.PointLight(0xfff1d6, 45, 30);
  key.position.set(2, 2, 5);
  scene.add(key);
  const grp = new THREE.Group();
  scene.add(grp);
  grp.add(model.root);

  const cube = new THREE.WebGLCubeRenderTarget(256, {
    type: THREE.HalfFloatType,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
  });
  undo.push(() => cube.dispose());
  new THREE.CubeCamera(0.1, 50, cube).update(renderer, gemRoom);

  const keyDir = new THREE.Vector3(0.3, 0.3, 1);
  model.root.traverse((o) => {
    if (!isMesh(o)) return;
    const m = o.material as THREE.MeshStandardMaterial;
    m.side = THREE.FrontSide;
    if (m.map) m.map.anisotropy = 8;
    const gem = /(ruby|emerald|sapphire|amethyst)$/.exec(m.name)?.[1] as GemKind | undefined;
    if (!gem) {
      wash(m);
      return;
    }
    const heart = m.name === 'ruby';
    const material = gemMaterial(o.geometry, gem, heart, cube.texture, keyDir);
    undo.push(() => material.dispose());
    o.material = material;
    gems.push({ kind: gem, heart, front: o.position.z > 0, pos: o.position.clone(), glow: material.uniforms.glow });
  });

  const text = new THREE.CanvasTexture(drawCert(kind, cert));
  text.colorSpace = THREE.SRGBColorSpace;
  text.anisotropy = 8;
  const plate = new THREE.Mesh(
    PLATE_MESH[kind].geometry(),
    new THREE.MeshStandardMaterial({
      map: text,
      transparent: true,
      metalness: 0.2,
      roughness: 0.7,
      polygonOffset: true,
      polygonOffsetFactor: -4,
    }),
  );
  undo.push(() => freeTree(plate));
  plate.rotation.y = Math.PI;
  plate.position.set(...PLATE_MESH[kind].pos);
  grp.add(plate);
  wash(plate.material);

  if (kind === 'orbit') {
    undo.push(dressOrbit(renderer, scene, grp, light, keyDir));
    for (const g of gems) g.kind = 'diamond';
  }

  return {
    scene,
    grp,
    key,
    keyDir,
    gems,
    light,
    dispose,
    sync: () => {
      grp.updateMatrixWorld();
      light.M.value.copy(grp.matrixWorld).invert();
    },
  };
}
