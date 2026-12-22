import assert from 'node:assert/strict';
import test from 'node:test';
import {
  groupNodes,
  NODE_EPS_MS,
  scoreNote,
  scoreRange,
  STAR_THRESHOLDS,
  starsFor,
  TIMELINE_BUCKETS,
} from '../src/utils/scoring.ts';

test('exports contract scoring constants', () => {
  assert.equal(NODE_EPS_MS, 55);
  assert.deepEqual([...STAR_THRESHOLDS], [60, 80, 92]);
  assert.equal(TIMELINE_BUCKETS, 48);
});

test('scores follow and wait notes, including assisted and short holds', () => {
  assert.equal(scoreNote({ time_ms: 0, hit: true, offset_ms: 150 }, 'follow', 500), 1);
  assert.equal(scoreNote({ time_ms: 0, hit: true, offset_ms: 151 }, 'follow', 500), 0.75);
  assert.equal(scoreNote({ time_ms: 0, hit: true }, 'follow', 500), 0.75);
  assert.equal(scoreNote({ time_ms: 0, hit: true, offset_ms: 100, hold_short: true }, 'follow', 500), 0.9);
  assert.equal(scoreNote({ time_ms: 0, hit: false, offset_ms: 0 }, 'follow', 500), 0);
  assert.equal(scoreNote({ time_ms: 0, hit: false, hold_short: true }, 'follow', 500), 0);

  assert.equal(scoreNote({ time_ms: 0, hit: true, wait_ms: 600 }, 'wait', 500), 1);
  assert.equal(scoreNote({ time_ms: 0, hit: true, wait_ms: 601 }, 'wait', 500), 0.8);
  assert.equal(scoreNote({ time_ms: 0, hit: true, wait_ms: 1_500 }, 'wait', 500), 0.8);
  assert.equal(scoreNote({ time_ms: 0, hit: true, wait_ms: 1_501 }, 'wait', 500), 0.6);

  assert.equal(scoreNote({ time_ms: 0, hit: true, wait_ms: 1_200 }, 'wait', 1_000), 1);
  assert.equal(scoreNote({ time_ms: 0, hit: true, wait_ms: 1_201 }, 'wait', 1_000), 0.8);
  assert.equal(scoreNote({ time_ms: 0, hit: true, wait_ms: 2_200 }, 'wait', 1_000), 0.8);
  assert.equal(scoreNote({ time_ms: 0, hit: true, wait_ms: 2_201 }, 'wait', 1_000), 0.6);

  assert.equal(scoreNote({ time_ms: 0, hit: false, assisted: true }, 'wait', 500), 0.6);
  assert.ok(Math.abs(scoreNote({ time_ms: 0, hit: false, assisted: true, hold_short: true }, 'wait', 500) - 0.54) < 1e-9);
  assert.equal(scoreNote({ time_ms: 0, hit: true, wait_ms: 500, hold_short: true }, 'wait', 500), 0.9);
  assert.equal(scoreNote({ time_ms: 0, hit: false, wait_ms: 200 }, 'wait', 500), 0);
});

test('groups chord notes and averages node scores without chord weighting', () => {
  const notes = [
    { time_ms: 0, hit: true, offset_ms: 0 },
    { time_ms: 55, hit: true, offset_ms: 300 },
    { time_ms: 110, hit: true, offset_ms: 0 },
  ];
  const nodes = groupNodes(notes);
  assert.equal(nodes.length, 2);
  assert.deepEqual(nodes[0].notes, notes.slice(0, 2));
  assert.equal(scoreRange(notes, 'follow', 500, 0, 200), 94);
  assert.equal(scoreRange(notes, 'follow', 500, 0, 110), 88);
});

test('returns null for an empty range and uses exact star thresholds', () => {
  const note = { time_ms: 100, hit: true, offset_ms: 0 };
  assert.equal(scoreRange([note], 'follow', 500, 101, 200), null);
  assert.equal(scoreRange([note], 'follow', 500, 0, 100), null);
  assert.equal(scoreRange([], 'follow', 500, 0, 500), null);
  assert.equal(starsFor(59), 0);
  assert.equal(starsFor(60), 1);
  assert.equal(starsFor(79), 1);
  assert.equal(starsFor(80), 2);
  assert.equal(starsFor(91), 2);
  assert.equal(starsFor(92), 3);
});
