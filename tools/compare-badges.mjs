// 同机位比较：设计原模型 vs ui/public/badges 里的压缩模型。无头浏览器，不弹窗。
// 用法：node tools/compare-badges.mjs <achievement-cards 设计目录> <输出目录>
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [design, out] = process.argv.slice(2).map((p) => path.resolve(p));
const npx = path.join(process.env.LOCALAPPDATA || os.homedir(), 'npm-cache', '_npx');
const home = process.env.PLAYWRIGHT_MODULE || fs.readdirSync(npx).map((d) => path.join(npx, d, 'node_modules', 'playwright')).find((p) => fs.existsSync(path.join(p, 'package.json')));
const { chromium } = createRequire(path.join(home, 'package.json'))(home);
const PAGES = { heart: ['badge35.html', 'model34/heart34.bin'], run: ['badge35.html', 'model35/badge35.bin'], orbit: ['badge36b.html', 'model36b/badge36b.bin'] };
const POSES = [[0, 0], [35, 15], [-60, -10], [180, 0], [150, 25]];
const decoder = fs.readFileSync(path.join(root, 'ui/node_modules/three/examples/jsm/libs/meshopt_decoder.module.js'));

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x'), [, kind, ...rest] = url.pathname.split('/'), file = rest.join('/');
  const packed = kind === 'packed', type = file.endsWith('.html') ? 'text/html' : file.endsWith('.js') ? 'text/javascript' : 'application/octet-stream';
  try {
    let body;
    if (file === 'decoder.js') body = decoder;
    else {
      const hit = packed && Object.entries(PAGES).find(([, [, bin]]) => bin === file);
      body = fs.readFileSync(hit ? path.join(root, 'ui/public/badges', `${hit[0]}.bin`) : path.join(design, file));
      if (packed && file === 'model34/badge.js') body = String(body).replace("from './lib/GLTFLoader.js';", "from './lib/GLTFLoader.js';import {MeshoptDecoder} from '../decoder.js';").replace('new GLTFLoader()', 'new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)');
    }
    res.writeHead(200, { 'content-type': type }).end(body);
  } catch { res.writeHead(404).end(); }
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${server.address().port}`;
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ headless: true, channel: 'chrome' }).catch(() => chromium.launch({ headless: true }));

async function shoot(name, kind) {
  const page = await browser.newPage({ viewport: { width: 700, height: 700 } }), errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${base}/${kind}/${PAGES[name][0]}?yaw=0&pitch=0`);
  await page.waitForFunction('window.__ready', null, { timeout: 60000 });
  if (name === 'heart') await page.evaluate((url) => window.__load({ url }), `${base}/${kind}/model34/heart34.bin`);
  const shots = [];
  for (const [y, p] of POSES) {
    await page.evaluate(([a, b]) => window.__pose(a, b), [y, p]);
    shots.push(await page.screenshot({ type: 'png' }));
  }
  await page.close();
  if (errors.length) throw new Error(`${name}/${kind}: ${errors[0]}`);
  return shots;
}
const judge = await browser.newPage();
const diff = (a, b) => judge.evaluate(async ([x, y]) => {
  const read = async (s) => { const i = await createImageBitmap(await (await fetch(`data:image/png;base64,${s}`)).blob()), c = new OffscreenCanvas(i.width, i.height), g = c.getContext('2d'); g.drawImage(i, 0, 0); return g.getImageData(0, 0, i.width, i.height).data; };
  const [p, q] = await Promise.all([read(x), read(y)]); let sum = 0, over8 = 0, over32 = 0, lit = 0;
  for (let i = 0; i < p.length; i += 4) { const d = Math.max(Math.abs(p[i] - q[i]), Math.abs(p[i + 1] - q[i + 1]), Math.abs(p[i + 2] - q[i + 2])); if (p[i] + p[i + 1] + p[i + 2] < 45) continue; lit++; sum += d; if (d > 8) over8++; if (d > 32) over32++; }
  return { mean: +(sum / lit).toFixed(3), over8: +(over8 / lit * 100).toFixed(2), over32: +(over32 / lit * 100).toFixed(2) };
}, [a.toString('base64'), b.toString('base64')]);

for (const name of Object.keys(PAGES)) {
  const [a, b, again] = await Promise.all([shoot(name, 'design'), shoot(name, 'packed'), shoot(name, 'design')]);
  for (let i = 0; i < POSES.length; i++) console.log(name, POSES[i].join(','), 'packed', JSON.stringify(await diff(a[i], b[i])), 'self', JSON.stringify(await diff(a[i], again[i])));
  const sheet = await browser.newPage({ viewport: { width: 350 * POSES.length, height: 700 } });
  await sheet.setContent(`<body style="margin:0;background:#000;font-size:0">${[a, b].map((row) => row.map((s) => `<img width=350 src="data:image/png;base64,${s.toString('base64')}">`).join('')).join('<br>')}`);
  await sheet.waitForLoadState('load');
  await sheet.screenshot({ path: path.join(out, `cmp-${name}.jpg`), type: 'jpeg', quality: 88 });
  await sheet.close();
}
await browser.close(); server.close();
