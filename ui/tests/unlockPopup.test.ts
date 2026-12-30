import assert from 'node:assert/strict';
import path from 'node:path';
import { before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { build } from 'vite';
import type { Locale } from '../src/i18n/index.ts';
import type { UnlockPhase, UnlockQueue, UnlockView } from '../src/components/cards/unlockQueue.ts';
import { CARD_DEFS } from '../src/utils/cards.ts';

const goldDef = CARD_DEFS.find((d) => d.tier === 'gold')!;
const prismDef = CARD_DEFS.find((d) => d.tier === 'prism')!;
const dummyQueue = {} as UnlockQueue;

function makeView(id: string, tier: 'gold' | 'prism', phase: UnlockPhase): UnlockView {
  return {
    key: 1,
    id,
    source: 'result',
    tier,
    phase,
    unsaved: false,
    waiting: 0,
    cornerIndex: 0,
    cornerTotal: 0,
    cornerRemaining: 0,
  };
}

describe('UnlockPopup GoldShow and PrismShow accessibility before reveal', () => {
  let UnlockPopup: React.FC<{
    locale: Locale;
    queue: UnlockQueue;
    view: UnlockView | null;
    achievements: Record<string, never>;
    songs: Record<string, never>;
    volume: number;
  }>;
  let unlockShowAriaLabel: (
    tier: 'gold' | 'prism',
    phase: UnlockPhase,
    cardName: string,
    locale: Locale,
  ) => string;

  before(async () => {
    (globalThis as Record<string, unknown>).__React = React;
    const out = await build({
      configFile: false,
      logLevel: 'silent',
      root: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'),
      define: { 'import.meta.url': JSON.stringify(import.meta.url) },
      esbuild: { jsx: 'transform' },
      plugins: [{
        name: 'react-global',
        enforce: 'pre',
        resolveId: (id) => (id === 'react' ? '\0react-global' : null),
        load: (id) =>
          id === '\0react-global'
            ? 'const R = globalThis.__React; export default R; export const { useEffect, useLayoutEffect, useMemo, useRef, useState } = R;'
            : null,
      }],
      build: {
        write: false,
        minify: false,
        ssr: 'src/components/cards/unlock/UnlockPopup.tsx',
        rollupOptions: { output: { inlineDynamicImports: true } },
      },
      ssr: { noExternal: true },
    });
    const chunk = (out as { output: { code: string }[] }).output[0];
    ({ UnlockPopup, unlockShowAriaLabel } = await import(
      `data:text/javascript;base64,${Buffer.from(chunk.code).toString('base64')}`
    ));
  });

  const render = (locale: Locale, id: string, tier: 'gold' | 'prism', phase: UnlockPhase) =>
    renderToStaticMarkup(
      React.createElement(UnlockPopup, {
        locale,
        queue: dummyQueue,
        view: makeView(id, tier, phase),
        achievements: {},
        songs: {},
        volume: 1,
      }),
    );

  it('unlockShowAriaLabel hides card name before settled and reveals it once settled', () => {
    assert.equal(unlockShowAriaLabel('gold', 'show', goldDef.name.zh, 'zh'), '获得 1 张金卡');
    assert.equal(unlockShowAriaLabel('gold', 'show', goldDef.name.en, 'en'), 'Earned 1 Gold card');
    assert.equal(unlockShowAriaLabel('prism', 'show', prismDef.name.zh, 'zh'), '获得 1 张彩色卡');
    assert.equal(unlockShowAriaLabel('prism', 'show', prismDef.name.en, 'en'), 'Earned 1 Prism card');

    for (const phase of ['settled', 'leaving'] as const) {
      assert.equal(unlockShowAriaLabel('gold', phase, goldDef.name.zh, 'zh'), `得到成就卡：${goldDef.name.zh}`);
      assert.equal(unlockShowAriaLabel('gold', phase, goldDef.name.en, 'en'), `New card: ${goldDef.name.en}`);
      assert.equal(unlockShowAriaLabel('prism', phase, prismDef.name.zh, 'zh'), `得到成就卡：${prismDef.name.zh}`);
      assert.equal(unlockShowAriaLabel('prism', phase, prismDef.name.en, 'en'), `New card: ${prismDef.name.en}`);
    }
  });

  it('GoldShow does not expose the card name in aria-label or DOM before settled', () => {
    for (const locale of ['zh', 'en'] as const) {
      const beforeHtml = render(locale, goldDef.id, 'gold', 'show');
      const expectedGeneric = locale === 'zh' ? '获得 1 张金卡' : 'Earned 1 Gold card';
      assert.ok(beforeHtml.includes(`aria-label="${expectedGeneric}"`), beforeHtml);
      assert.ok(beforeHtml.includes('class="unlock-card" aria-hidden="true"'), beforeHtml);
      assert.equal(beforeHtml.includes(goldDef.name[locale]), false, 'name must not be in DOM before reveal');
      assert.equal(beforeHtml.includes(goldDef.how[locale]), false, 'how must not be in DOM before reveal');

      const afterHtml = render(locale, goldDef.id, 'gold', 'settled');
      const expectedReal = locale === 'zh' ? `得到成就卡：${goldDef.name.zh}` : `New card: ${goldDef.name.en}`;
      assert.ok(afterHtml.includes(`aria-label="${expectedReal}"`), afterHtml);
      assert.equal(afterHtml.includes('aria-hidden="true"'), false);
      assert.ok(afterHtml.includes(goldDef.name[locale]), afterHtml);
    }
  });

  it('PrismShow does not expose the card name in aria-label or Caption while loading/unrevealed, and reveals when settled', () => {
    for (const locale of ['zh', 'en'] as const) {
      const beforeHtml = render(locale, prismDef.id, 'prism', 'show');
      const expectedGeneric = locale === 'zh' ? '获得 1 张彩色卡' : 'Earned 1 Prism card';
      assert.ok(beforeHtml.includes(`aria-label="${expectedGeneric}"`), beforeHtml);
      assert.equal(beforeHtml.includes(prismDef.name[locale]), false, 'name must not be in DOM while loading');
      assert.equal(beforeHtml.includes(prismDef.how[locale]), false, 'how must not be in DOM while loading');

      const afterHtml = render(locale, prismDef.id, 'prism', 'settled');
      const expectedReal = locale === 'zh' ? `得到成就卡：${prismDef.name.zh}` : `New card: ${prismDef.name.en}`;
      assert.ok(afterHtml.includes(`aria-label="${expectedReal}"`), afterHtml);
      assert.ok(afterHtml.includes(`<h2>${prismDef.name[locale]}</h2>`), afterHtml);
    }
  });
});
