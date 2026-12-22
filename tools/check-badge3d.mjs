// 3D 徽章自动检查：自己起 vite（空闲端口）+ 无头浏览器，不弹窗、不出声。任一项不符退出码非 0。
// 用法：node tools/check-badge3d.mjs      截图写到 docs/qa/v050/badge3d/
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ui = path.join(root, 'ui');
const KINDS = ['heart', 'run', 'orbit'];

/** Dev server on a free port plus a headless page on ui/dev/badge3d.html. */
export async function openLab() {
  const npx = path.join(process.env.LOCALAPPDATA || os.homedir(), 'npm-cache', '_npx');
  const home = process.env.PLAYWRIGHT_MODULE || fs.readdirSync(npx).map((d) => path.join(npx, d, 'node_modules', 'playwright')).find((p) => fs.existsSync(path.join(p, 'package.json')));
  const { chromium } = createRequire(path.join(home, 'package.json'))(home);
  const { createServer } = await import(pathToFileURL(path.join(ui, 'node_modules/vite/dist/node/index.js')).href);
  const port = await new Promise((ok, no) => {
    const s = net.createServer().once('error', no).listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); });
  });
  const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'badge3d-vite-'));
  const server = await createServer({
    root: ui, cacheDir, logLevel: 'error', configFile: path.join(ui, 'vite.config.ts'),
    server: { host: '127.0.0.1', port, strictPort: true, hmr: false },
    // Known up front, otherwise vite finds them late and reloads the page mid-test.
    optimizeDeps: { entries: ['dev/badge3d.html'], include: ['react', 'react-dom', 'react-dom/client', 'react/jsx-dev-runtime', 'three', 'three/examples/jsm/loaders/GLTFLoader.js', 'three/examples/jsm/libs/meshopt_decoder.module.js'] },
  });
  let browser;
  const close = async () => {
    await browser?.close();
    await server.close();
    fs.rmSync(cacheDir, { recursive: true, force: true });
  };
  try {
    await server.listen();
    const options = { headless: true, args: ['--mute-audio', '--enable-precise-memory-info', '--js-flags=--expose-gc'] };
    browser = await chromium.launch({ ...options, channel: 'chrome' }).catch(() => chromium.launch(options));
    const page = await browser.newPage({ viewport: { width: 700, height: 700 } });
    const log = [];
    page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) log.push(m.text()); });
    await page.goto(`http://127.0.0.1:${port}/dev/badge3d.html`);
    await page.waitForFunction('window.labReady', null, { timeout: 60000 });
    return { page, log, close };
  } catch (e) {
    await close();
    throw e;
  }
}

async function main() {
  const shots = path.join(root, 'docs/qa/v050/badge3d');
  fs.mkdirSync(shots, { recursive: true });
  const started = Date.now();
  let failed = 0;
  const check = (name, ok, detail = '') => {
    if (!ok) failed++;
    console.log(`${ok ? '通过' : '失败'}  ${name}${detail === '' ? '' : `  ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`);
  };
  const { page, log, close } = await openLab();
  const lab = (fn, ...args) => page.evaluate(([f, a]) => window.lab[f](...a), [fn, args]);
  const zero = (m) => m.geometries === 0 && m.textures === 0;

  // Made-up values that only live in this file.
  const names = { heart: ['心曲', 'HEART SONG'], run: ['千连', 'THOUSAND RUN'], orbit: ['星轨', 'STAR ORBIT'] };
  const full = (kind, locale) => ({
    locale, name: names[kind][locale === 'zh' ? 0 : 1], no: `0${34 + KINDS.indexOf(kind)}`, date: '2001.02.03',
    song: locale === 'zh' ? '测试曲目甲' : 'Test Piece A', score: locale === 'zh' ? '测试 12%' : 'Test 12%',
  });
  const long = '一首名字特别特别长而且怎么缩小都放不下的测试曲目第二乐章很慢的慢板';

  try {
    // 1. Pictures: front, both languages, missing rows, long title.
    const sheet = async (file, width, height, items) => {
      const urls = [];
      for (const item of items) {
        const { url, memory } = await lab('still', { width, height, scale: 2, background: '#0a080c', ...item });
        if (!zero(memory)) check(`${file} 释放后显存计数归零`, false, memory);
        urls.push(url);
      }
      const data = await page.evaluate(async ([list, w, h]) => {
        const c = document.createElement('canvas'), x = c.getContext('2d');
        c.width = w * list.length; c.height = h;
        for (const [i, src] of list.entries()) { const img = new Image(); img.src = src; await img.decode(); x.drawImage(img, i * w, 0); }
        return c.toDataURL('image/jpeg', 0.88);
      }, [urls, width, height]);
      fs.writeFileSync(path.join(shots, file), Buffer.from(data.split(',')[1], 'base64'));
    };
    for (const kind of KINDS) {
      for (const locale of ['zh', 'en']) {
        const cert = full(kind, locale);
        await sheet(`${kind}-${locale}.jpg`, 700, 700, [{ kind, cert }, { kind, cert, yaw: 180 }]);
      }
      const name = names[kind][0];
      await sheet(`${kind}-partial.jpg`, 600, 600, [
        { locale: 'zh', name },
        { locale: 'zh', name, no: '034', date: '2001.02.03' },
        { locale: 'zh', name, no: '034', date: '2001.02.03', song: long },
        { locale: 'en', name: names[kind][1], song: 'An Unreasonably Long Test Title That Never Fits, Op. 1 No. 2 in Nothing Major' },
      ].map((cert) => ({ kind, cert, yaw: 180, zoom: 1.8 })));
    }
    check('截图：三枚中英文、缺字段、超长曲名', true, path.relative(root, shots));
    await lab('settle');

    // 2. Text layout: only given rows are printed, and nothing leaves the plate.
    const layout = await page.evaluate(async ([kinds, long, names]) => {
      const { drawCert, PLATES } = await import('/src/components/cards/badge3d/cert.ts');
      const proto = CanvasRenderingContext2D.prototype, real = proto.fillText;
      let rows = [];
      proto.fillText = function (s, x, y) { rows.push({ s, y, w: this.measureText(s).width }); real.call(this, s, x, y); };
      const bad = [];
      try {
        for (const kind of kinds) for (let mask = 0; mask < 16; mask++) for (const song of ['Abc', long, 'W'.repeat(90)]) {
          const cert = { locale: 'zh', name: 'N' }, want = ['✦', 'N'];
          if (mask & 1) { cert.song = song; want.push(song); }
          if (mask & 2) { cert.score = 'S'; want.push('S'); }
          if (mask & 4) cert.date = 'D';
          if (mask & 8) cert.no = '0';
          const foot = [mask & 4 && 'D', mask & 8 && 'No.0'].filter(Boolean);
          want.push(...(PLATES[kind].joined ? (foot.length ? [foot.join('  ·  ')] : []) : foot));
          rows = []; drawCert(kind, cert);
          const got = rows.filter((_, i) => i % 2);
          const same = got.length === want.length && got.every((r, i) => r.s === want[i] || (want[i] === song && r.s.endsWith('…') && song.startsWith(r.s.slice(0, -1).trimEnd())));
          const inside = got.every((r) => r.y > 0 && r.y < PLATES[kind].size[1] && r.w <= PLATES[kind].room(r.y) + 1);
          if (!same || !inside) bad.push([kind, mask, got]);
        }
        // Real card names always show in full.
        for (const kind of kinds) for (const name of names[kind]) {
          rows = []; drawCert(kind, { locale: 'zh', name });
          if (!rows.some((r) => r.s === name)) bad.push([kind, name, rows]);
        }
      } finally { proto.fillText = real; }
      return bad;
    }, [KINDS, long, names]);
    check('证书只印给了的行，超长不出边，卡名不截断', layout.length === 0, layout.slice(0, 2));

    // 3. The real component: opens, turns by drag and arrow keys, reduced motion stays still.
    const pixels = async () => (await page.screenshot()).toString('base64');
    const cert = full('heart', 'zh');
    await lab('show', 'heart', cert, true);
    check('加载中显示后备卡面', (await lab('state')).fallback);
    check('加载完换成画布', await lab('until', 'canvas'));
    await page.waitForTimeout(300);
    const still = await pixels();
    await page.waitForTimeout(1800);
    check('减弱动态效果：没有自动转动', (await pixels()) === still);
    await page.keyboard.press('Tab');
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(200);
    const turned = await pixels();
    await page.waitForTimeout(500);
    check('方向键能转，减弱动态效果时没有惯性', turned !== still && (await pixels()) === turned);
    await page.mouse.move(350, 350); await page.mouse.down();
    await page.mouse.move(430, 350, { steps: 4 }); await page.mouse.up();
    await page.waitForTimeout(200);
    const dragged = await pixels();
    await page.waitForTimeout(500);
    check('拖动能转，松手立刻停', dragged !== turned && (await pixels()) === dragged);
    await page.setViewportSize({ width: 500, height: 640 });
    await page.waitForTimeout(300);
    const size = await page.evaluate(() => { const c = document.querySelector('canvas'), b = c.getBoundingClientRect(), k = Math.min(devicePixelRatio, 1.5); return [c.width / k, c.height / k, b.width, b.height]; });
    check('跟着窗口改大小', size.join() === '500,640,500,640', size);
    await page.setViewportSize({ width: 700, height: 700 });

    await lab('show', 'heart', cert, false);
    await lab('until', 'canvas');
    const before = await pixels();
    await page.waitForTimeout(1800);
    check('平时停一会儿会自己轻摆', (await pixels()) !== before);

    // 4. Hidden page: no frames.
    const frames = await page.evaluate(async () => {
      const real = WebGL2RenderingContext.prototype.drawElements; let n = 0;
      WebGL2RenderingContext.prototype.drawElements = function (...a) { n++; return real.apply(this, a); };
      const nap = (ms) => new Promise((ok) => setTimeout(ok, ms));
      const flip = async (hidden) => { Object.defineProperty(document, 'hidden', { configurable: true, value: hidden }); document.dispatchEvent(new Event('visibilitychange')); await nap(100); n = 0; await nap(400); return n; };
      const off = await flip(true), on = await flip(false);
      delete document.hidden; WebGL2RenderingContext.prototype.drawElements = real;
      return { off, on };
    });
    check('页面隐藏时停帧，回来继续', frames.off === 0 && frames.on > 0, frames);

    // 5. Lost context.
    await lab('lose');
    check('上下文丢失后换回后备卡面', await lab('until', 'fallback', 3000));
    await lab('hide');
    const afterLoss = await lab('settle');
    check('丢失后也释放干净', afterLoss.live === 0 && afterLoss.memory.every(zero), afterLoss);

    // 6. Another 3D scene takes over: the first one falls back, one context stays.
    await lab('show', 'heart', cert);
    await lab('until', 'canvas');
    const taken = await page.evaluate(async (c) => {
      const box = document.createElement('div'); box.style.cssText = 'position:fixed;inset:0'; document.body.append(box);
      const second = await window.lab.mountBadge(box, { kind: 'orbit', cert: c, reduced: true, onLost() {} });
      const state = window.lab.state(), live = window.lab.live();
      second.dispose(); second.dispose(); box.remove();
      return { ...state, live, after: window.lab.live() };
    }, cert);
    check('被别的 3D 场景顶掉：换回后备，只留一个上下文', taken.fallback && taken.canvas === 0 && taken.live === 1 && taken.after === 0, taken);
    await lab('hide');
    await lab('settle');

    // 7. Ten opens and closes of each badge.
    const heap = () => page.evaluate(async () => { for (let i = 0; i < 4; i++) { window.gc?.(); await new Promise((ok) => setTimeout(ok, 60)); } return performance.memory.usedJSHeapSize / 1048576; });
    for (const kind of KINDS) {
      const c = full(kind, 'en'), heaps = [];
      let opened = 0, clean = true, live = 0;
      for (let i = 0; i < 10; i++) {
        await lab('show', kind, c);
        if (await lab('until', 'canvas')) opened++;
        await lab('hide');
        const s = await lab('settle');
        live += s.live; clean &&= s.memory.length > 0 && s.memory.every(zero);
        if (i === 2 || i === 9) heaps.push(await heap());
      }
      check(`${kind} 开关 10 次：都打开过，活着的上下文 0，显存计数归零`, opened === 10 && live === 0 && clean, { opened, live, clean });
      check(`${kind} JS 堆没有持续涨`, heaps[1] - heaps[0] < 5, heaps.map((h) => `${h.toFixed(1)} MB`).join(' → '));
    }

    // 8. Open and close at once, at different stages of loading.
    for (const wait of [0, 0, 5, 20, 40, 80, 120, 160, 200, 260, 320]) {
      await page.evaluate(async ([c, ms]) => { window.lab.show('orbit', c); if (ms) await new Promise((ok) => setTimeout(ok, ms)); window.lab.hide(); }, [cert, wait]);
    }
    await page.waitForTimeout(1000);
    const rapid = await lab('settle');
    check('连点打开又立刻关：没有残留', rapid.live === 0 && rapid.memory.every(zero), { renderers: rapid.memory.length, live: rapid.live });

    // 9. Broken downloads and no WebGL.
    check('正常流程没有报错或警告', log.filter((t) => !/Context Lost/i.test(t)).length === 0, log.filter((t) => !/Context Lost/i.test(t)).slice(0, 3));
    for (const [name, reply] of [['模型 404', { status: 404, body: '' }], ['模型路径返回网页', { status: 200, contentType: 'text/html', body: '<!doctype html>' }], ['模型只有半截', { status: 200, body: Buffer.concat([Buffer.from('glTF'), Buffer.alloc(40)]) }]]) {
      await page.route('**/badges/*.bin', (r) => r.fulfill(reply));
      await lab('show', 'run', cert);
      await page.waitForTimeout(500);
      const s = await lab('state');
      check(`${name}：显示后备卡面，不建渲染器`, s.fallback && s.canvas === 0 && (await lab('made')) === 0, s);
      await lab('hide');
      await page.unroute('**/badges/*.bin');
    }
    await page.evaluate(() => { const real = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (t, ...a) { return t.startsWith('webgl') ? null : real.call(this, t, ...a); }; });
    await lab('show', 'run', cert);
    await page.waitForTimeout(1500);
    const none = await lab('state');
    check('没有 WebGL：显示后备卡面', none.fallback && none.canvas === 0, none);
    await lab('hide');

    const problems = await page.evaluate(() => window.lab.problems);
    check('没有未处理的异常', problems.length === 0, problems.slice(0, 3));
  } finally {
    await close();
  }
  console.log(`${failed ? `${failed} 项失败` : '全部通过'}，用时 ${((Date.now() - started) / 1000).toFixed(0)} 秒`);
  process.exitCode = failed ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
