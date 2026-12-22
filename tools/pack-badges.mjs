// 把设计目录里的三个 3D 徽章模型（glb，约 37 MB）压成软件用的版本。
// 用法：node tools/pack-badges.mjs <achievement-cards 设计目录>
//
// 贴图原样保留。几何用 EXT_meshopt_compression：
//   宝石        逐字节无损（折射要靠刻面精确共面，见 gem3d 里的 planes 上限）
//   其余 POSITION / TEXCOORD  浮点只留 16 / 15 位有效数字；NORMAL 八面体编码 12 位；其他属性无损
// 顶点和三角形的数量、材质、节点位置都不变。
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(join(root, 'ui', 'package.json'));
const { MeshoptEncoder } = await import(pathToFileURL(require.resolve('meshoptimizer')).href).then((m) => m.default ?? m);
const src = process.argv[2];
if (!src || !existsSync(src)) { console.error('用法：node tools/pack-badges.mjs <achievement-cards 设计目录>'); process.exit(1); }
const out = join(root, 'ui', 'public', 'badges');
const MODELS = [['model34/heart34.bin', 'heart.bin'], ['model35/badge35.bin', 'run.bin'], ['model36b/badge36b.bin', 'orbit.bin']];
const GEM = /(ruby|emerald|sapphire|amethyst)$/;
const PARTS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const ARRAY = { 5121: Uint8Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const pad4 = (n) => (n + 3) & ~3;

await MeshoptEncoder.ready;
mkdirSync(out, { recursive: true });

for (const [from, to] of MODELS) {
  const file = readFileSync(join(src, from));
  if (file.toString('latin1', 0, 4) !== 'glTF') throw new Error(`${from} 不是 glb（可能被透明加密）`);
  const jsonLen = file.readUInt32LE(12);
  const gltf = JSON.parse(file.subarray(20, 20 + jsonLen).toString('utf8'));
  const bin = file.subarray(28 + jsonLen);

  /** 把一个 accessor 读成紧密排列的数组 */
  const read = (index) => {
    const a = gltf.accessors[index], v = gltf.bufferViews[a.bufferView], T = ARRAY[a.componentType], n = PARTS[a.type];
    if (a.sparse || !T) throw new Error(`${from}: 不支持的 accessor ${index}`);
    const size = n * T.BYTES_PER_ELEMENT, stride = v.byteStride || size, start = (v.byteOffset || 0) + (a.byteOffset || 0);
    const bytes = new Uint8Array(a.count * size);
    for (let i = 0; i < a.count; i++) bytes.set(bin.subarray(start + i * stride, start + i * stride + size), i * size);
    return { a, n, size, data: new T(bytes.buffer) };
  };

  const chunks = [], views = [], accessors = [];
  let offset = 0, rawOffset = 0;
  const push = (bytes) => { const at = offset; chunks.push(Buffer.from(bytes), Buffer.alloc(pad4(bytes.length) - bytes.length)); offset += pad4(bytes.length); return at; };
  const compressed = (bytes, count, stride, mode, filter, target) => {
    const packed = MeshoptEncoder.encodeGltfBuffer(bytes, count, stride, mode);
    const ext = { buffer: 0, byteOffset: push(packed), byteLength: packed.length, byteStride: stride, mode, count };
    if (filter) ext.filter = filter;
    const view = { buffer: 1, byteOffset: rawOffset, byteLength: count * stride, target, extensions: { EXT_meshopt_compression: ext } };
    if (mode === 'ATTRIBUTES') view.byteStride = stride;
    rawOffset += pad4(count * stride);
    return views.push(view) - 1;
  };

  const done = new Map(); // 同一组顶点只写一次
  for (const mesh of gltf.meshes) for (const prim of mesh.primitives) {
    const id = JSON.stringify([prim.attributes, prim.indices]);
    if (done.has(id)) { Object.assign(prim, done.get(id)); continue; }
    const gem = GEM.test(gltf.materials[prim.material]?.name ?? '');
    const attributes = Object.entries(prim.attributes).map(([name, i]) => [name, read(i)]);
    const indices = Uint32Array.from(read(prim.indices).data), count = attributes[0][1].a.count;
    let remap = null;
    if (!gem) {
      const [map, used] = MeshoptEncoder.reorderMesh(indices, true, true);
      if (used === count) remap = map; else throw new Error(`${from}/${mesh.name}: 有没用到的顶点`);
    }
    const next = { attributes: {}, indices: 0 };
    for (const [name, { a, n, size, data }] of attributes) {
      const T = data.constructor, moved = new T(data.length);
      for (let i = 0; i < count; i++) { const j = remap ? remap[i] : i; for (let k = 0; k < n; k++) moved[j * n + k] = data[i * n + k]; }
      let bytes = new Uint8Array(moved.buffer), stride = size, filter, type = a.componentType, normalized = a.normalized;
      if (!gem && type === 5126 && (name === 'POSITION' || name.startsWith('TEXCOORD'))) {
        bytes = MeshoptEncoder.encodeFilterExp(moved, count, stride, name === 'POSITION' ? 16 : 15); filter = 'EXPONENTIAL';
      } else if (!gem && type === 5126 && name === 'NORMAL') {
        const four = new Float32Array(count * 4);
        for (let i = 0; i < count; i++) four.set(moved.subarray(i * 3, i * 3 + 3), i * 4);
        stride = 8; type = 5122; normalized = true; bytes = MeshoptEncoder.encodeFilterOct(four, count, stride, 12); filter = 'OCTAHEDRAL';
      } else if (stride % 4) throw new Error(`${from}/${mesh.name}: ${name} 没有按 4 字节对齐`);
      const acc = { bufferView: compressed(bytes, count, stride, 'ATTRIBUTES', filter, 34962), componentType: type, count, type: a.type };
      if (normalized) acc.normalized = true;
      if (a.min && !filter) { acc.min = a.min; acc.max = a.max; }
      else if (name === 'POSITION') { acc.min = a.min; acc.max = a.max; }
      next.attributes[name] = accessors.push(acc) - 1;
    }
    const short = count <= 65535, idx = short ? Uint16Array.from(indices) : indices;
    next.indices = accessors.push({ bufferView: compressed(new Uint8Array(idx.buffer), idx.length, short ? 2 : 4, 'TRIANGLES', undefined, 34963), componentType: short ? 5123 : 5125, count: idx.length, type: 'SCALAR' }) - 1;
    done.set(id, next); Object.assign(prim, next);
  }
  for (const image of gltf.images ?? []) {
    const v = gltf.bufferViews[image.bufferView], bytes = bin.subarray(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength);
    image.bufferView = views.push({ buffer: 0, byteOffset: push(bytes), byteLength: bytes.length }) - 1;
  }
  gltf.bufferViews = views; gltf.accessors = accessors;
  gltf.buffers = [{ byteLength: offset }, { byteLength: rawOffset, extensions: { EXT_meshopt_compression: { fallback: true } } }];
  for (const key of ['extensionsUsed', 'extensionsRequired']) gltf[key] = [...new Set([...(gltf[key] ?? []), 'EXT_meshopt_compression', 'KHR_mesh_quantization'])];

  let text = Buffer.from(JSON.stringify(gltf)); text = Buffer.concat([text, Buffer.alloc(pad4(text.length) - text.length, 0x20)]);
  const body = Buffer.concat(chunks), head = Buffer.alloc(20), mid = Buffer.alloc(8);
  head.write('glTF', 0, 'latin1'); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + text.length + body.length, 8); head.writeUInt32LE(text.length, 12); head.write('JSON', 16, 'latin1');
  mid.writeUInt32LE(body.length, 0); mid.write('BIN\0', 4, 'latin1');
  const packed = Buffer.concat([head, text, mid, body]);
  writeFileSync(join(out, to), packed);
  console.log(`${to}: ${file.length} -> ${packed.length} (${(packed.length / file.length * 100).toFixed(1)}%)`);
}
