#!/usr/bin/env node
// End-to-end check of the v0.4 items (PLAN-next FS5, E9, R5, C5, N1 + the core practice flow).
// Usage: node tools/e2e-next.mjs <dev URL>
// Headless only. Playwright: $PLAYWRIGHT_MODULE (path to node_modules/playwright), project deps,
// or the npx cache. Prints one PASS/FAIL line per step; exits 1 when any step fails.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const url = process.argv[2];
if (!url) {
  console.error('usage: node tools/e2e-next.mjs <dev URL>');
  process.exit(2);
}

function loadPlaywright() {
  const env = process.env.PLAYWRIGHT_MODULE;
  const tries = [];
  if (env) tries.push([path.join(env, 'package.json'), path.resolve(env)]);
  for (const dir of ['.', 'ui']) tries.push([path.resolve(dir, 'package.json'), 'playwright']);
  const roots = [
    path.join(process.env.LOCALAPPDATA || os.homedir(), 'npm-cache', '_npx'),
    path.join(os.homedir(), '.npm', '_npx'),
  ];
  for (const root of roots) {
    if (!fs.existsSync(root)) continue;
    const hits = fs.readdirSync(root)
      .map((d) => path.join(root, d, 'node_modules', 'playwright'))
      .filter((p) => fs.existsSync(path.join(p, 'package.json')))
      .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
    for (const p of hits) tries.push([path.join(p, 'package.json'), p]);
  }
  for (const [base, id] of tries) {
    try {
      return createRequire(base)(id);
    } catch {}
  }
  console.error('playwright not found: set PLAYWRIGHT_MODULE=<path to node_modules/playwright>');
  process.exit(2);
}

async function launch(chromium) {
  for (const opts of [{}, { channel: 'chrome' }, { channel: 'msedge' }]) {
    try {
      return await chromium.launch({ headless: true, ...opts });
    } catch {}
  }
  console.error('no chromium/chrome/edge available for playwright');
  process.exit(2);
}

const RECORDS = 'laptoppiano_records_v1';
const WORKS = 'laptoppiano_works_v1';

const results = [];
function step(area, name, ok, detail = '') {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'} [${area}] ${name}${detail ? ` — ${detail}` : ''}`);
}

// ---------- page helpers ----------

const store = (page, key, fallback) =>
  page.evaluate(([k, f]) => JSON.parse(localStorage.getItem(k) ?? f), [key, fallback]);
const readRecords = (page) => store(page, RECORDS, '{"songs":{},"achievements":{}}');
const readWorks = (page) => store(page, WORKS, '[]');

async function waitUntil(fn, timeout, what) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const v = await fn();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`timed out: ${what}`);
}

async function tap(page, key, ms = 60) {
  await page.keyboard.down(key);
  await page.waitForTimeout(ms);
  await page.keyboard.up(key);
}

const appMode = (page, mode) => page.click(`header.topbar [data-app-mode="${mode}"]`);
const panelButton = (page, name) => page.locator('header.topbar button', { hasText: name });
const waitMode = (page) => page.locator('header.topbar .tab-btn', { hasText: '等待' }).click();

/** Records a take in 随心弹 with 21-key letters; returns the stored work. */
async function recordTake(page, keys) {
  const before = (await readWorks(page)).length;
  await page.click('.rec-btn');
  await page.waitForSelector('.rec-btn.recording');
  for (const k of keys) await tap(page, k);
  await page.click('.rec-btn.recording');
  return waitUntil(async () => {
    const works = await readWorks(page);
    return works.length > before && works[0];
  }, 4000, 'take saved');
}

/**
 * Wait mode: reads the keys the page lights up and presses exactly those until the result page
 * opens. Nothing about the song is known here, so a wrong or missing hint fails the run.
 */
async function playByHints(page, start) {
  if (start) await start();
  let presses = 0;
  const end = Date.now() + 45_000;
  while (Date.now() < end) {
    const s = await page.evaluate(() => ({
      done: !!document.querySelector('.result-card'),
      keys: [...document.querySelectorAll('.flow-key.target .flow-cap')].map((el) => el.textContent.trim()),
    }));
    if (s.done) return presses;
    for (const k of s.keys) {
      await tap(page, k.toLowerCase(), 25);
      presses++;
    }
    await page.waitForTimeout(25);
  }
  throw new Error(`no result page after ${presses} key presses`);
}

/** Collects the pop-ups of one result one by one; returns their card ids and names, and the names in the result page's line. */
async function collectCards(page) {
  const shown = new Map();
  await page.waitForSelector('[data-card]', { timeout: 10_000 });
  const end = Date.now() + 40_000;
  while (Date.now() < end) {
    const s = await page.evaluate(() => {
      const card = document.querySelector('[data-card]');
      return {
        id: card?.dataset.card,
        phase: card?.dataset.phase,
        name: card?.querySelector('h2, h3')?.textContent,
        line: document.querySelector('.result-gotcards')?.textContent,
      };
    });
    if (s.line) return { ids: [...shown.keys()], names: [...shown.values()], line: s.line.replace(/^.*?：/, '').split('、') };
    if (s.id) shown.set(s.id, s.name);
    // The card may leave by itself in between; the next round sees that.
    if (s.phase === 'settled') await page.locator('[data-card][data-phase="settled"]').click({ timeout: 500 }).catch(() => {});
    await page.waitForTimeout(50);
  }
  throw new Error(`no line with the new cards on the result page after ${shown.size} pop-ups`);
}

async function albumCount(page) {
  await page.click('.album-btn');
  const text = await page.locator('.album-progress').innerText();
  await page.click('.album-close');
  return Number(/\d+/.exec(text)?.[0]);
}

const deckLabels = (page) =>
  page.locator('.flow-group').evaluateAll((groups) =>
    groups.map((g) => [...g.querySelectorAll('.flow-cap')].map((el) => el.textContent.trim()).join(' ')).join(' | '),
  );

/** Samples the first pop-up on every frame from the moment it appears. Call before playing. */
const watchMotion = (page) => page.evaluate(() => {
  const frames = [];
  window.popupFrames = frames;
  let first = null;
  const tick = () => {
    const box = document.querySelector('.unlock-corner');
    const flipper = box?.querySelector('.flipper');
    first ??= box?.dataset.card ?? null;
    if (flipper && box.dataset.card === first && box.dataset.phase !== 'leaving') {
      frames.push({
        phase: box.dataset.phase,
        turn: flipper.style.transform,
        slide: box.style.transform,
        running: box.getAnimations({ subtree: true }).map((a) => a.animationName ?? `transition:${a.transitionProperty}`),
      });
    }
    requestAnimationFrame(tick);
  };
  tick();
});

/** What the samples of the first pop-up add up to, once it has stood still for a while. */
async function popupMotion(page) {
  await page.waitForFunction(() => window.popupFrames.filter((f) => f.phase === 'settled').length >= 20, null, { timeout: 15_000 });
  const frames = await page.evaluate(() => window.popupFrames);
  const distinct = (key) => [...new Set(frames.map((f) => f[key]))];
  return {
    firstPhase: frames[0].phase,
    turns: distinct('turn'),
    slides: distinct('slide'),
    running: [...new Set(frames.flatMap((f) => f.running))],
  };
}

// ---------- scenarios (each in its own browser context) ----------

async function fs5(page) {
  await appMode(page, 'freestyle');
  await panelButton(page, '设置').click();
  await page.locator('.fs-section-head', { hasText: '更多' }).or(page.locator('.fs-section-head').nth(1)).first().click();
  await page.locator('.fs-seg[aria-label="录音前倒数"] button', { hasText: '1 小节' }).click();
  await panelButton(page, '设置').click();

  await page.click('.rec-btn');
  await page.waitForSelector('.fs-countin');
  let sounded = 0;
  for (const k of ['a', 's', 'd']) {
    await tap(page, k);
    sounded = Math.max(sounded, await page.locator('.fs-mark').count());
  }
  const stillCounting = await page.locator('.fs-countin').isVisible();
  step('FS5', '倒数期间按键有响应，且仍在倒数', stillCounting && sounded >= 3, `音迹 ${sounded} 个`);
  await page.waitForSelector('.fs-countin', { state: 'detached', timeout: 10_000 });
  for (const k of ['f', 'g', 'h']) await tap(page, k);
  await page.click('.rec-btn.recording');
  const work = await waitUntil(async () => (await readWorks(page))[0], 4000, 'take saved');
  // 21-key row A S D F G H = C4 D4 E4 F4 G4 A4.
  const pitches = work.take.notes.map((n) => n.pitch).join(',');
  step('FS5', '作品里只有倒数结束后的 3 个音', pitches === '65,67,69', `音高 ${pitches}`);
}

async function e9(page) {
  await appMode(page, 'freestyle');
  const work = await recordTake(page, ['a', 's', 'd']);
  const drawer = page.locator('.fs-drawer');
  await panelButton(page, '我的作品').click();
  await drawer.locator('.work-btn', { hasText: '改名' }).click();
  await drawer.locator('.work-rename-input').fill('改过的名字');
  await drawer.locator('.work-rename-row .work-btn', { hasText: '保存' }).click();
  await drawer.locator('.song-name', { hasText: '改过的名字' }).waitFor();
  step('E9', '改名后抽屉显示新名字，id 不变', (await readWorks(page))[0].id === work.id);

  // Practise it once, so there is a record that has to outlive the take.
  await waitMode(page).catch(() => {});
  await drawer.locator('.work-btn', { hasText: '拿来练' }).click();
  await page.waitForSelector('.flow-key');
  await waitMode(page);
  await watchMotion(page);
  await playByHints(page, () => page.click('.ctrl-btn.play'));
  const motion = await popupMotion(page);
  step('C5', '对照：正常动效下弹窗滑入并翻转', motion.firstPhase === 'show' && motion.turns.length > 5 && motion.slides.length > 5,
    `翻转 ${motion.turns.length} 个角度，滑入 ${motion.slides.length} 个位置`);
  await waitUntil(async () => (await readRecords(page)).songs[work.id]?.play_count === 1, 4000, 'record of the take');
  await page.click('.result-close');
  const cardsBefore = await albumCount(page);

  await appMode(page, 'freestyle');
  await panelButton(page, '我的作品').click();
  const del = drawer.locator('.work-btn.danger');
  await del.click();
  await page.waitForTimeout(3500); // the old 3 s timer disarmed the button here
  await del.click();
  const gone = await drawer.locator('.work-item').first().waitFor({ state: 'detached', timeout: 2000 }).then(() => true, () => false);
  step('E9', '隔 3.5 秒点第二次，作品从抽屉消失', gone);
  step('E9', '存储里也没有该作品', (await readWorks(page)).length === 0);
  const cardsAfter = await albumCount(page);
  step('E9', '收集册计数不减', cardsBefore > 0 && cardsAfter >= cardsBefore, `${cardsBefore} → ${cardsAfter}`);
  step('E9', '该作品的纪录还在', (await readRecords(page)).songs[work.id]?.play_count === 1);
}

async function core(page) {
  await waitMode(page);
  const items = page.locator('.sidebar .song-list').first().locator('.song-item');
  const total = page.locator('.scrubber span').last();
  let best = null;
  for (let i = 0; i < (await items.count()); i++) {
    const name = await items.nth(i).locator('.song-name').innerText();
    await items.nth(i).click();
    await page.waitForFunction(
      (n) => document.querySelector('.sidebar .song-item.active .song-name')?.textContent === n, name);
    const [m, s] = (await total.innerText()).split(':').map(Number);
    if (!best || m * 60 + s < best.sec) best = { i, name, sec: m * 60 + s };
  }
  await items.nth(best.i).click();
  await page.waitForFunction(
    (n) => document.querySelector('.sidebar .song-item.active .song-name')?.textContent === n, best.name);
  step('核心', '选中最短内置曲', best.sec > 0, `${best.name}，${best.sec} 秒`);

  const presses = await playByHints(page, () => page.click('.ctrl-btn.play'));
  step('核心', '等待模式照提示按完，出现结果页', presses > 0, `按键 ${presses} 次`);
  const rec = await waitUntil(async () => Object.values((await readRecords(page)).songs)[0], 4000, 'record written');
  step('核心', 'records 已写入', rec.play_count === 1 && rec.best_score > 0,
    `play_count ${rec.play_count}，best_score ${rec.best_score}，星 ${rec.best_stars}`);

  const first = await collectCards(page);
  const ownedFirst = (await readRecords(page)).achievements;
  await playByHints(page, async () => {
    await page.click('.result-btn.primary');
    await page.waitForSelector('.result-card', { state: 'detached' });
  });
  // 再来一次 (same song twice) is always new here, so the second run must pop something up.
  const second = await collectCards(page);
  const repeated = [...second.ids.filter((id) => first.ids.includes(id)), ...second.line.filter((n) => first.line.includes(n))];
  step('R5', '同曲第二遍不再发同一张卡', first.ids.length > 0 && second.ids.length > 0 && repeated.length === 0,
    `第一遍 ${first.ids.length} 张，第二遍 ${second.ids.length} 张，重复 ${repeated.length} 张`);
  step('R5', '两遍结果页那行文字都和弹出的卡一致', [first, second].every((r) => r.names.join() === r.line.join()),
    [first, second].map((r) => r.line.join('、')).join(' / '));
  const after = await readRecords(page);
  const kept = Object.keys(ownedFirst).length === first.ids.length && Object.entries(ownedFirst).every(([id, e]) => after.achievements[id]?.unlocked_at === e.unlocked_at);
  step('R5', '第二遍计入纪录，已得卡的解锁时间不变', kept && Object.values(after.songs)[0].play_count === 2);
}

async function c5(page) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await appMode(page, 'freestyle');
  await recordTake(page, ['a', 's', 'd']);
  await panelButton(page, '我的作品').click();
  await page.locator('.fs-drawer .work-btn', { hasText: '拿来练' }).click();
  await waitMode(page);
  await watchMotion(page);
  await playByHints(page, () => page.click('.ctrl-btn.play'));
  const m = await popupMotion(page);
  step('C5', '减弱动效下弹窗一出来就是定格', m.firstPhase === 'settled', m.firstPhase);
  const still = m.turns.join() === 'rotateX(0deg) rotateY(0deg)' && m.slides.join() === 'none' && m.running.length === 0;
  step('C5', '没有滑入、翻转或倾斜过渡', still, `角度 ${m.turns.join(',')}，位置 ${m.slides.join(',')}，运行中 ${m.running.join(',') || '无'}`);
}

async function n1(page) {
  const check = async (name, count, deck, guide, probe) => {
    const labels = await deckLabels(page);
    const side = await page.locator('.sidebar .side-guide').innerText();
    step('N1', `${name}键位标签`, labels === deck && side.includes(guide), labels);
    const lit = [];
    for (const k of probe) {
      await page.keyboard.down(k);
      await page.waitForTimeout(40);
      lit.push(await page.locator('.flow-key.pressed').evaluateAll((els) => els.map((e) => e.dataset.lane).join('+')));
      await page.keyboard.up(k);
      await page.waitForTimeout(40);
    }
    step('N1', `${name}每个字母对应自己的键`, lit.join() === [...Array(count).keys()].join(), `亮起 ${lit.join(' ')}`);
  };
  const sw = (n) => page.locator('.flow-count-btn').nth(n === 6 ? 0 : 1).click();
  const six = ['A S D | J K L', 'A S D · J K L', ['a', 's', 'd', 'j', 'k', 'l']];
  const eight = ['A S D F | J K L ;', 'A S D F · J K L ;', ['a', 's', 'd', 'f', 'j', 'k', 'l', ';']];
  await check('默认 6 键：', 6, ...six);
  await sw(8);
  await page.waitForSelector('.flow-count-8');
  await check('切到 8 键：', 8, ...eight);
  await page.reload();
  await page.waitForSelector('.flow-count-8');
  step('N1', '刷新后仍是 8 键', (await deckLabels(page)) === eight[0]);
  await sw(6);
  await page.waitForSelector('.flow-count-6');
  await check('切回 6 键：', 6, ...six);
}

// ---------- run ----------

const { chromium } = loadPlaywright();
const browser = await launch(chromium);

async function scenario(area, fn) {
  const context = await browser.newContext({ viewport: { width: 1366, height: 800 }, locale: 'zh-CN' });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.location().url.endsWith('/favicon.ico')) errors.push(m.text());
  });
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.sidebar .song-item.active');
    await fn(page);
  } catch (e) {
    step(area, '流程中断', false, String(e.message ?? e).split('\n').slice(0, 3).join(' '));
  }
  step(area, '控制台无报错', errors.length === 0, errors.slice(0, 3).join(' || ').slice(0, 300));
  await context.close();
}

try {
  await Promise.all([
    scenario('FS5', fs5),
    scenario('E9', e9),
    scenario('核心', core),
    scenario('C5', c5),
    scenario('N1', n1),
  ]);
} finally {
  await browser.close();
}
const failed = results.filter((ok) => !ok).length;
console.log(failed ? `FAIL: ${failed}/${results.length}` : `PASS: ${results.length}/${results.length}`);
process.exit(failed ? 1 : 0);
