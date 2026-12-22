#!/usr/bin/env node
// Guard for the 3D album (ui/src/components/cards/album3d).
// Usage: node tools/check-album3d.mjs [--shots <dir>]
// Starts its own vite server on a free port, drives ui/dev/album3d.html in a headless browser,
// writes screenshots (default docs/qa/v050/album3d) and exits 1 when anything is off.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), UI = path.join(ROOT, 'ui');
const SRC = path.join(UI, 'src/components/cards/album3d'), DESIGN = '15aa967', DESIGN_DIR = 'docs/design/achievement-cards/album3d';
/** The app right before the back cover changed: cover and inside must still look exactly like this. */
const BEFORE = '01cafc6';
const at = process.argv.indexOf('--shots');
const shots = path.resolve(at > 0 ? process.argv[at + 1] : path.join(ROOT, 'docs/qa/v050/album3d'));
const LOCKED = [3, 8, 14, 20, 27, 31, 36];
const SAMPLES = ['演奏者', '2026.12.21', '授予', 'Awarded to'];
const t0 = Date.now();
let failed = 0;
const check = (name, ok, detail = '') => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`); };

/** Finds playwright: project deps, $PLAYWRIGHT_MODULE, then the npx cache. */
function loadPlaywright() {
  const dirs = [process.env.PLAYWRIGHT_MODULE, path.join(UI, 'node_modules/playwright')];
  for (const root of [path.join(process.env.LOCALAPPDATA || '', 'npm-cache', '_npx'), path.join(os.homedir(), '.npm', '_npx')]) {
    if (fs.existsSync(root)) dirs.push(...fs.readdirSync(root).map((d) => path.join(root, d, 'node_modules', 'playwright')));
  }
  for (const d of dirs) if (d && fs.existsSync(path.join(d, 'package.json'))) { try { return createRequire(path.join(d, 'package.json'))(d); } catch {} }
  console.error('playwright not found: set PLAYWRIGHT_MODULE=<path to node_modules/playwright>');
  process.exit(2);
}
async function launch(chromium) {
  const args = ['--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio', ...(process.platform === 'win32' ? ['--use-angle=d3d11'] : [])];
  for (const o of [{ channel: 'chrome' }, { channel: 'msedge' }, {}]) { try { return await chromium.launch({ headless: true, args, ...o }); } catch {} }
  console.error('no Chromium browser could be started');
  process.exit(2);
}
const freePort = () => new Promise((ok) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });

// ---- source ----
const files = fs.readdirSync(SRC).filter((f) => /\.tsx?$/.test(f)).map((f) => [f, fs.readFileSync(path.join(SRC, f), 'utf8')]);
const hits = files.flatMap(([f, s]) => [...SAMPLES, '集齐前 35 张'].filter((x) => s.includes(x)).map((x) => `${f}: ${x}`));
check('no sample player or date in the source', !hits.length, hits.join('; '));
for (const f of ['index.ts', 'Album3D.tsx', 'strings.ts', 'data.ts', 'emblems.ts']) {
  const s = files.find(([n]) => n === f)[1];
  check(`${f} does not import three statically`, !/^import (?!type).*from '(three|\.\/(model|album|cover))'/m.test(s));
}
const gitFile = (rev, file) => execFileSync('git', ['show', `${rev}:${file}`], { cwd: ROOT, maxBuffer: 1 << 26 });
const design = gitFile(DESIGN, `${DESIGN_DIR}/model.js`).toString('utf8');
const text = (b) => b.toString('utf8').replaceAll('\r\n', '\n');
for (const f of ['cormorant-300', 'cormorant-300i', 'cormorant-400i', 'noto-serif-sc-200', 'noto-serif-sc-300'].map((f) => `fonts/${f}.woff2`).concat('sign.png')) {
  check(`${f} is the design's file`, fs.readFileSync(path.join(SRC, f)).equals(gitFile(DESIGN, `${DESIGN_DIR}/${f}`)));
}
for (const f of ['OFL-CormorantGaramond.txt', 'OFL-NotoSerifSC.txt']) { // ui/public is copied into ui/dist as it is
  check(`licence ships with the app: ${f}`, text(fs.readFileSync(path.join(UI, 'public/licenses', f))) === text(gitFile(DESIGN, `${DESIGN_DIR}/fonts/${f}`)));
}
const THANKS = new Function(`return ${/export const THANKS = (\{[\s\S]*?\n\});/.exec(design)[1]}`)();

// ---- server and browser ----
const uiRequire = createRequire(path.join(UI, 'package.json'));
const viteEntry = path.join(path.dirname(uiRequire.resolve('vite/package.json')), 'dist/node/index.js');
const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'album3d-vite-'));
/** Serves the album's own sources as they were at BEFORE. */
const before = {
  name: 'album-before', enforce: 'pre',
  load(id) { const f = path.relative(SRC, id.split('?')[0]).replaceAll('\\', '/'); return /^[\w.]+\.tsx?$/.test(f) ? gitFile(BEFORE, `ui/src/components/cards/album3d/${f}`).toString('utf8') : undefined; },
};
const { createServer } = await import(pathToFileURL(viteEntry).href);
const serve = async (name, plugins) => {
  const port = await freePort();
  return (await createServer({
    root: UI, configFile: path.join(UI, 'vite.config.ts'), logLevel: 'error', cacheDir: path.join(cacheDir, name), plugins,
    server: { host: '127.0.0.1', port, strictPort: true, hmr: false, watch: null, open: false },
    optimizeDeps: { entries: ['dev/album3d.html'], include: ['three', 'three/examples/jsm/loaders/GLTFLoader.js', 'three/examples/jsm/libs/meshopt_decoder.module.js', 'react', 'react-dom', 'react-dom/client', 'react/jsx-dev-runtime', '@tauri-apps/api/core', '@tauri-apps/api/event'] },
  })).listen();
};
const [server, oldServer, browser] = await Promise.all([serve('now', []), serve('before', [before]), launch(loadPlaywright().chromium)]);
const base = (s) => `http://127.0.0.1:${s.config.server.port}`;
// Edges come out a little different on every graphics card: worth knowing when a picture is compared.
const gpu = await browser.newPage();
console.log('drawn by', await gpu.evaluate(() => { const gl = document.createElement('canvas').getContext('webgl2'); return gl ? gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER) : 'no WebGL'; }));
await gpu.close();

const problems = [], outside = [];
const isOutside = (u) => /^(https?|wss?):$/.test(u.protocol) && u.hostname !== '127.0.0.1';
async function bench(problems, { size = [1280, 800], from = server, at = '/dev/album3d.html?bench', ready = () => window.labReady, prepare } = {}) {
  const page = await browser.newPage({ viewport: { width: size[0], height: size[1] } });
  await page.route(isOutside, (r) => r.abort()); // offline: nothing but this machine answers
  page.on('request', (r) => { if (isOutside(new URL(r.url()))) outside.push(r.url()); });
  await prepare?.(page);
  page.setDefaultTimeout(30000);
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) problems.push(m.text()); });
  page.on('pageerror', (e) => problems.push('uncaught: ' + e.message));
  await page.addInitScript(() => {
    window.gls = []; window.drawn = []; window.signs = 0;
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...a) {
      const c = get.call(this, type, ...a);
      if (c && /webgl/.test(type) && !window.gls.includes(c)) window.gls.push(c);
      return c;
    };
    window.live = () => window.gls.filter((g) => !g.isContextLost()).length;
    const fill = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (s, x, y) {
      const w = this.measureText(s).width, l = this.textAlign === 'center' ? x - w / 2 : this.textAlign === 'right' ? x - w : x;
      window.drawn.push({ s, y, font: this.font, fits: l >= 0 && l + w <= this.canvas.width + 1 });
      return fill.call(this, s, x, y);
    };
    const draw = CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage = function (im, ...a) { if (/\/sign[^/]*\.png/.test(im.src ?? '')) window.signs += 1; return draw.call(this, im, ...a); };
  });
  await page.goto(base(from) + at);
  await page.waitForFunction(ready);
  return page;
}
const shot = (page, name) => page.screenshot({ path: path.join(shots, `${name}.jpg`), type: 'jpeg', quality: 88 });
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
/** Lines of the back cover, put together again from the pieces drawn in the back cover fonts. */
const backLines = (drawn) => { const by = new Map(); for (const d of drawn) if (/Album(Song|Latin)/.test(d.font)) by.set(d.y, (by.get(d.y) ?? '') + d.s); return [...by.values()]; };
const FACES = { zh: ['AlbumLatin 300 normal', 'AlbumSong 200 normal', 'AlbumSong 300 normal'], en: ['AlbumLatin 300 italic', 'AlbumLatin 400 italic'] };
const face = (font) => `${/Album\w+/.exec(font)?.[0]} ${/\b[1-9]00\b/.exec(font)?.[0] ?? 400} ${/italic/.test(font) ? 'italic' : 'normal'}`;
const loadedFaces = (page) => page.evaluate(() => [...document.fonts].filter((f) => /^Album/.test(f.family)).map((f) => `${f.family} ${f.weight === 'normal' ? 400 : f.weight} ${f.style}${f.status === 'loaded' ? '' : ' ' + f.status}`).sort());
/** Compares two pictures (base64) pixel by pixel: biggest and mean difference (0-255), share of pixels off by more than 8, number of channel values off by more than 40. */
const compare = (page, a, b) => page.evaluate(async (two) => {
  const [p, q] = await Promise.all(two.map(async (s) => { const im = await createImageBitmap(await (await fetch(`data:image/*;base64,${s}`)).blob()), c = new OffscreenCanvas(im.width, im.height).getContext('2d'); c.drawImage(im, 0, 0); return c.getImageData(0, 0, im.width, im.height); }));
  if (p.width !== q.width || p.height !== q.height) return { max: 255, mean: 255, off: 1, far: Infinity, size: [p.width, p.height, q.width, q.height] };
  let max = 0, sum = 0, off = 0, far = 0;
  for (let i = 0; i < p.data.length; i += 4) { const ch = [0, 1, 2].map((c) => Math.abs(p.data[i + c] - q.data[i + c])), d = Math.max(...ch); max = Math.max(max, d); sum += d; if (d > 8) off += 1; for (const v of ch) if (v > 40) far += 1; }
  return { max, mean: +(sum / (p.data.length / 4)).toFixed(4), off: +(off / (p.data.length / 4)).toFixed(6), far };
}, [a, b]);
const wantNotes = Array.from({ length: 36 }, (_, i) => [['on', 48 + i], ['off', 48 + i]]).flat();
const bare = (notes) => notes.map(([k, m]) => [k, m]);

/** Screenshots and fixed text, one page per language. */
async function looks(locale) {
  const page = await bench(problems), POSE = { closed: [22, 11, 0], open: [-10, -11, 1], back: [168, 4, 0] };
  await page.evaluate((o) => lab.mount(o), { locale, locked: LOCKED, sign: true });
  check(`${locale}: thanks text is the design's`, eq(await page.evaluate((l) => lab.strings[l].thanks, locale), THANKS[locale]));
  for (const [name, p] of Object.entries(POSE)) { await page.evaluate((p) => lab.album.pose(...p), p); await shot(page, `${name}-${locale}`); }
  const drawn = await page.evaluate(() => window.drawn);
  check(`${locale}: thanks lines are drawn on the back`, eq(backLines(drawn), THANKS[locale]), backLines(drawn).join(' | '));
  const loaded = await loadedFaces(page), used = [...new Set(drawn.filter((d) => /Album/.test(d.font)).map((d) => face(d.font)))].sort();
  check(`${locale}: back cover fonts are loaded and used`, eq(loaded, FACES[locale]) && eq(used, FACES[locale]), loaded.join(', '));
  check(`${locale}: every drawn text fits its plate`, drawn.length > 5 && drawn.every((d) => d.fits), drawn.filter((d) => !d.fits).map((d) => d.s).join(' | '));
  if (locale === 'en') check('en: nothing drawn in Chinese', !drawn.some((d) => /[\u4e00-\u9fff]/.test(d.s)));
  check(`${locale}: no sample value on screen`, !drawn.some((d) => SAMPLES.some((s) => d.s.includes(s))) && !(await page.evaluate((s) => s.some((x) => document.body.innerText.includes(x)), SAMPLES)));
  await page.evaluate(() => lab.dispose());

  await page.evaluate((o) => lab.mount(o), { locale, locked: LOCKED });
  await page.evaluate(() => lab.album.open());
  await page.keyboard.down('Shift'); await page.keyboard.press('Z'); await page.keyboard.up('Shift');
  const earned = await page.evaluate(() => document.querySelector('.alb-info span').textContent);
  await page.keyboard.press('x'); // third key, not earned
  const locked = await page.evaluate(() => document.querySelector('.alb-info span').textContent);
  const S = await page.evaluate((l) => lab.strings[l], locale);
  check(`${locale}: earned key shows its date`, earned === `002 / 036 · ${S.earned.replace('{date}', '2001.02.02')}`, earned);
  check(`${locale}: key not earned shows how to get it and still sounds`, locked.startsWith(`003 / 036 · ${S.locked.split('{how}')[0]}`) && !locked.includes('2001') && (await page.evaluate(() => lab.log.notes.some((n) => n[1] === 50))), locked);
  await page.waitForTimeout(500);
  await shot(page, `locked-info-${locale}`);
  const inside = await page.evaluate(() => [...document.querySelectorAll('.alb-info,.alb-btn,.alb-flip')].map((e) => e.getBoundingClientRect()).every((b, i, a) => b.left >= 0 && b.right <= innerWidth && (i === 0 || a[0].right <= b.left)));
  check(`${locale}: caption and buttons do not overlap`, inside);
  await page.evaluate(() => { window.drawn.length = 0; lab.dispose(); });

  await page.evaluate((o) => lab.mount(o), { locale, dates: false });
  const undated = await page.evaluate(() => window.drawn.map((d) => d.s));
  await page.evaluate(() => lab.album.open()); await page.keyboard.press('z');
  check(`${locale}: missing dates draw nothing`, !undated.some((s) => /\d{4}|undefined/.test(s)) && (await page.evaluate(() => document.querySelector('.alb-info span').textContent)) === '001 / 036');
  await page.evaluate(() => lab.dispose());
  await page.close();
}

/**
 * The back cover against the design's own page, drawn here and now: edges come out a little different
 * on another graphics card, so a picture taken elsewhere only compares on the card it was taken on.
 */
async function backMatches(locale) {
  const page = await bench(problems, { size: [1920, 1080] });
  await page.evaluate((o) => lab.mount(o), { locale, sign: true });
  await page.addStyleTag({ content: '.alb-btn,.alb-flip{display:none!important}' });
  const its = await bench(problems, { size: [1920, 1080], at: `/design/album3d.html?lang=${locale}`, ready: () => window.__album, prepare: (p) => p.route('**/design/**', (r) => {
    const file = new URL(r.request().url()).pathname.slice('/design/'.length);
    return r.fulfill({ body: gitFile(DESIGN, `${path.posix.dirname(DESIGN_DIR)}/${file}`), contentType: { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.woff2': 'font/woff2' }[path.extname(file)] ?? 'application/octet-stream' });
  }) });
  await its.addStyleTag({ content: '#tip,button,.alb-btn,.alb-flip{display:none!important}' });
  const look = async (p, album, name) => {
    await p.evaluate(`${album}.pose(180, -15, 0)`);
    return (await p.screenshot({ path: name && path.join(shots, name), type: 'jpeg', quality: 90 })).toString('base64');
  };
  const d = await compare(page, await look(page, 'lab.album', `back-design-${locale}.jpg`), await look(its, 'window.__album'));
  check(`${locale}: back cover is the design's, drawn side by side`, d.mean < .05 && d.off < .0005, JSON.stringify(d));
  // It must be able to tell: the same page turned by half a degree is not the same picture.
  await its.evaluate(() => window.__album.pose(180.5, -15, 0));
  const turned = await compare(page, await look(page, 'lab.album'), (await its.screenshot({ type: 'jpeg', quality: 90 })).toString('base64'));
  check(`${locale}: the back cover comparison notices half a degree`, turned.off > .0005, JSON.stringify(turned));
  await Promise.all([page.close(), its.close()]);
}

/** Cover and inside, from the front, against the app before the back cover changed. */
async function restUnchanged(locale) {
  const POSES = [[22, 11, 0], [0, -15, 0], [-35, 5, 0], [15, 0, .5], [-10, -11, 1], [35, 10, 1], [0, -45, 1]];
  const [now, old] = await Promise.all([server, oldServer].map((from) => bench(problems, { from })));
  // The graphics card is off by one level on a few pixels even between two pictures of one page, so
  // both sides take several, mounted anew each round, and one pair must be exactly alike: a real change never gives such a pair.
  const all = POSES.map(() => ({ max: 255, seen: [new Set(), new Set()] }));
  for (let round = 0; round < 5 && all.some((d) => d.max); round++) {
    await Promise.all([now, old].map((p, i) => p.evaluate((o) => { lab.dispose(); return lab.mount(o); }, { locale, locked: LOCKED, sign: i === 0 })));
    for (const [k, pose] of POSES.entries()) for (let n = 0; n < 4 && all[k].max; n++) {
      const [a, b] = await Promise.all([now, old].map(async (page, i) => { await page.evaluate((p) => lab.album.pose(...p), pose); const s = (await page.screenshot()).toString('base64'); all[k].seen[i].add(s); return s; }));
      all[k].max = [...all[k].seen[0]].some((s) => all[k].seen[1].has(s)) ? 0 : (await compare(now, a, b)).max || 1;
    }
  }
  check(`${locale}: cover and inside are unchanged (${POSES.length} angles)`, all.every((d) => d.max === 0), `biggest difference ${all.map((d) => d.max).join(' ')}`);
  check(`${locale}: the old album really is the old one`, !(await loadedFaces(old)).length && (await loadedFaces(now)).length > 0);
  await Promise.all([now.close(), old.close()]);
}

/** Fonts or signature missing, damaged or stuck: only a warning, the album opens and turns. */
async function broken(name, glob, answer, warnings) {
  const said = [], page = await bench(said, { prepare: (p) => p.route(glob, answer) }), locale = 'zh', t = Date.now(), dropped = [];
  page.on('requestfailed', (r) => dropped.push(r.url()));
  await page.evaluate((o) => lab.mount(o), { locale, sign: true });
  const ms = Date.now() - t, drawn = await page.evaluate(() => window.drawn);
  const moved = await page.evaluate(() => { const a = lab.album; a.open(); const o = a.isOpen; a.flip(true); const b = a.isBack; a.flip(false); a.close(); return [o, b, a.isBack, a.isOpen]; });
  const sign = await page.evaluate(() => !!lab.album.model.scene.getObjectByName('sign')), fonts = await loadedFaces(page);
  await page.evaluate(() => lab.album.pose(180, -15, 0)); await shot(page, `back-${name}`);
  const isFont = /woff2/.test(glob), warned = said.filter((s) => s.startsWith(isFont ? 'album font skipped' : 'album signature skipped')), other = said.filter((s) => !warned.includes(s) && !/^(Failed to load resource|Failed to decode downloaded font|OTS parsing error)/.test(s)); // the browser's own notes
  check(`${name}: album opens and turns, text is there`, eq(moved, [true, true, false, false]) && eq(backLines(drawn), THANKS[locale]) && ms < 7000, `up after ${ms} ms`);
  check(`${name}: the rest is still used`, isFont ? sign && !fonts.length : !sign && eq(fonts, FACES[locale]));
  if (name === 'fonts-stuck') check(`${name}: the stuck requests are cancelled`, dropped.filter((u) => /woff2/.test(u)).length === FACES[locale].length, dropped.length);
  check(`${name}: only warnings`, warned.length === warnings && !other.length, [warned.length, ...other].join(' | '));
  await page.evaluate(() => lab.dispose()); await page.close();
}

/** Closed while the fonts are on their way: no context is taken, nothing stays behind. */
async function closedWhileFontsLoad() {
  let go; const wait = new Promise((ok) => { go = ok; }), said = [], waiting = [];
  const page = await bench(said, { prepare: (p) => p.route('**/*.woff2', async (r) => { waiting.push(r.request().url()); await wait; await r.continue(); }) });
  const until = async (n) => { for (let i = 0; i < 100 && waiting.length < n; i++) await page.waitForTimeout(50); };
  await page.evaluate(() => lab.react({ sign: true })); await until(3);
  const during = await page.evaluate(() => [window.gls.length, !!document.querySelector('[role=status]')]);
  await page.evaluate(() => lab.unreact()); await page.waitForTimeout(100);
  // The pop-up owns its renderer and is closed the same way.
  await page.evaluate(() => lab.popup('en')); await until(5);
  await page.waitForFunction(() => window.gls.length === 1); await page.evaluate(() => lab.unreact()); await page.waitForTimeout(100);
  const gone = await page.evaluate(() => window.live());
  go(); await page.waitForTimeout(1200);
  const after = await page.evaluate(() => [window.gls.length, window.live(), !!document.querySelector('.alb,canvas')]);
  check('closing while fonts load: nothing is left, now or later', waiting.length === 5 && eq(during, [0, true]) && gone === 0 && eq(after, [1, 0, false]), JSON.stringify([waiting.length, during, gone, after]));
  check('closing while fonts load: no error', !said.length, said.join(' | '));
  await page.close();
}

/** The two real places: the collection of the app, and the pop-up. */
async function signedCollection() {
  const page = await bench(problems, { at: '/', ready: () => document.querySelector('.album-btn'), prepare: (p) => p.addInitScript(() => {
    const achievements = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`card_${String(i + 1).padStart(2, '0')}`, { unlocked_at: 981158400 }]));
    localStorage.setItem('laptoppiano_records_v1', JSON.stringify({ schema_version: 1, global: {}, achievements, songs: {} })); localStorage.setItem('laptoppiano_locale', 'zh');
  }) });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.click('.album-btn'); await page.click('.album-complete button'); await page.waitForSelector('.alb-flip');
  await page.click('.alb-flip'); await page.waitForTimeout(300); await shot(page, 'back-in-collection');
  check('collection: the album is signed, in its fonts', (await page.evaluate(() => window.signs)) > 0 && eq(await loadedFaces(page), FACES.zh));
  await page.close();
}
async function signedPopup() {
  const page = await bench(problems); await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.evaluate(() => lab.popup('en')); await page.waitForSelector('.unlock-canvas');
  await page.waitForFunction(() => lab.queue.view?.phase === 'settled'); await page.waitForTimeout(300);
  await page.mouse.move(440, 380); await page.mouse.down(); await page.mouse.move(840, 380, { steps: 8 }); await page.waitForTimeout(200); await page.mouse.up(); await page.waitForTimeout(100);
  await shot(page, 'back-in-popup');
  check('pop-up: the album is signed, in its fonts', (await page.evaluate(() => window.signs)) > 0 && eq(await loadedFaces(page), FACES.en));
  await page.evaluate(() => lab.unreact()); await page.close();
}

/** Signature: none, a test drawing, a broken file. */
async function signature() {
  const said = [], page = await bench(said), sum = {};
  for (const kind of ['none', 'test', 'broken']) {
    await page.evaluate((k) => lab.mount({ sign: k === 'none' ? undefined : k === 'test' ? lab.testSign() : 'data:image/png;base64,AAAA' }), kind);
    await page.evaluate(() => lab.album.pose(180, 0, 0));
    sum[kind] = (await page.screenshot({ clip: { x: 640, y: 400, width: 500, height: 300 } })).toString('base64');
    if (kind === 'test') await shot(page, 'back-sign-test');
    await page.evaluate(() => lab.dispose());
  }
  // Two pictures of one page can be a level apart (see restUnchanged), so these are compared by pixels, not as files.
  const same = await compare(page, sum.none, sum.broken), shown = await compare(page, sum.none, sum.test);
  check('signature: none and broken look the same', same.max <= 2, `biggest difference ${same.max}`);
  check('signature: test image shows', shown.far > 1000 && shown.far !== Infinity, `${shown.far} channel values off by more than 40, biggest ${shown.max}`);
  check('signature: a broken image only warns', said.length === 1 && said[0].includes('signature'), said.join(' | '));
  await page.close();
}

/** Playing, keys kept from the page, held notes, Esc. */
async function keys() {
  const page = await bench(problems), { log } = { log: () => page.evaluate(() => lab.log) };
  const clear = () => page.evaluate(() => { lab.log.notes.length = lab.log.outside.length = 0; });
  await page.evaluate(() => lab.react({ locked: [3, 36] }));
  await page.waitForSelector('.alb-btn');
  await page.keyboard.press('z');
  check('closed album does not sound', !(await log()).notes.length);
  await page.click('.alb-btn'); await page.waitForTimeout(100); await clear();
  const white = 'zxcvbnmasdfghjqwertyu', steps = [0, 2, 4, 5, 7, 9, 11];
  for (let i = 0; i < 36; i++) {
    const o = Math.floor(i / 12) * 7, n = steps.indexOf(i % 12), k = white[o + (n >= 0 ? n : steps.indexOf(i % 12 - 1))];
    if (n >= 0) await page.keyboard.press(k); else { await page.keyboard.down('Shift'); await page.keyboard.press(k.toUpperCase()); await page.keyboard.up('Shift'); }
  }
  let L = await log();
  check('keyboard: 36 keys press and release 48–83 in order', eq(bare(L.notes), wantNotes), `${L.notes.length} calls`);
  for (const k of ['Space', 'Enter', 'ArrowLeft', '1', 'p']) await page.keyboard.press(k);
  L = await log();
  check('keyboard: nothing reaches another listener', !L.outside.length, L.outside.slice(0, 5).join(', '));
  await page.keyboard.press('Control+z'); L = await log();
  check('keyboard: Ctrl combinations are left alone', L.outside.some((s) => s === 'keydown z') && L.notes.length === 72);

  // The reduced album is still, so every key can be clicked where it is drawn.
  await page.evaluate(() => lab.unreact()); await page.waitForTimeout(50); await clear();
  await page.evaluate(() => lab.mount({})); await page.evaluate(() => lab.album.open()); await page.waitForTimeout(200);
  for (let i = 0; i < 36; i++) await page.mouse.click(...(await page.evaluate((i) => lab.album.keyAt(i), i)));
  await page.waitForTimeout(600);
  L = await log(); const ons = L.notes.filter((n) => n[0] === 'on').map((n) => n[1]), offs = L.notes.filter((n) => n[0] === 'off').map((n) => n[1]);
  check('mouse: 36 keys sound once each and are released', eq(ons, wantNotes.filter((n) => n[0] === 'on').map((n) => n[1])) && eq([...offs].sort(), [...ons].sort()), `${ons.length} on, ${offs.length} off`);

  for (const [how, act] of [['closing the lid', () => page.evaluate(() => lab.album.close())], ['window blur', () => page.evaluate(() => window.dispatchEvent(new Event('blur')))], ['dispose', () => page.evaluate(() => lab.dispose())]]) {
    await page.evaluate(() => lab.album.open()); await page.waitForTimeout(60); await clear();
    await page.keyboard.down('a'); await act(); L = await log();
    check(`held key is released on ${how}`, eq(bare(L.notes), [['on', 60], ['off', 60]]), JSON.stringify(bare(L.notes)));
    await page.keyboard.up('a');
  }

  const state = () => page.evaluate(() => [document.querySelector('.alb-btn')?.textContent, document.querySelector('.alb-flip')?.textContent, lab.log.closed]);
  await page.evaluate(() => { lab.log.closed = 0; lab.react({}); }); await page.waitForSelector('.alb-btn');
  await page.click('.alb-btn'); await page.click('.alb-flip'); await page.waitForTimeout(100);
  const s0 = await state(); await page.keyboard.press('Escape'); const s1 = await state(); await page.keyboard.press('Escape'); const s2 = await state(); await page.keyboard.press('Escape'); await page.waitForTimeout(100); const s3 = await state();
  check('Esc: back → front → lid closed → leaves', eq([s0, s1, s2, s3], [['合上', '看正面', 0], ['合上', '看背面', 0], ['打开', '看背面', 0], [null, null, 1]]), JSON.stringify([s0, s1, s2, s3]));

  // Smallest window, longest text, with the exit button.
  await page.setViewportSize({ width: 1024, height: 640 });
  await page.evaluate(() => lab.react({ locale: 'en', locked: [34] })); await page.waitForSelector('.alb-btn');
  await page.click('.alb-btn'); await page.waitForTimeout(100); await page.keyboard.press('y'); await page.waitForTimeout(500);
  const boxes = await page.evaluate(() => [...document.querySelectorAll('.alb-info,button')].map((e) => { const b = e.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom]; }));
  const apart = boxes.every(([l, t, r, b], i) => l >= 0 && t >= 0 && r <= 1024 && b <= 640 && boxes.every((o, j) => i === j || r <= o[0] || o[2] <= l || b <= o[1] || o[3] <= t));
  check('1024×640: longest caption and all three buttons fit', boxes.length === 4 && apart, JSON.stringify(boxes.map((b) => b.map(Math.round))));
  await shot(page, 'small-window-en');
  await page.close();
}

/** Animated opening and turning, entrance light. */
async function motion() {
  const page = await bench(problems);
  await page.evaluate(() => lab.mount({ reduced: false }));
  await page.keyboard.down('z'); await page.keyboard.up('z');
  await page.evaluate(() => lab.album.open()); await page.waitForTimeout(700); await page.keyboard.press('z');
  const mid = await page.evaluate(() => [lab.log.notes.length, lab.album.model.lid.rotation.x]);
  await page.waitForTimeout(1500);
  const lit = await page.evaluate(() => [lab.album.model.lid.rotation.x, Math.max(...lab.album.model.keys.map((k) => k.u.glow.value))]);
  check('motion: lid swings, silent until open, then the keys light up', mid[0] === 0 && mid[1] < 0 && mid[1] > -1.7 && Math.abs(lit[0] + 98 * Math.PI / 180) < 1e-6 && lit[1] > .2, JSON.stringify([mid, lit]));
  await page.evaluate(() => lab.album.flip()); await page.waitForTimeout(2300);
  check('motion: turns over to the back while open', await page.evaluate(() => lab.album.isBack && lab.album.isOpen && document.querySelector('.alb-flip').textContent === lab.strings.zh.seeFront));
  await shot(page, 'back-open-zh');
  await page.evaluate(() => lab.dispose()); await page.close();
}

/** Provokes console messages on purpose, so they are not counted. Contexts, memory, closing while loading, lost context, scene lease, cover object. */
async function resources() {
  const page = await bench([]), cdp = await page.context().newCDPSession(page), live = () => page.evaluate(() => window.live());
  const heap = async () => {
    await page.evaluate(() => { window.gls.length = window.drawn.length = 0; });
    await cdp.send('HeapProfiler.collectGarbage'); await cdp.send('HeapProfiler.collectGarbage');
    return (await cdp.send('Runtime.getHeapUsage')).usedSize / 1048576;
  };
  const cycle = async () => {
    const up = await page.evaluate(async () => { await lab.mount({}); lab.album.open(); await new Promise((ok) => setTimeout(ok, 60)); const n = window.live(), r = lab.album.renderer; lab.album.close(); lab.dispose(); return [n, window.live(), r.info.memory.geometries, r.info.memory.textures]; });
    return up;
  };
  const rows = []; let base = 0;
  for (let i = 0; i < 10; i++) { rows.push(await cycle()); if (i === 2) base = await heap(); }
  const end = await heap();
  check('10 rounds: one context while up, none after, GPU objects freed', rows.every((r) => eq(r, [1, 0, 0, 0])), JSON.stringify(rows.at(-1)));
  check('10 rounds: memory does not grow', end - base < 3, `${base.toFixed(1)} → ${end.toFixed(1)} MB (after round 3 → 10)`);

  for (const ms of [0, 60, 200]) {
    await page.evaluate(() => lab.react({})); await page.waitForTimeout(ms); await page.evaluate(() => lab.unreact()); await page.waitForTimeout(1200);
    check(`closing ${ms} ms into loading leaves nothing`, (await live()) === 0 && (await page.evaluate(() => !document.querySelector('.alb,canvas'))));
  }
  await page.evaluate(() => lab.react({})); await page.waitForSelector('.alb-btn'); await page.click('.alb-btn'); await page.waitForTimeout(60); await page.keyboard.down('a');
  await page.evaluate(() => { lab.log.notes.length = 0; window.gls.at(-1).getExtension('WEBGL_lose_context').loseContext(); });
  await page.waitForSelector('#fallback');
  check('lost context: fallback shows, held note released, nothing left', (await live()) === 0 && eq(bare((await page.evaluate(() => lab.log)).notes), [['off', 60]]));
  await page.keyboard.up('a'); await page.evaluate(() => { lab.log.closed = 0; }); await page.keyboard.press('Escape');
  check('lost context: Esc still leaves', (await page.evaluate(() => lab.log.closed)) === 1); await page.waitForTimeout(50);

  await page.evaluate(() => lab.react({})); await page.waitForSelector('.alb-btn');
  await page.evaluate(() => { lab.acquireScene(() => {}).release(); }); await page.waitForSelector('#fallback');
  check('another 3D scene takes over: album is gone', (await live()) === 0); await page.evaluate(() => lab.unreact()); await page.waitForTimeout(50);

  check('cover object builds', await page.evaluate(() => lab.cover({}))); await shot(page, 'cover-object');
  const left = await page.evaluate(() => [lab.dropCover(), window.live()]);
  check('cover object frees everything', eq(left, [{ geometries: 0, textures: 0 }, 0]), JSON.stringify(left));

  await page.evaluate(() => { HTMLCanvasElement.prototype.getContext = ((g) => function (t, ...a) { return /webgl/.test(t) ? null : g.call(this, t, ...a); })(HTMLCanvasElement.prototype.getContext); lab.react({}); });
  await page.waitForSelector('#fallback'); check('no WebGL: fallback shows', true);
  await page.close();
}

try {
  fs.mkdirSync(shots, { recursive: true });
  await Promise.all([looks('zh'), looks('en'), signature(), broken('fonts-stuck', '**/*.woff2', () => {}, 3), closedWhileFontsLoad()]);
  await Promise.all([backMatches('zh'), backMatches('en'), broken('fonts-missing', '**/*.woff2', (r) => r.abort(), 3), broken('fonts-damaged', '**/*.woff2', (r) => r.fulfill({ contentType: 'font/woff2', body: 'not a font' }), 3)]);
  await Promise.all([restUnchanged('zh'), restUnchanged('en'), broken('sign-missing', '**/sign.png*', (r) => r.abort(), 1), broken('sign-damaged', '**/sign.png*', (r) => r.fulfill({ contentType: 'image/png', body: 'not a picture' }), 1), signedCollection(), signedPopup()]);
  await keys();
  await motion();
  check('no console errors or warnings', !problems.length, [...new Set(problems)].slice(0, 5).join(' | '));
  await resources();
  check('offline: no request leaves this machine', !outside.length, [...new Set(outside)].join(' '));
} catch (e) {
  check('ran to the end', false, e.stack);
} finally {
  await browser.close();
  await Promise.all([server.close(), oldServer.close()]);
  fs.rmSync(cacheDir, { recursive: true, force: true });
}
console.log(`\n${failed ? failed + ' failed' : 'all passed'} in ${((Date.now() - t0) / 1000).toFixed(0)} s; screenshots in ${shots}`);
process.exit(failed ? 1 : 0);
