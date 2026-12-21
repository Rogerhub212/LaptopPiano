#!/usr/bin/env node
// Top-bar overflow guard.
// Usage: node tools/check-topbar.mjs <url> [--shots <dir>] [--json]
//   TOPBAR_WIDTHS=1100,1500 overrides the widths.
// Measures 5 widths × 2 app modes × 2 locales. Fails (exit 1) when the page
// scrolls horizontally, the top bar overflows, or any top-bar control sits
// partly outside the window.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const WIDTHS = process.env.TOPBAR_WIDTHS
  ? process.env.TOPBAR_WIDTHS.split(',').map(Number)
  : [1024, 1280, 1366, 1600, 1920];
const HEIGHT = 800;
const MODES = ['practice', 'freestyle'];
const LOCALES = ['zh', 'en'];

const args = process.argv.slice(2);
const url = args.find((a) => !a.startsWith('--') && !args[args.indexOf(a) - 1]?.startsWith('--shots'));
const shotsIdx = args.indexOf('--shots');
const shotsDir = shotsIdx >= 0 ? args[shotsIdx + 1] : null;
const asJson = args.includes('--json');
if (!url) {
  console.error('usage: node tools/check-topbar.mjs <url> [--shots <dir>] [--json]');
  process.exit(2);
}

/** Finds playwright: project deps, $PLAYWRIGHT_MODULE, then the npx cache. */
function loadPlaywright() {
  const tries = [path.join(process.cwd(), 'package.json'), path.join(process.cwd(), 'ui', 'package.json')];
  if (process.env.PLAYWRIGHT_MODULE) tries.unshift(path.join(process.env.PLAYWRIGHT_MODULE, '..', '..', 'package.json'));
  for (const base of tries) {
    try {
      return createRequire(base)('playwright');
    } catch {}
  }
  const npx = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), '.npm'), 'npm-cache', '_npx');
  const alt = path.join(os.homedir(), '.npm', '_npx');
  for (const root of [npx, alt]) {
    if (!fs.existsSync(root)) continue;
    const hits = fs
      .readdirSync(root)
      .map((d) => path.join(root, d, 'node_modules', 'playwright'))
      .filter((p) => fs.existsSync(path.join(p, 'package.json')))
      .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
    for (const p of hits) {
      try {
        return createRequire(path.join(p, 'package.json'))(p);
      } catch {}
    }
  }
  console.error('playwright not found: `npm i -D playwright` or set PLAYWRIGHT_MODULE=<path to node_modules/playwright>');
  process.exit(2);
}

async function launch(chromium) {
  for (const opts of [{}, { channel: 'chrome' }, { channel: 'msedge' }]) {
    try {
      return await chromium.launch({ headless: true, ...opts });
    } catch (e) {
      if (!Object.keys(opts).length) continue;
    }
  }
  console.error('no chromium/chrome/edge available for playwright');
  process.exit(2);
}

const { chromium } = loadPlaywright();
const browser = await launch(chromium);
const rows = [];
const consoleErrors = new Set();

for (const locale of LOCALES) {
  const context = await browser.newContext({ viewport: { width: WIDTHS[0], height: HEIGHT } });
  await context.addInitScript((loc) => {
    try {
      for (const k of Object.keys(localStorage)) {
        if (/locale|lang/i.test(k)) localStorage.setItem(k, loc);
      }
    } catch {}
  }, locale);
  const page = await context.newPage();
  page.on('console', (m) => m.type() === 'error' && consoleErrors.add(m.text().slice(0, 200)));
  page.on('pageerror', (e) => consoleErrors.add(String(e).slice(0, 200)));
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('header.topbar');

  // Drive the locale through the real toggle so the check does not depend on the storage key.
  const isEn = async () => (await page.locator('header.topbar .lang-btn').innerText()).trim() !== 'EN';
  for (let i = 0; i < 2 && (await isEn()) !== (locale === 'en'); i++) {
    await page.click('header.topbar .lang-btn');
    await page.waitForTimeout(150);
  }

  for (const mode of MODES) {
    await page.click(`header.topbar [data-app-mode="${mode}"]`);
    await page.waitForTimeout(250);
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: HEIGHT });
      await page.waitForTimeout(150);
      const m = await page.evaluate(() => {
        const bar = document.querySelector('header.topbar');
        const vw = window.innerWidth;
        const items = [...bar.querySelectorAll(':scope > *, :scope > * > button')].filter(
          (el) => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden',
        );
        const clipped = items
          .filter((el) => {
            const r = el.getBoundingClientRect();
            return r.left < -0.5 || r.right > vw + 0.5;
          })
          .map((el) => (el.getAttribute('aria-label') || el.textContent || el.className).trim().slice(0, 20));
        const last = items.filter((el) => el.matches('button, .popover-anchor')).at(-1);
        const lastRight = last ? last.getBoundingClientRect().right : 0;
        const unnamed = [...bar.querySelectorAll('button')]
          .filter((b) => b.getClientRects().length && !b.textContent.trim() && !b.title && !b.getAttribute('aria-label'))
          .length;
        return {
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: vw,
          barScroll: bar.scrollWidth,
          barClient: bar.clientWidth,
          lastRight: Math.round(lastRight * 10) / 10,
          clipped,
          unnamed,
          slack: Math.round([...bar.querySelectorAll(':scope > .spacer')].reduce((a, el) => a + el.getBoundingClientRect().width - 12, 0)),
        };
      });
      const ok =
        m.scrollWidth <= m.innerWidth &&
        m.barScroll <= m.barClient &&
        m.lastRight <= m.innerWidth &&
        m.clipped.length === 0 &&
        m.unnamed === 0;
      rows.push({ width, mode, locale, ...m, ok });
      if (shotsDir && (width === 1024 || width === 1280)) {
        fs.mkdirSync(shotsDir, { recursive: true });
        await page.screenshot({
          path: path.join(shotsDir, `topbar-${width}-${mode}-${locale}.png`),
          clip: { x: 0, y: 0, width, height: 120 },
        });
      }
    }
  }
  await context.close();
}
await browser.close();

if (asJson) console.log(JSON.stringify(rows, null, 2));
console.log('| width | mode | locale | scrollWidth/innerWidth | bar scroll/client | last right | spare px | clipped | result |');
console.log('|---|---|---|---|---|---|---|---|---|');
for (const r of rows) {
  console.log(
    `| ${r.width} | ${r.mode} | ${r.locale} | ${r.scrollWidth}/${r.innerWidth} | ${r.barScroll}/${r.barClient} | ${r.lastRight} | ${r.slack} | ${r.clipped.join(', ') || '-'}${r.unnamed ? ` (unnamed:${r.unnamed})` : ''} | ${r.ok ? 'OK' : 'FAIL'} |`,
  );
}
if (consoleErrors.size) console.log(`console errors: ${[...consoleErrors].join(' || ')}`);
const failed = rows.filter((r) => !r.ok).length;
console.log(failed ? `FAIL: ${failed}/${rows.length} cases overflow` : `PASS: ${rows.length}/${rows.length} cases fit`);
process.exit(failed ? 1 : 0);
