import assert from 'node:assert/strict';
import path from 'node:path';
import { after, before, beforeEach, describe, it, mock } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import {
  WORKS_STORAGE_KEY,
  deleteMockSong,
  listMockSongs,
  renameMockSong,
  saveMockWork,
} from '../src/api/mockSongs.ts';
import type { SongSummary } from '../src/types/music';

// E9: record a take → rename it → delete it (two clicks) → it must leave the list.

const take = {
  notes: [60, 62, 64].map((pitch, i) => ({
    start_ms: i * 200, end_ms: i * 200 + 100, pitch, velocity: 100, channel: 0, program: 0,
  })),
  pedals: [],
  bpm: 120,
  beats_per_bar: 4,
  duration_ms: 700,
};

const g = globalThis as unknown as Record<string, unknown>;
const works = () => listMockSongs().filter((s) => s.source_type === 'work');

let store: Map<string, string>;
let docListeners: Set<(e: unknown) => void>;
beforeEach(() => {
  store = new Map();
  docListeners = new Set();
  g.window = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    },
    // Read at call time, so node's mocked timers apply.
    setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
    clearTimeout: (id: NodeJS.Timeout) => clearTimeout(id),
  };
  g.document = {
    addEventListener: (_: string, fn: (e: unknown) => void) => docListeners.add(fn),
    removeEventListener: (_: string, fn: (e: unknown) => void) => docListeners.delete(fn),
  };
});
after(() => {
  delete g.window;
  delete g.document;
  delete g.__React;
});

describe('web works storage', () => {
  it('a renamed take keeps its id and can be deleted', () => {
    const saved = saveMockWork('take', take);
    const renamed = renameMockSong(saved.id, 'new name');
    assert.equal(renamed.id, saved.id);
    assert.deepEqual(works().map((w) => w.title), ['new name']);
    deleteMockSong(renamed.id);
    assert.deepEqual(works(), []);
    assert.equal(store.get(WORKS_STORAGE_KEY), '[]');
  });
});

// ---- WorksList run on a tiny hook host (the repo has no DOM test library) ----

interface El {
  type: unknown;
  props: Record<string, any>;
  children: unknown[];
}
let slots: any[] = [];
let cursor = 0;
let pending: (() => void)[] = [];
const ReactStub = {
  createElement: (type: unknown, props: El['props'] | null, ...children: unknown[]): El => ({
    type, props: props ?? {}, children: children.flat(Infinity),
  }),
  Fragment: 'fragment',
  forwardRef: (x: unknown) => x,
  useId: () => 'id',
  useRef: (v: unknown) => (slots[cursor++] ??= { current: v }),
  useState: (v: unknown) => {
    const slot = (slots[cursor++] ??= { v });
    return [slot.v, (next: unknown) => (slot.v = typeof next === 'function' ? next(slot.v) : next)];
  },
  useEffect: (fn: () => void | (() => void), deps?: unknown[]) => {
    const slot = (slots[cursor++] ??= {});
    if (slot.deps && deps && deps.every((d, i) => Object.is(d, slot.deps[i]))) return;
    slot.deps = deps;
    pending.push(() => {
      slot.cleanup?.();
      slot.cleanup = fn();
    });
  },
};

function findDelete(node: unknown): El[] {
  if (typeof node !== 'object' || node === null) return [];
  const el = node as El;
  const own = String(el.props?.className ?? '').includes('danger') ? [el] : [];
  return [...own, ...(el.children ?? []).flatMap(findDelete)];
}

describe('WorksList delete button', () => {
  let WorksList: (props: Record<string, unknown>) => unknown;
  const deleted: string[] = [];
  const songs = ['work:a', 'work:b'].map((id) => ({ id, title: id, bpm: 120 }) as SongSummary);

  before(async () => {
    g.__React = ReactStub;
    const out = await build({
      configFile: false,
      logLevel: 'silent',
      root: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'),
      esbuild: { jsx: 'transform' },
      plugins: [{
        name: 'react-stub',
        enforce: 'pre',
        resolveId: (id) => (id === 'react' ? '\0react-stub' : null),
        load: (id) =>
          id === '\0react-stub'
            ? 'const R = globalThis.__React; export default R; export const { useState, useEffect, useRef, useId, Fragment, forwardRef } = R;'
            : null,
      }],
      build: { write: false, minify: false, ssr: 'src/components/FreestyleDrawer.tsx' },
      ssr: { noExternal: true },
    });
    const chunk = (out as { output: { code: string }[] }).output[0];
    ({ WorksList } = await import(`data:text/javascript;base64,${Buffer.from(chunk.code).toString('base64')}`));
  });
  beforeEach(() => {
    slots = [];
    pending = [];
    deleted.length = 0;
    mock.timers.enable({ apis: ['setTimeout'] });
  });
  const restore = () => mock.timers.reset();

  const render = () => {
    cursor = 0;
    const tree = WorksList({
      locale: 'zh', works: songs, activeSongId: null, onDelete: (s: SongSummary) => deleted.push(s.id),
    });
    pending.splice(0).forEach((run) => run());
    return findDelete(tree);
  };
  /** A real click: mousedown reaches the document first, then the button's onClick runs. */
  const click = (row: number) => {
    const className = render()[row].props.className as string;
    const armed = className.includes('confirm');
    const target = { closest: () => (armed ? {} : null) };
    [...docListeners].forEach((fn) => fn({ target }));
    render()[row].props.onClick();
    render();
  };

  it('deletes on the second click however long the user takes', () => {
    try {
      click(0);
      assert.deepEqual(deleted, []);
      mock.timers.tick(10_000);
      click(0);
      assert.deepEqual(deleted, ['work:a']);
    } finally {
      restore();
    }
  });

  it('a click elsewhere cancels, and another row needs its own two clicks', () => {
    try {
      click(0);
      [...docListeners].forEach((fn) => fn({ target: { closest: () => null } }));
      click(0);
      assert.deepEqual(deleted, []);
      click(1);
      assert.deepEqual(deleted, []);
      click(1);
      assert.deepEqual(deleted, ['work:b']);
    } finally {
      restore();
    }
  });
});
