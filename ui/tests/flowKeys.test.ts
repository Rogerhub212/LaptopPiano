import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DEFAULT_FLOW_KEYS6,
  DEFAULT_FLOW_KEYS8,
  FLOW_COUNT_STORAGE,
  FLOW_KEYS6_STORAGE,
  FLOW_KEYS8_STORAGE,
  LEGACY_DEFAULT_FLOW_KEYS6,
  backendLayoutMode,
  clampFlowLane,
  flowFreePitch,
  flowKeyGuide,
  flowKeyDefs,
  loadFlowKeyCount,
  loadFlowKeys,
  parseFlowKeyCount,
  parseFlowKeys,
} from '../src/constants/keyboard.ts';
import { assignMockFlowLanes } from '../src/api/mockSongs.ts';
import { flowCountForLabels, flowLaneXAndW } from '../src/utils/waterfallRenderer.ts';
import type { TimelineNote } from '../src/types/music.ts';

function storage(entries: Record<string, string>): Pick<Storage, 'getItem'> {
  return { getItem: (key) => (key in entries ? entries[key] : null) };
}

const throwingStorage: Pick<Storage, 'getItem'> = {
  getItem: () => {
    throw new Error('blocked');
  },
};

describe('flow key settings', () => {
  it('storage keys follow the contract', () => {
    assert.equal(FLOW_COUNT_STORAGE, 'laptoppiano_flow_count');
    assert.equal(FLOW_KEYS6_STORAGE, 'laptoppiano_flow_keys6');
    assert.equal(FLOW_KEYS8_STORAGE, 'laptoppiano_flow_keys');
  });

  it('key count defaults to 6 when missing or bad, and only "8" selects 8', () => {
    assert.equal(parseFlowKeyCount(null), 6);
    assert.equal(parseFlowKeyCount(undefined), 6);
    for (const bad of ['', '7', '8 ', 'eight', '"8"', '6.0', '[8]']) {
      assert.equal(parseFlowKeyCount(bad), 6, bad);
    }
    assert.equal(parseFlowKeyCount('6'), 6);
    assert.equal(parseFlowKeyCount('8'), 8);
  });

  it('loadFlowKeyCount reads storage and survives missing or blocked storage', () => {
    assert.equal(loadFlowKeyCount(storage({})), 6);
    assert.equal(loadFlowKeyCount(storage({ [FLOW_COUNT_STORAGE]: '8' })), 8);
    assert.equal(loadFlowKeyCount(storage({ [FLOW_COUNT_STORAGE]: 'x' })), 6);
    assert.equal(loadFlowKeyCount(throwingStorage), 6);
    assert.equal(loadFlowKeyCount(null), 6);
  });

  it('6-key defaults are A S D J K L', () => {
    assert.deepEqual(DEFAULT_FLOW_KEYS6, ['a', 's', 'd', 'j', 'k', 'l']);
    assert.deepEqual(loadFlowKeys(6, storage({})), DEFAULT_FLOW_KEYS6);
  });

  it('a saved old 6-key default (S D F J K L) loads as the new default', () => {
    assert.deepEqual(LEGACY_DEFAULT_FLOW_KEYS6, ['s', 'd', 'f', 'j', 'k', 'l']);
    for (const raw of [
      JSON.stringify(['s', 'd', 'f', 'j', 'k', 'l']),
      JSON.stringify(['S', 'D', 'F', 'J', 'K', 'L']),
    ]) {
      assert.deepEqual(loadFlowKeys(6, storage({ [FLOW_KEYS6_STORAGE]: raw })), [
        'a', 's', 'd', 'j', 'k', 'l',
      ], raw);
    }
    // The returned array is a fresh copy, not the shared default.
    const loaded = loadFlowKeys(6, storage({ [FLOW_KEYS6_STORAGE]: JSON.stringify(LEGACY_DEFAULT_FLOW_KEYS6) }));
    assert.notEqual(loaded, DEFAULT_FLOW_KEYS6);
  });

  it('6-key bindings the user changed are kept, even if close to the old default', () => {
    for (const custom of [
      ['s', 'd', 'g', 'j', 'k', 'l'],
      ['f', 'd', 's', 'j', 'k', 'l'],
      ['s', 'd', 'f', 'h', 'j', 'k'],
      ['a', 's', 'd', 'j', 'k', 'l'],
    ]) {
      assert.deepEqual(
        loadFlowKeys(6, storage({ [FLOW_KEYS6_STORAGE]: JSON.stringify(custom) })),
        custom,
      );
    }
  });

  it('8-key bindings equal to S D F ... are never migrated', () => {
    const eight = ['s', 'd', 'f', 'j', 'k', 'l', ';', "'"];
    assert.deepEqual(parseFlowKeys(JSON.stringify(eight), 8), eight);
    assert.deepEqual(
      loadFlowKeys(8, storage({ [FLOW_KEYS8_STORAGE]: JSON.stringify(DEFAULT_FLOW_KEYS8) })),
      DEFAULT_FLOW_KEYS8,
    );
  });

  it('bad 6-key values fall back to the defaults without throwing', () => {
    for (const bad of [
      'not json',
      '{"a":1}',
      '"sdfjkl"',
      '["s","d","f","j","k"]',
      '["a","s","d","f","j","k","l",";"]',
      '["s","d","f","j","k",7]',
      '["s","d","f","j","k",""]',
      'null',
    ]) {
      assert.deepEqual(parseFlowKeys(bad, 6), DEFAULT_FLOW_KEYS6, bad);
    }
    assert.deepEqual(loadFlowKeys(6, throwingStorage), DEFAULT_FLOW_KEYS6);
  });

  it('custom 6-key bindings load lowercased', () => {
    const raw = JSON.stringify(['W', 'e', 'r', 'u', 'i', 'o']);
    assert.deepEqual(loadFlowKeys(6, storage({ [FLOW_KEYS6_STORAGE]: raw })), [
      'w', 'e', 'r', 'u', 'i', 'o',
    ]);
  });

  it('an old saved 8-key array is kept and only used for 8 keys', () => {
    const old = ['q', 'w', 'e', 'r', 'u', 'i', 'o', 'p'];
    const st = storage({ [FLOW_KEYS8_STORAGE]: JSON.stringify(old) });
    assert.deepEqual(loadFlowKeys(8, st), old);
    // 6-key mode never reads the old key.
    assert.deepEqual(loadFlowKeys(6, st), DEFAULT_FLOW_KEYS6);
    // Bad 8-key values fall back to the old 8-key defaults.
    assert.deepEqual(parseFlowKeys('["a"]', 8), DEFAULT_FLOW_KEYS8);
    assert.deepEqual(DEFAULT_FLOW_KEYS8, ['a', 's', 'd', 'f', 'j', 'k', 'l', ';']);
  });

  it('flowKeyDefs lists the default keys in lane order without hand info', () => {
    const six = flowKeyDefs(6);
    assert.deepEqual(six.map((k) => k.label), ['A', 'S', 'D', 'J', 'K', 'L']);
    assert.deepEqual(six.map((k) => k.lane), [0, 1, 2, 3, 4, 5]);
    const eight = flowKeyDefs(8);
    assert.deepEqual(eight.map((k) => k.label), ['A', 'S', 'D', 'F', 'J', 'K', 'L', ';']);
    for (const def of [...six, ...eight]) assert.ok(!('hand' in def));
  });
});

describe('flowKeyGuide (sidebar guide)', () => {
  it('splits 6 labels 3 · 3 and 8 labels 4 · 4, with no hand words', () => {
    assert.equal(flowKeyGuide(['A', 'S', 'D', 'J', 'K', 'L']), 'A S D · J K L');
    assert.equal(flowKeyGuide(['A', 'S', 'D', 'F', 'J', 'K', 'L', ';']), 'A S D F · J K L ;');
  });

  it('shows custom bindings', () => {
    assert.equal(flowKeyGuide(['W', 'D', 'F', 'J', 'K', 'L']), 'W D F · J K L');
  });
});

describe('backendLayoutMode', () => {
  it('maps flow to flow6 or flow8 by key count', () => {
    assert.equal(backendLayoutMode('flow', 6), 'flow6');
    assert.equal(backendLayoutMode('flow', 8), 'flow8');
  });

  it('ignores the key count for other layouts', () => {
    for (const count of [6, 8] as const) {
      assert.equal(backendLayoutMode('21', count), 'white21');
      assert.equal(backendLayoutMode('36', count), 'chromatic36');
      assert.equal(backendLayoutMode('cluster', count), 'chromatic36');
    }
  });
});

describe('flow lane clamping', () => {
  it('clamps out-of-range lanes into 0..count-1', () => {
    assert.equal(clampFlowLane(7, 6), 5);
    assert.equal(clampFlowLane(6, 6), 5);
    assert.equal(clampFlowLane(-2, 6), 0);
    assert.equal(clampFlowLane(9, 8), 7);
    assert.equal(clampFlowLane(4, 6), 4);
    assert.equal(clampFlowLane(2.6, 6), 3);
  });

  it('puts missing or non-numeric lanes on the first key right of the gap', () => {
    assert.equal(clampFlowLane(undefined, 6), 3);
    assert.equal(clampFlowLane(null, 6), 3);
    assert.equal(clampFlowLane(Number.NaN, 6), 3);
    assert.equal(clampFlowLane(undefined, 8), 4);
  });

  const note = (id: number, pitch: number, flow_lane?: number): TimelineNote => ({
    id,
    time_ms: id * 100,
    duration_ms: 100,
    beat: id,
    pitch,
    original_pitch: pitch,
    velocity: 0.8,
    role: 'melody',
    is_black: false,
    ...(flow_lane === undefined ? {} : { flow_lane }),
  });

  it('mock songs clamp given lanes and fill missing ones inside the key count', () => {
    const notes = [note(0, 60), note(1, 72), note(2, 66, 7), note(3, 64, -1)];
    for (const count of [6, 8] as const) {
      const out = assignMockFlowLanes(notes, count);
      for (const n of out) {
        assert.ok(n.flow_lane !== undefined && n.flow_lane >= 0 && n.flow_lane < count);
      }
      assert.equal(out[0].flow_lane, 0);
      assert.equal(out[1].flow_lane, count - 1);
      assert.equal(out[2].flow_lane, count === 6 ? 5 : 7);
      assert.equal(out[3].flow_lane, 0);
    }
  });

  it('waterfall draws 6 same-coloured lanes, gap in the middle, inside the deck width', () => {
    assert.equal(flowCountForLabels(['A', 'S', 'D', 'J', 'K', 'L']), 6);
    assert.equal(flowCountForLabels(['A', 'S', 'D', 'F', 'J', 'K', 'L', ';']), 8);
    const width = 1000;
    const lanes = [0, 1, 2, 3, 4, 5].map((l) => flowLaneXAndW(l, width, 6));
    for (let i = 1; i < lanes.length; i++) assert.ok(lanes[i].x > lanes[i - 1].x);
    // No left / right hand colouring.
    assert.deepEqual(lanes.map((l) => l.zone), ['mid', 'mid', 'mid', 'mid', 'mid', 'mid']);
    assert.equal(new Set(lanes.map((l) => l.color)).size, 1);
    const eightColors = [0, 1, 2, 3, 4, 5, 6, 7].map((l) => flowLaneXAndW(l, width, 8).color);
    assert.equal(new Set(eightColors).size, 1);
    const handGap = lanes[3].x - (lanes[2].x + lanes[2].w);
    const keyGap = lanes[1].x - (lanes[0].x + lanes[0].w);
    assert.ok(handGap > keyGap);
    // Centered: equal margins on both sides.
    const left = lanes[0].x;
    const right = width - (lanes[5].x + lanes[5].w);
    assert.ok(Math.abs(left - right) < 1e-6);
    // Out-of-range lanes land on the edge lane.
    assert.deepEqual(flowLaneXAndW(7, width, 6), lanes[5]);
  });
});

describe('flowFreePitch', () => {
  it('6 keys play the first 6 scale degrees', () => {
    assert.deepEqual(
      [0, 1, 2, 3, 4, 5].map((l) => flowFreePitch(l, 0, false, 6)),
      [60, 62, 64, 65, 67, 69],
    );
    assert.deepEqual(
      [0, 1, 2, 3, 4, 5].map((l) => flowFreePitch(l, 9, true, 6)),
      [69, 71, 72, 74, 76, 77],
    );
  });

  it('6 keys never reach past the 6th degree', () => {
    assert.equal(flowFreePitch(7, 0, false, 6), 69);
    assert.equal(flowFreePitch(-1, 0, false, 6), 60);
  });

  it('8 keys keep running up to the octave', () => {
    assert.equal(flowFreePitch(7, 0, false, 8), 72);
    assert.equal(flowFreePitch(7, 0, false), 72);
  });
});
