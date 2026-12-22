// v0.5.0 端到端检查（PLAN-v050 §8 第 1、3–10 条）：自己起 vite（空闲端口）+ 无头浏览器，不弹窗、不出声。
// 用法：node tools/e2e-v050.mjs [分段名...]      任一项不符退出码非 0；截图写到 docs/qa/v050/popup/
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ui = path.join(root, 'ui');
const shots = path.join(root, 'docs/qa/v050/popup');
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? '通过' : '失败'}  ${name}${detail === '' ? '' : `  ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`);
};

// ---------- 服务和浏览器 ----------

/** Mounts the real pop-up alone, so single cards can be shown without playing a song first. */
const LAB = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import '/src/styles/studio.css';
import { UnlockPopup } from '/src/components/cards/unlock/UnlockPopup.tsx';
import { useUnlockQueue } from '/src/components/cards/useUnlockQueue.ts';
import { acquireScene } from '/src/components/cards/sceneLease.ts';
const h = React.createElement;
function Lab() {
  const { queue, view } = useUnlockQueue();
  const [props, setProps] = React.useState({ locale: 'zh', achievements: {}, songs: {}, volume: 0 });
  window.lab = {
    queue, setProps, evict: () => acquireScene(() => {}).release(),
    show: (ids, extra = {}) => { setProps((p) => ({ ...p, ...extra })); queue.enqueue(ids, { source: 'result', now: performance.now(), unsaved: extra.unsaved }); },
  };
  return h(React.Fragment, null, h('button', { className: 'album-btn', style: { position: 'fixed', right: 20, top: 10 } }, 'album'), h(UnlockPopup, { ...props, queue, view }));
}
createRoot(document.getElementById('root')).render(h(React.StrictMode, null, h(Lab)));
`;
const labPlugin = {
  name: 'unlock-lab',
  resolveId: (id) => (id === '/unlock-lab.js' ? id : undefined),
  load: (id) => (id === '/unlock-lab.js' ? LAB : undefined),
  configureServer: (server) => {
    server.middlewares.use('/unlock-lab.html', async (_req, res) => {
      res.setHeader('content-type', 'text/html');
      res.end(await server.transformIndexHtml('/unlock-lab.html', '<!doctype html><html><head><meta charset="utf-8"><link rel="icon" href="data:,"></head><body><div id="root"></div><script type="module" src="/unlock-lab.js"></script></body></html>'));
    });
  },
};

/** The real app with a save already in the browser. */
async function openApp(env, { achievements = {}, songs = {}, global = {}, locale = 'zh', raw, noWebGL = false, unreadable = false, ...options } = {}) {
  const page = await newPage(env, {
    ...options,
    init: ({ save, locale, noWebGL, unreadable }) => {
      if (!sessionStorage.getItem('seeded')) {
        sessionStorage.setItem('seeded', '1');
        if (save !== null) localStorage.setItem('laptoppiano_records_v1', save);
        localStorage.setItem('laptoppiano_locale', locale);
      }
      if (unreadable) {
        const read = Storage.prototype.getItem;
        Storage.prototype.getItem = function (key) { if (key === 'laptoppiano_records_v1') throw new Error('unreadable'); return read.call(this, key); };
      }
      window.contexts = [];
      const get = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
        if (noWebGL && /webgl/.test(type)) return null;
        const c = get.call(this, type, ...rest);
        if (c && /webgl/.test(type) && !window.contexts.includes(c)) window.contexts.push(c);
        return c;
      };
    },
    arg: { save: raw === undefined ? JSON.stringify({ schema_version: 1, global, achievements, songs }) : raw, locale, noWebGL, unreadable },
  });
  await page.goto(`${env.base}/`);
  await page.waitForSelector('.album-btn', { timeout: 60000 });
  return page;
}
const openCollection = async (page) => {
  await page.locator('.album-btn').click();
  await page.waitForSelector('.album-grid', { timeout: 15000 });
};

async function open() {
  const npx = path.join(process.env.LOCALAPPDATA || os.homedir(), 'npm-cache', '_npx');
  const home = process.env.PLAYWRIGHT_MODULE || fs.readdirSync(npx).map((d) => path.join(npx, d, 'node_modules', 'playwright')).find((p) => fs.existsSync(path.join(p, 'package.json')));
  const { chromium } = createRequire(path.join(home, 'package.json'))(home);
  const { createServer } = await import(pathToFileURL(path.join(ui, 'node_modules/vite/dist/node/index.js')).href);
  const port = await new Promise((ok, no) => {
    const s = net.createServer().once('error', no).listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); });
  });
  const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'e2e-v050-vite-'));
  const server = await createServer({
    root: ui, cacheDir, logLevel: 'error', configFile: path.join(ui, 'vite.config.ts'), plugins: [labPlugin],
    server: { host: '127.0.0.1', port, strictPort: true, hmr: false },
    optimizeDeps: { entries: ['index.html'], include: ['react', 'react-dom', 'react-dom/client', 'react/jsx-dev-runtime', 'three', 'three/examples/jsm/loaders/GLTFLoader.js', 'three/examples/jsm/libs/meshopt_decoder.module.js'] },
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
    return { browser, base: `http://127.0.0.1:${port}`, close };
  } catch (e) {
    await close();
    throw e;
  }
}

/** A page of its own with an error log; `init` runs before the app. */
async function newPage({ browser }, { init, arg, ...options } = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...options });
  const page = await context.newPage();
  page.errors = [];
  page.on('console', (m) => { if (m.type() === 'error' && !m.location().url.endsWith('/favicon.ico')) page.errors.push(`${m.text()} ${m.location().url}`); });
  page.on('pageerror', (e) => page.errors.push(String(e)));
  if (init) await page.addInitScript(init, arg);
  return page;
}

const NOW = Math.floor(new Date(2026, 11, 22, 12).getTime() / 1000);
const CERT = { song_title: '测试曲目甲', score: 4321, stars: 2 };
const view = (page) => page.evaluate(() => window.lab.queue.view);
const phase = (page, want, timeout = 20000) => page.waitForFunction((p) => (window.lab.queue.view?.phase ?? null) === p, want, { timeout, polling: 30 });

async function openLab(env, options) {
  const page = await newPage(env, options);
  await page.goto(`${env.base}/unlock-lab.html`);
  await page.waitForFunction('window.lab', null, { timeout: 60000 });
  return page;
}
/** The card has been painted and the 350 ms without keys are over. */
const keysCount = async (page) => {
  await page.evaluate(() => new Promise((ok) => { let frames = 4; const next = () => (frames-- ? requestAnimationFrame(next) : ok()); next(); }));
  await sleep(400);
};
const show = (page, ids, extra = {}) => page.evaluate(([i, x]) => window.lab.show(i, x), [ids, extra]);
const owned = (...ids) => Object.fromEntries(ids.map((id) => [id, { unlocked_at: NOW, cert: CERT }]));
/** 全册 comes up with the other 36 already in hand: its keys are lit. */
const everyCard = async (env) => owned(...(await tiers(env)).all);

// ---------- 分段 ----------

const parts = {
  /** Pictures of all four tiers and 全册, for eyes. */
  async pictures(env) {
    fs.mkdirSync(shots, { recursive: true });
    const { bronze, silver, gold } = await tiers(env);
    await Promise.all([['zh', bronze, 'bronze'], ['en', silver, 'silver'], ['zh', gold, 'gold'], ['zh', 'card_34', 'heart'], ['en', 'card_35', 'run'], ['zh', 'card_37', 'orbit'], ['zh', 'card_36', 'album']].map(async ([locale, id, name]) => {
      const page = await openLab(env);
      const t0 = Date.now();
      await show(page, [id], { locale, achievements: id === 'card_36' ? await everyCard(env) : owned(id), unsaved: name === 'gold' || name === 'run' });
      await page.waitForFunction(() => window.lab.queue.view && (!document.querySelector('.prism') || document.querySelector('.prism').dataset.stage !== 'loading'), null, { timeout: 30000, polling: 30 });
      const loaded = Date.now() - t0;
      const mids = { bronze: [500, 900], silver: [500, 900], gold: [400, 900, 1500] }[name] ?? [900, 2800, 3500, 4000, 4700];
      const started = Date.now();
      for (const [i, at] of mids.entries()) {
        await sleep(Math.max(0, started + at - Date.now()));
        await page.screenshot({ path: path.join(shots, `${name}-${i + 1}.jpg`), type: 'jpeg', quality: 80 });
      }
      await phase(page, 'settled');
      await sleep(500);
      await page.screenshot({ path: path.join(shots, `${name}-settled.jpg`), type: 'jpeg', quality: 85 });
      const stage = await page.evaluate(() => document.querySelector('.prism')?.dataset.stage);
      check(`${name} 演出走完，无报错`, page.errors.length === 0 && (stage === undefined || stage === 'scene'), { loaded, stage, errors: page.errors });
      await page.context().close();
    }));
  },
  /** Collecting, keys, reduced motion, 3D failure and leaks, on the pop-up alone. */
  async popup(env) {
    const { bronze, silver, gold } = await tiers(env);
    const run = async (name, options, fn) => {
      const page = await openLab(env, options);
      await fn(page).catch((e) => check(`${name} 跑完`, false, String(e).slice(0, 400)));
      await page.context().close();
    };
    const ready = (page) => page.waitForFunction(() => window.lab.queue.view && (!document.querySelector('.prism') || document.querySelector('.prism').dataset.stage !== 'loading'), null, { timeout: 30000, polling: 30 });
    const spy = (page) => page.evaluate(() => { window.leaks = []; for (const t of ['keydown', 'keyup']) window.addEventListener(t, (e) => window.leaks.push(`${t}:${e.key}`)); });
    const stage = (page) => page.evaluate(() => document.querySelector('.prism')?.dataset.stage ?? null);

    await Promise.all([
      ...['zh', 'en'].map((locale) => run(`全册弹窗平面卡 ${locale}`, { init: () => { const get = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (t, ...r) { return /webgl/.test(t) ? null : get.call(this, t, ...r); }; } }, async (page) => {
        await show(page, ['card_36'], { locale, achievements: await everyCard(env) });
        await page.waitForSelector('.unlock-card.flat svg', { timeout: 20000, state: 'attached' });
        const text = await page.evaluate(() => document.querySelector('.unlock-card.flat').textContent);
        check(`全册弹窗平面卡 ${locale}：条件是定义里的 36 张`, text.includes(locale === 'zh' ? '集齐 36 张' : 'Collect all 36') && !/35/.test(text), text.replace(/\s+/g, ' ').slice(-160));
      })),
      run('四种收下方式', {}, async (page) => {
        await spy(page);
        for (const key of ['Escape', 'Enter', ' ', 'click']) {
          const act = () => (key === 'click' ? page.mouse.click(200, 300) : page.keyboard.press(key));
          await show(page, [gold], { achievements: owned(gold) });
          if (key === 'click') await phase(page, 'show');
          else {
            // The page is kept busy for 600 ms right after the card is put in: a key that waited that long is still too early, nobody has seen the card.
            const early = await page.evaluate((k) => new Promise((ok) => {
              const put = () => {
                if (!document.querySelector('[data-card]')) return;
                seen.disconnect();
                for (const end = performance.now() + 600; performance.now() < end;);
                for (const type of ['keydown', 'keyup']) (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent(type, { key: k, code: k === ' ' ? 'Space' : k, bubbles: true, cancelable: true }));
                const now = window.lab.queue.view?.phase;
                ok(now);
              };
              const seen = new MutationObserver(put);
              seen.observe(document.body, { childList: true, subtree: true });
              put();
            }), key);
            check(`${JSON.stringify(key)} 画面出来前和刚出现时不算`, early === 'show', early);
          }
          await keysCount(page);
          await act();
          check(`${JSON.stringify(key)} 第一下跳到定格`, (await view(page))?.phase === 'settled', await view(page));
          await act();
          await phase(page, null);
        }
        check('弹窗期间按键一个都没漏到页面', (await page.evaluate(() => window.leaks)).length === 0, await page.evaluate(() => window.leaks));
        await page.keyboard.press('a');
        check('收完后按键恢复', (await page.evaluate(() => window.leaks)).join() === 'keydown:a,keyup:a');
        // Held over the end: the rest of the same press stays swallowed.
        await show(page, [gold]);
        await phase(page, 'settled');
        await page.evaluate(() => { window.leaks = []; });
        await page.keyboard.down('Escape');
        await phase(page, null);
        await page.keyboard.down('Escape');
        await page.keyboard.up('Escape');
        check('按住收下的那一下，松开前都不会传给页面', (await page.evaluate(() => window.leaks)).length === 0);
      }),
      run('角落小卡', {}, async (page) => {
        await show(page, [silver, bronze], { achievements: owned(silver, bronze) });
        await phase(page, 'show');
        check('先铜后银', (await view(page)).id === bronze);
        await page.mouse.click(200, 300);
        check('点别处不影响角落小卡', (await view(page)).phase === 'show');
        await page.waitForFunction((id) => window.lab.queue.view?.id === id, silver, { timeout: 9000 });
        await phase(page, null, 9000);
        check('角落小卡自己离开', true);
      }),
      run('幻彩跳过', {}, async (page) => {
        await show(page, ['card_34', 'card_36'], { achievements: owned('card_34', 'card_36') });
        await ready(page);
        await keysCount(page);
        await page.keyboard.press('Enter');
        check('幻彩可跳过', (await view(page)).phase === 'settled');
        await page.mouse.move(640, 350); await page.mouse.down(); await page.mouse.move(760, 350, { steps: 4 }); await page.mouse.up();
        check('拖动徽章不算收下', (await view(page)).phase === 'settled');
        await page.keyboard.press('Enter');
        await page.waitForFunction(() => window.lab.queue.view?.id === 'card_36', null, { timeout: 5000 });
        await ready(page);
        await sleep(400);
        await page.evaluate(() => window.lab.evict());
        await page.waitForSelector('.unlock-card.flat .card', { timeout: 5000 });
        check('被别的 3D 画面顶掉后显示平面卡、可收下', (await stage(page)) === 'flat' && (await view(page)).phase === 'settled');
        const face = await page.locator('.unlock-card.flat').innerText();
        check('全册平面卡不显示编号', !/\d{3}\s*\/\s*0?36/.test(face), face.replace(/\s+/g, ' ').slice(0, 120));
        await page.mouse.click(200, 300);
        await phase(page, null);
      }),
      run('减弱动态效果', { reducedMotion: 'reduce' }, async (page) => {
        for (const id of [bronze, silver, gold, 'card_35', 'card_36']) {
          await show(page, [id], { achievements: owned(id) });
          await phase(page, 'settled', 2500);
          await ready(page);
          await keysCount(page);
          if (id === bronze || id === silver) await page.click('.unlock-corner'); else await page.keyboard.press(' ');
          await phase(page, null, 3000);
          check(`减弱动态效果 ${id} 直接定格并可收下`, true);
        }
      }),
      run('没有 WebGL', { init: () => { const real = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (t, ...a) { return /webgl/.test(t) ? null : real.call(this, t, ...a); }; } }, async (page) => {
        for (const id of ['card_37', 'card_36']) {
          await show(page, [id], { achievements: owned(id) });
          await page.waitForSelector('.unlock-card.flat .card', { timeout: 15000 });
          await keysCount(page);
          if (id === 'card_37') await page.screenshot({ path: path.join(shots, 'no-webgl.jpg'), type: 'jpeg', quality: 85 });
          await page.keyboard.press('Escape');
          await phase(page, null, 3000);
          check(`没有 WebGL：${id} 平面卡可收下`, true);
        }
      }),
      run('模型载不了', {}, async (page) => {
        await page.route(/badges\/.*\.bin/, (r) => r.abort());
        await show(page, ['card_34'], { achievements: owned('card_34') });
        await page.waitForSelector('.unlock-card.flat .card', { timeout: 15000 });
        check('模型载不了：平面卡', (await view(page)).phase === 'settled');
      }),
      run('反复开关', { init: () => {
        window.gls = [];
        const real = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (t, ...a) { const gl = real.call(this, t, ...a); if (/webgl/.test(t) && gl && !window.gls.includes(gl)) window.gls.push(gl); return gl; };
      } }, async (page) => {
        // Lost context first.
        await show(page, ['card_37'], { achievements: owned('card_37') });
        await ready(page);
        await page.evaluate(() => window.gls.at(-1).getExtension('WEBGL_lose_context').loseContext());
        await page.waitForSelector('.unlock-card.flat .card', { timeout: 5000 });
        check('上下文丢失：换成平面卡', (await view(page)).phase === 'settled');
        await keysCount(page);
        await page.keyboard.press('Enter');
        await phase(page, null);
        const heap = () => page.evaluate(async () => { window.gls = window.gls.filter((g) => !g.isContextLost()); for (let i = 0; i < 3; i++) { window.gc?.(); await new Promise((r) => setTimeout(r, 60)); } return { alive: window.gls.length, mb: performance.memory.usedJSHeapSize / 1048576, canvases: document.querySelectorAll('canvas').length }; });
        const marks = [];
        for (let i = 0; i < 10; i++) {
          await show(page, ['card_34'], { achievements: owned('card_34') });
          await ready(page);
          if (i % 2) await page.evaluate(() => window.lab.queue.cancel());
          else { await keysCount(page); await page.keyboard.press('Enter'); await page.keyboard.press('Enter'); }
          await phase(page, null);
          marks.push(await heap());
        }
        const grown = marks[9].mb - marks[2].mb;
        check('弹窗开关 10 次：没有活着的 WebGL，内存不累积', marks.every((m) => m.alive === 0 && m.canvases === 0) && grown < 8, { alive: marks.map((m) => m.alive).join(), mb: marks.map((m) => m.mb.toFixed(1)).join(' ') });
      }),
    ]);
    // On its own: one more page would slow the 350 ms check above.
    await run('加载中跳过', { init: () => {
      window.tones = 0;
      const start = OscillatorNode.prototype.start;
      OscillatorNode.prototype.start = function (...a) { window.tones++; return start.apply(this, a); };
    } }, async (page) => {
      let release;
      const held = new Promise((ok) => { release = ok; });
      await page.route(/badges\/.*\.bin/, async (r) => { await held; await r.continue(); });
      const lit = () => page.waitForFunction(() => document.querySelector('.prism')?.dataset.stage === 'scene', null, { timeout: 30000, polling: 30 });
      await show(page, ['card_34'], { achievements: owned('card_34'), volume: 0.5 });
      await phase(page, 'show');
      await keysCount(page);
      await page.keyboard.press('Enter');
      const early = { stage: await stage(page), phase: (await view(page)).phase };
      release();
      await lit();
      await sleep(400);
      const tones = await page.evaluate(() => window.tones);
      check('模型还在加载就跳过：载好后没有演出声', early.stage === 'loading' && early.phase === 'settled' && (await view(page)).phase === 'settled' && tones === 0, { ...early, tones });
      await page.keyboard.press('Enter');
      await phase(page, null);
      await show(page, ['card_34'], { achievements: owned('card_34'), volume: 0.5 });
      await lit();
      await sleep(200);
      check('对照：不跳过时有演出声', await page.evaluate(() => window.tones) > 0);
    });
  },
  /** The collection in the real app: numbers, badges, the 全册 entry, the 3D album. */
  async album(env) {
    const { all } = await tiers(env);
    const count = (page, sel) => page.locator(sel).count();
    const has3d = (page, sel) => page.waitForSelector(`${sel} canvas`, { timeout: 30000 });
    const run = async (name, ids, locale, fn, options) => {
      const page = await openApp(env, { achievements: Object.fromEntries(ids.map((id) => [id, { unlocked_at: NOW, cert: CERT }])), locale, ...options });
      await fn(page).catch((e) => check(`${name} 跑完`, false, String(e).slice(0, 500)));
      check(`${name}：没有报错`, page.errors.length === 0, page.errors.slice(0, 4));
      await page.context().close();
    };
    const grid = (page) => page.evaluate(() => ({
      labels: [...document.querySelectorAll('.album-grid > *')].map((e) => (e.getAttribute('aria-label') ?? e.querySelector('[aria-label]')?.getAttribute('aria-label') ?? e.textContent)),
      badges: [...document.querySelectorAll('.album-badge img')].map((i) => [i.getAttribute('src'), i.naturalWidth]),
      text: document.querySelector('.album').innerText,
    }));
    await Promise.all([
      ...['zh', 'en'].map((locale) => run(`收集册全齐 ${locale}`, all, locale, async (page) => {
        await openCollection(page);
        await page.waitForFunction(() => [...document.querySelectorAll('.album-badge img')].length === 3 && [...document.querySelectorAll('.album-badge img')].every((i) => i.naturalWidth > 0), null, { timeout: 15000 });
        const g = await grid(page);
        const nos = g.labels.map((l) => Number(/\d+/.exec(l)?.[0]));
        check(`收集册 ${locale}：36 格，编号 1–36 按顺序`, nos.length === 36 && nos.every((n, i) => n === i + 1), nos.join(','));
        check(`收集册 ${locale}：没有第 37 号，进度 36 / 36`, !/0?37/.test(g.text) && /36\s*\/\s*36/.test(g.text));
        check(`收集册 ${locale}：全册日期是真的`, (await page.locator('.album-complete').innerText()).includes('2026.12.22'), await page.locator('.album-complete').innerText());
        await page.screenshot({ path: path.join(shots, `collection-${locale}.jpg`), type: 'jpeg', quality: 80 });
        await page.locator('.album-badge').last().scrollIntoViewIfNeeded();
        await sleep(200);
        await page.screenshot({ path: path.join(shots, `collection-end-${locale}.jpg`), type: 'jpeg', quality: 80 });
        for (const [i, kind] of g.badges.map(([src], i) => [i, /(\w+)-still/.exec(src)[1]])) {
          await page.locator('.album-badge').nth(i).click();
          await has3d(page, '.album-view-badge');
          await sleep(900);
          const title = await page.locator('.album-view-title').innerText();
          const def = await page.evaluate(async ([kind, locale]) => { const { CARD_DEFS } = await import('/src/utils/cards.ts'); const d = CARD_DEFS.find((x) => x.badge === kind); return [d.name[locale], d.how[locale], String(d.displayNo).padStart(3, '0')]; }, [kind, locale]);
          const cell = (await page.locator('.album-badge').nth(i).innerText()).toLowerCase();
          check(`${kind} ${locale}：格子有名字和编号，点开有名字和条件`, title.includes(def[0]) && title.includes(def[1]) && cell.includes(def[0].toLowerCase()) && cell.includes(def[2]), { cell, title });
          if (locale === 'zh' || kind === 'orbit') await page.screenshot({ path: path.join(shots, `collection-${kind}-${locale}.jpg`), type: 'jpeg', quality: 80 });
          await page.mouse.move(640, 380); await page.mouse.down(); await page.mouse.move(760, 390, { steps: 4 }); await page.mouse.up();
          const still = await count(page, '.album-view');
          await page.keyboard.press('Escape');
          await sleep(150);
          check(`${kind} ${locale}：拖动不关，Esc 只关徽章`, still === 1 && await count(page, '.album-view') === 0 && await count(page, '.album') === 1);
        }
      })),
      run('琴册', all, 'zh', async (page) => {
        await openCollection(page);
        await page.evaluate(async () => {
          const { backend } = await import('/src/api/backend.ts');
          window.notes = [];
          backend.noteOn = (...a) => window.notes.push(['on', ...a]);
          backend.noteOff = (...a) => window.notes.push(['off', ...a]);
        });
        const take = () => page.evaluate(() => window.notes.splice(0));
        await page.locator('.album-complete button').click();
        await has3d(page, '.album-3d');
        await sleep(600);
        await page.screenshot({ path: path.join(shots, 'collection-album-closed.jpg'), type: 'jpeg', quality: 80 });
        await page.locator('.alb-btn').click();
        await sleep(3600);
        await take();
        await page.keyboard.down('z');
        await sleep(300);
        await page.screenshot({ path: path.join(shots, 'collection-album-open.jpg'), type: 'jpeg', quality: 80 });
        await page.keyboard.up('z');
        const pressed = await take();
        check('琴册：按 Z 只响一次，用右手音色', pressed.length === 2 && pressed[0][0] === 'on' && pressed[0][1] === 48 && pressed[0][3] === false && pressed[1][0] === 'off', pressed);
        await page.keyboard.down('x');
        await sleep(80);
        await page.evaluate(() => window.dispatchEvent(new Event('blur')));
        await sleep(80);
        const blurred = await take();
        await page.keyboard.up('x');
        check('琴册：窗口失焦就松键', blurred.length === 2 && blurred[1][0] === 'off', blurred);
        const steps = [];
        for (let i = 0; i < 4 && await count(page, '.album-3d'); i++) {
          await page.keyboard.press('Escape');
          await sleep(1800);
          steps.push([await count(page, '.album-3d'), await count(page, '.album')]);
        }
        check('琴册：Esc 先合上，再回收集册，不连带关收集册', JSON.stringify(steps) === '[[1,1],[0,1]]', steps);
        await page.keyboard.press('Escape');
        await sleep(150);
        check('收集册：再按 Esc 关掉', await count(page, '.album') === 0);
      }),
      run('没集齐', all.filter((id) => !['card_36', 'card_37', 'card_35'].includes(id)), 'zh', async (page) => {
        await openCollection(page);
        await sleep(300);
        const text = await page.locator('.album-complete').innerText();
        check('没有全册：只写条件，没有打开按钮', await count(page, '.album-complete button') === 0 && /36/.test(text), text);
        check('没拿到的徽章不露图', await count(page, '.album-badge') === 1);
        await page.screenshot({ path: path.join(shots, 'collection-locked.jpg'), type: 'jpeg', quality: 80 });
      }),
      ...['zh', 'en'].map((locale) => run(`没有 WebGL ${locale}`, all, locale, async (page) => {
        await openCollection(page);
        await page.locator('.album-badge').first().click();
        await page.waitForSelector('.album-view-badge .ach-card-host', { timeout: 20000 });
        check('没有 WebGL：徽章显示平面卡', true);
        await page.keyboard.press('Escape');
        await page.locator('.album-complete button').click();
        await page.waitForSelector('.album-3d .ach-card-host svg', { timeout: 20000 });
        const flat = await page.evaluate(() => document.querySelector('.album-3d .ach-card-host').textContent);
        check(`全册平面卡 ${locale}：条件是定义里的 36 张`, flat.includes(locale === 'zh' ? '集齐 36 张' : 'Collect all 36') && !/35/.test(flat), flat.replace(/\s+/g, ' ').slice(-160));
        await page.keyboard.press('Escape');
        await sleep(200);
        check('没有 WebGL：琴册显示平面卡，Esc 能退', await count(page, '.album-3d') === 0 && await count(page, '.album') === 1);
        page.errors = page.errors.filter((e) => !/WebGL/i.test(e));
      }, { noWebGL: true })),
      run('反复开关', all, 'zh', async (page) => {
        await openCollection(page);
        const heap = () => page.evaluate(() => { gc(); gc(); return performance.memory.usedJSHeapSize / 1e6; });
        let early = 0;
        for (let i = 0; i < 10; i++) {
          await page.locator('.album-badge').nth(i % 3).click();
          await has3d(page, '.album-view-badge');
          await page.keyboard.press('Escape');
          await page.locator('.album-complete button').click();
          await has3d(page, '.album-3d');
          await page.keyboard.press('Escape');
          await page.waitForFunction(() => !document.querySelector('.album-3d'), null, { timeout: 5000 });
          if (i === 3) early = await heap();
        }
        await sleep(500);
        const late = await heap();
        const live = await page.evaluate(() => window.contexts.filter((c) => !c.isContextLost()).length);
        check('徽章、琴册各开关 10 次：没有残留画布，内存不涨', live === 0 && late - early < 8, { live, early: early.toFixed(1), late: late.toFixed(1) });
      }),
    ]);
  },
  /** Saves from before v0.5.0, half-filled ones and damaged ones, in the real app. */
  async saves(env) {
    const { all } = await tiers(env);
    const old = all.filter((id) => id !== 'card_37');
    const entries = (ids, entry = { unlocked_at: 1760000000 }) => Object.fromEntries(ids.map((id) => [id, entry]));
    const song = (i) => ({
      play_count: 1, best_score: 90, best_stars: 3, best_full_speed_stars: 3, best_combo: 40, first_played_at: 1760000000, last_played_at: 1760000000,
      segment_fingerprint: 'v1:4:40', segments: [], recent_runs: [], title_snapshot: `测试曲目${i}`, source_type: 'midi',
      first_star_at: 1760000000, first_three_stars_at: 1760000000, all_lit_at: null, first_combo_100_at: null, first_zero_miss_at: 1760000000,
    });
    const songs = (n) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`midi:${i}`, song(i)]));
    /** Opens the app on a save; reads the album, the toast and whatever popped up. */
    const look = async (name, save, want, extra) => {
      const page = await openApp(env, save);
      try {
        await page.evaluate(() => {
          window.seen = [];
          const note = () => { for (const e of document.querySelectorAll('.toast, [data-card]')) { const v = e.dataset.card ?? `toast:${e.textContent}`; if (!window.seen.includes(v)) window.seen.push(v); } };
          note(); new MutationObserver(note).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
        });
        await sleep(3000);
        const seen = await page.evaluate(() => window.seen);
        await openCollection(page);
        await page.waitForSelector('.album-grid .ach-card-host', { timeout: 8000 }).catch(() => {});
        const got = await page.evaluate(() => ({
          progress: document.querySelector('.album-progress').textContent.trim(),
          complete: !!document.querySelector('.album-complete button'),
          orbit: !!document.querySelector('.album-badge img[src*="orbit"]'),
          stored: Object.keys(JSON.parse(localStorage.laptoppiano_records_v1 ?? '{}').achievements ?? {}).length,
        }));
        check(`旧存档 ${name}`, Object.entries(want).every(([k, v]) => got[k] === v) && page.errors.length === 0, { ...got, errors: page.errors.slice(0, 3) });
        check(`旧存档 ${name}：启动不弹卡`, !seen.some((s) => /^card_/.test(s)), seen);
        await extra?.(page, seen);
      } catch (e) { check(`旧存档 ${name} 跑完`, false, String(e).slice(0, 400)); }
      await page.context().close();
    };
    const toast = (re) => (_, seen) => check(`　　提示对`, seen.some((s) => s.startsWith('toast:') && re.test(s)), seen);
    await Promise.all([
      look('35 张 + 全册', { achievements: entries(old) }, { progress: '35 / 36', complete: true, orbit: false, stored: 36 }),
      look('35 张 + 全册，已有 10 首零失误', { achievements: entries(old), songs: songs(10) }, { progress: '36 / 36', complete: true, orbit: true, stored: 37 }, toast(/补发/)),
      look('35 张 + 全册，只有 9 首零失误', { achievements: entries(old), songs: songs(9) }, { orbit: false, complete: true }),
      look('没有全册', { achievements: entries(old.filter((id) => id !== 'card_36').slice(0, 20)) }, { progress: '20 / 36', complete: false, orbit: false, stored: 20 }),
      look('缺字段', { raw: JSON.stringify({ songs: { 'midi:x': { play_count: 1 } }, achievements: { card_01: {}, card_34: { unlocked_at: null, cert: {} }, card_36: { unlocked_at: 1760000000 } } }) }, { complete: true, orbit: false }, async (page) => {
        await page.locator('.album-badge').first().click();
        await page.waitForSelector('.album-view-badge canvas', { timeout: 30000 });
        await sleep(500);
        check('　　缺日期的徽章能打开，没有 NaN / undefined', !/NaN|undefined|null|1970/.test(await page.evaluate(() => document.body.innerText)) && page.errors.length === 0, page.errors);
      }),
      look('空', { raw: null }, { progress: '00 / 36', complete: false, stored: 0 }),
      look('坏文件', { raw: '{"songs": {"a": ' }, { progress: '00 / 36' }, async (page, seen) => {
        toast(/备份/)(page, seen);
        const kept = await page.evaluate(() => Object.entries(localStorage).find(([k]) => k.includes('_corrupt_'))?.[1]);
        check('　　坏文件原样备份', kept === '{"songs": {"a": ', kept);
      }),
      look('读不了', { achievements: entries(old), unreadable: true }, { progress: '00 / 36' }, async (page, seen) => {
        toast(/读不了/)(page, seen);
        const same = await page.evaluate(() => localStorage.laptoppiano_records_v1);
        check('　　读不了的存档一个字没动', same === JSON.stringify({ schema_version: 1, global: {}, achievements: entries(old), songs: {} }));
      }),
    ]);
  },
  /** Playing a song to the end: order, result page, closing, switching songs, a save that fails first. */
  async flow(env) {
    const run = async (name, fn) => {
      const page = await openApp(env, { raw: null });
      try {
        await page.evaluate(() => {
          window.seen = [];
          new MutationObserver(() => { for (const e of document.querySelectorAll('[data-card]')) if (window.seen.at(-1) !== e.dataset.card) window.seen.push(e.dataset.card); }).observe(document.body, { subtree: true, childList: true, attributes: true });
        });
        await page.locator('header.topbar .tab-btn', { hasText: '等待' }).click();
        await fn(page);
        check(`${name}：没有报错`, page.errors.length === 0, page.errors.slice(0, 3));
      } catch (e) { check(`${name} 跑完`, false, String(e).slice(0, 500)); }
      await page.context().close();
    };
    const pick = async (page, i) => { await page.locator('.song-item').nth(i).click(); await sleep(400); };
    const play = async (page, start = () => page.click('.ctrl-btn.play')) => {
      await start();
      let during = 0;
      for (const end = Date.now() + 60000; Date.now() < end;) {
        const s = await page.evaluate(() => ({ done: !!document.querySelector('.result-card'), card: !!document.querySelector('[data-card]'), keys: [...document.querySelectorAll('.flow-key.target .flow-cap')].map((e) => e.textContent.trim().toLowerCase()) }));
        if (s.done) return during;
        if (s.card) during++;
        for (const k of s.keys) { await page.keyboard.down(k); await sleep(25); await page.keyboard.up(k); }
        await sleep(20);
      }
      throw new Error('60 秒没弹完');
    };
    const stored = (page) => page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('laptoppiano_records_v1') ?? '{}').achievements ?? {}));
    const settled = (page) => page.waitForSelector('[data-card][data-phase="settled"]', { timeout: 20000 });
    const quiet = async (page) => { for (let n = 0; n < 8;) { n = await page.locator('[data-card]').count() ? 0 : n + 1; await sleep(250); } };
    const rank = async (page) => page.evaluate(async () => { const { CARD_DEFS } = await import('/src/utils/cards.ts'); return Object.fromEntries(CARD_DEFS.map((d) => [d.id, d.order])); });
    await Promise.all([
      run('弹完一首', async (page) => {
        await pick(page, 2);
        await play(page);
        await settled(page);
        check('弹窗出着，结果页还在，先不写得卡文字', await page.locator('.result-card').count() === 1 && await page.locator('.result-gotcards').count() === 0);
        await page.screenshot({ path: path.join(shots, 'flow-corner.jpg'), type: 'jpeg', quality: 80 });
        await quiet(page);
        const seen = await page.evaluate(() => window.seen), have = await stored(page), order = await rank(page);
        check('得的卡一张不少、不重复，按卡号先后出', seen.length > 0 && seen.length === new Set(seen).size && have.length === seen.length && have.every((id) => seen.includes(id)) && seen.every((id, i) => i === 0 || order[seen[i - 1]] < order[id]), { seen, have });
        const line = await page.locator('.result-gotcards').innerText();
        check('弹窗全收完，结果页写一行得卡', line.length > 0, line);
        await page.screenshot({ path: path.join(shots, 'flow-result.jpg'), type: 'jpeg', quality: 80 });
        await page.evaluate(() => { window.seen = []; });
        const during = await play(page, async () => { await page.click('.result-btn.primary'); await page.waitForSelector('.result-card', { state: 'detached' }); });
        check('「再来一次」能用；第二遍弹奏中不弹卡', during === 0, { during });
        await settled(page);
        await quiet(page);
        const again = await page.evaluate(() => window.seen);
        check('第二遍不重复发同一张', again.length > 0 && again.every((id) => !seen.includes(id)), again);
      }),
      run('连续收下', async (page) => {
        await pick(page, 2);
        await play(page);
        for (const key of ['Enter', ' ', 'Escape', 'Enter', ' ', 'Escape']) {
          if (!await settled(page).catch(() => null)) break;
          const id = await page.evaluate(() => document.querySelector('[data-card]').dataset.card);
          const corner = await page.locator('.unlock-corner').count();
          if (corner) await page.locator('.unlock-corner').click(); else await page.keyboard.press(key);
          await page.waitForFunction((was) => document.querySelector('[data-card]')?.dataset.card !== was, id, { timeout: 5000 });
          if (!await page.locator('[data-card]').count()) await sleep(700);
          if (!await page.locator('[data-card]').count()) break;
        }
        await quiet(page);
        const seen = await page.evaluate(() => window.seen), have = await stored(page);
        check('一张张点掉，一张不丢，结果页没被关', seen.length === have.length && await page.locator('.result-card').count() === 1, { seen, have });
        await page.click('.result-close');
        check('收完后结果页能关', await page.locator('.result-card').count() === 0);
      }),
      run('中途换歌', async (page) => {
        await pick(page, 2);
        await play(page);
        await settled(page);
        const before = await stored(page);
        await page.click('.result-close');
        await pick(page, 0);
        await sleep(500);
        const after = await stored(page);
        await quiet(page);
        await openCollection(page);
        const progress = await page.locator('.album-progress').innerText();
        check('关结果页、换歌，卡都在收集册里', before.length > 0 && after.length === before.length && parseInt(progress, 10) === before.length, { before: before.length, progress });
      }),
      run('结果页上开收集册', async (page) => {
        // Keeps the page's keydown listeners, to put them behind the album's own later on.
        await page.addInitScript(() => {
          const add = window.addEventListener, remove = window.removeEventListener;
          const live = new Set();
          window.addEventListener = function (type, fn, opts) { if (type === 'keydown' && !opts) live.add(fn); return add.call(window, type, fn, opts); };
          window.removeEventListener = function (type, fn, opts) { if (type === 'keydown' && !opts) live.delete(fn); return remove.call(window, type, fn, opts); };
          window.pageKeys = () => [...live];
          window.moveLast = (fns) => { for (const fn of fns) { remove.call(window, 'keydown', fn); add.call(window, 'keydown', fn); } };
        });
        await page.evaluate(() => localStorage.setItem('laptoppiano_records_v1', JSON.stringify({ schema_version: 1, global: {}, songs: {}, achievements: { card_36: { unlocked_at: 1760000000 } } })));
        await page.reload();
        await page.locator('header.topbar .tab-btn', { hasText: '等待' }).click();
        await pick(page, 2);
        await play(page);
        await settled(page);
        await quiet(page);
        const count = (sel) => page.locator(sel).count();
        for (const behind of [false, true]) {
          const order = behind ? '页面监听排在后面' : '页面监听排在前面';
          await page.evaluate(() => { window.before = window.pageKeys(); document.querySelector('.album-btn').click(); });
          await page.waitForSelector('.album-grid');
          await sleep(200);
          const own = await page.evaluate((b) => { const old = window.before.filter((f) => window.pageKeys().includes(f)); if (b) window.moveLast(old); return window.pageKeys().length - old.length; }, behind);
          await page.locator('.album-complete button').click();
          await page.waitForSelector('.album-3d canvas', { timeout: 30000 });
          await sleep(500);
          await page.keyboard.press('Escape');
          await page.waitForSelector('.album-3d', { state: 'detached', timeout: 5000 });
          check(`琴册按 Esc 只关琴册（${order}）`, await count('.album-grid') === 1 && await count('.result-card') === 1);
          await page.keyboard.press('Escape');
          await page.waitForSelector('.album-grid', { state: 'detached', timeout: 5000 });
          await sleep(200);
          check(`收集册按 Esc 不会顺带关掉结果页（${order}）`, own > 0 && await count('.result-card') === 1, { own });
          if (await count('.result-card') === 0) return;
        }
        await page.keyboard.press('Escape');
        await sleep(200);
        check('再按一次 Esc 才关结果页', await count('.result-card') === 0);
      }),
      run('存不上', async (page) => {
        await page.evaluate(async () => {
          const { backend } = await import('/src/api/backend.ts');
          const save = backend.saveRecordsMeta;
          window.failing = true;
          backend.saveRecordsMeta = (m) => (window.failing ? Promise.reject(new Error('disk full')) : save.call(backend, m));
        });
        await pick(page, 2);
        await play(page);
        await settled(page);
        const shown = await page.locator('.unlock-unsaved').count(), none = (await stored(page)).length;
        await page.screenshot({ path: path.join(shots, 'flow-unsaved.jpg'), type: 'jpeg', quality: 80 });
        await quiet(page);
        const owed = await page.evaluate(() => window.seen);
        await page.evaluate(() => { window.failing = false; });
        await play(page, async () => { await page.click('.result-btn.primary'); await page.waitForSelector('.result-card', { state: 'detached' }); });
        await sleep(1500);
        const have = await stored(page);
        check('存不上：卡照弹并注明没存上；下次存上时补写', shown === 1 && none === 0 && owed.length > 0 && owed.every((id) => have.includes(id)), { shown, none, owed, have });
      }),
    ]);
  },
};

/** One card id of each flat tier, from the real definitions. */
let tierIds;
async function tiers(env) {
  if (tierIds) return tierIds;
  const page = await openLab(env);
  tierIds = await page.evaluate(async () => {
    const { CARD_DEFS } = await import('/src/utils/cards.ts');
    return { ...Object.fromEntries(['bronze', 'silver', 'gold'].map((t) => [t, CARD_DEFS.find((d) => d.tier === t).id])), all: CARD_DEFS.map((d) => d.id) };
  });
  await page.context().close();
  return tierIds;
}

const wanted = process.argv.slice(2);
for (const name of wanted) if (!parts[name]) check(`有 ${name} 这一段`, false);
const started = Date.now();
const env = await open();
try {
  const runPart = async (name) => {
    if (wanted.length > 0 && !wanted.includes(name)) return;
    const t = Date.now();
    await parts[name](env).catch((e) => check(`${name} 跑完`, false, String(e?.stack ?? e).slice(0, 900)));
    console.log(`—— ${name} ${((Date.now() - t) / 1000).toFixed(1)} 秒`);
  };
  // popup checks tight timings, so it runs alone; flow mostly waits and runs beside the rest.
  await runPart('popup');
  const rest = async () => { for (const name of Object.keys(parts)) if (name !== 'flow' && name !== 'popup') await runPart(name); };
  await Promise.all([runPart('flow'), rest()]);
} finally {
  await env.close();
}
console.log(`${failed === 0 ? '全部通过' : `${failed} 项失败`}，${((Date.now() - started) / 1000).toFixed(1)} 秒`);
process.exit(failed === 0 ? 0 : 1);
