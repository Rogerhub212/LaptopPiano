// U2 regression tests for the card glue. Lives here because the task whitelist allows no new files in ui/tests.
// Run: node --test docs/qa/u2/*.test.ts
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  albumStats,
  cardDef,
  grantCards,
  inTimeSegment,
  progressLabel,
  runFactsOf,
  sortForPopup,
} from '../src/components/cards/cardFlow.ts';
import { CARD_DEFS } from '../src/utils/cards.ts';

type Any = any;

const plan: Any = {
  fingerprint: 'v1:2:4',
  segments: [
    { index: 0, first_note_ms: 0, last_note_ms: 900, start_ms: 0, end_ms: 1000 },
    { index: 1, first_note_ms: 1000, last_note_ms: 1900, start_ms: 1000, end_ms: 2000 },
  ],
};

function report(over: Any = {}, noteOver: (i: number) => Any = () => ({})): Any {
  return {
    song_id: 's1', title: 't', source_type: 'builtin', mode: 'follow', scope: 'full',
    range_start_ms: 0, range_end_ms: 2000, min_speed: 1, max_combo: 4, beat_ms: 500,
    notes: [0, 500, 1000, 1500].map((t, i) => ({ time_ms: t, pitch: 60, hit: true, offset_ms: 40, ...noteOver(i) })),
    ...over,
  };
}
function outcome(covered = [true, true], slow = false): Any {
  return { slow, segments: covered.map((c, index) => ({ index, covered: c })) };
}

test('in time: every note of a covered segment within ±150 ms', () => {
  assert.equal(inTimeSegment(report(), plan, outcome()), true);
  assert.equal(inTimeSegment(report({}, () => ({ offset_ms: -150 })), plan, outcome()), true);
});

test('in time: 151 ms in each segment fails', () => {
  const r = report({}, (i) => (i === 0 || i === 2 ? { offset_ms: 151 } : {}));
  assert.equal(inTimeSegment(r, plan, outcome()), false);
});

test('in time: one clean segment is enough', () => {
  const r = report({}, (i) => (i === 0 ? { offset_ms: 400 } : {}));
  assert.equal(inTimeSegment(r, plan, outcome()), true);
});

test('in time: assisted / missed notes, wait mode, slow, uncovered all fail', () => {
  const both = (o: Any) => (i: number) => (i === 0 || i === 2 ? o : {});
  assert.equal(inTimeSegment(report({}, both({ assisted: true })), plan, outcome()), false);
  assert.equal(inTimeSegment(report({}, both({ hit: false, offset_ms: undefined })), plan, outcome()), false);
  assert.equal(inTimeSegment(report({ mode: 'wait' }), plan, outcome()), false);
  assert.equal(inTimeSegment(report({ min_speed: 0.75 }), plan, outcome()), false);
  assert.equal(inTimeSegment(report(), plan, outcome([false, false])), false);
});

test('runFactsOf carries slow and local hour', () => {
  const f = runFactsOf(report(), plan, outcome(undefined, true), new Date(2026, 0, 1, 23, 10));
  assert.equal(f.slow, true);
  assert.equal(f.finished_at_local_hour, 23);
  assert.equal(f.in_time_segment, true);
});

const emptyMeta = (): Any => ({ global: {}, achievements: {} });

test('grant: card 14 only with in_time run; entry carries tier + song', () => {
  const run: Any = { scope: 'full', mode: 'follow', slow: false, finished_at_local_hour: 14, in_time_segment: true };
  const g = grantCards({ meta: emptyMeta(), songs: {}, library: [], run, now: 100, songId: 's1' });
  assert.ok(g.ids.includes('card_14'));
  assert.deepEqual(g.meta.achievements.card_14, { unlocked_at: 100, tier: CARD_DEFS[13].tier, song_id: 's1' });
  const g2 = grantCards({ meta: emptyMeta(), songs: {}, library: [], run: { ...run, in_time_segment: false }, now: 100 });
  assert.ok(!g2.ids.includes('card_14'));
});

test('grant: backfill from library works, marked backfilled, never twice', () => {
  const library: Any = [{ id: 'w1', source_type: 'work' }];
  const g = grantCards({ meta: emptyMeta(), songs: {}, library, now: 5, backfilled: true });
  assert.deepEqual(g.ids, ['card_12']);
  assert.equal(g.meta.global.works_saved, 1);
  assert.equal(g.meta.achievements.card_12.backfilled, true);
  const again = grantCards({ meta: g.meta, songs: {}, library, now: 6 });
  assert.deepEqual(again.ids, []);
  assert.equal(again.meta.achievements.card_12.unlocked_at, 5);
});

test('grant: alsoOwned (failed save) is not shown again (R5)', () => {
  const library: Any = [{ id: 'w1', source_type: 'work' }];
  const g = grantCards({ meta: emptyMeta(), songs: {}, library, now: 5, alsoOwned: ['card_12'] });
  assert.deepEqual(g.ids, []);
});

test('grant: existing entries are kept untouched', () => {
  const meta: Any = { global: { works_saved: 9 }, achievements: { card_01: { unlocked_at: 1, backfilled: true } } };
  const g = grantCards({ meta, songs: {}, library: [], now: 9 });
  assert.deepEqual(g.meta.achievements.card_01, { unlocked_at: 1, backfilled: true });
  assert.equal(g.meta.global.works_saved, 9);
});

test('grant: cert is written only for a new run card and omits undefined fields', () => {
  const g = grantCards({
    meta: emptyMeta(),
    songs: {},
    library: [],
    run: { scope: 'full', mode: 'follow', slow: false, finished_at_local_hour: 12, in_time_segment: true },
    now: 9,
    songId: 'song-a',
    cert: { song_title: 'Song', score: 98, stars: undefined },
  });
  assert.deepEqual(g.meta.achievements.card_14?.cert, { song_title: 'Song', score: 98 });

  const backfilled = grantCards({
    meta: emptyMeta(),
    songs: {},
    library: [{ id: 'work-a', source_type: 'work' }],
    now: 10,
    backfilled: true,
    cert: { song_title: 'Ignored' },
  });
  assert.equal(backfilled.meta.achievements.card_12?.cert, undefined);
});

test('grant: card 36 when all numbered cards are owned', () => {
  const owned = CARD_DEFS.filter((d) => d.displayNo !== null).map((d) => d.id);
  const g = grantCards({ meta: emptyMeta(), songs: {}, library: [], now: 1, alsoOwned: owned });
  assert.deepEqual(g.ids, ['card_36']);
});

test('album stats: collectible tiers and progress label', () => {
  const s = albumStats([]);
  assert.equal(s.total, 36);
  assert.deepEqual(
    [s.byTier.bronze.total, s.byTier.silver.total, s.byTier.gold.total, s.byTier.prism.total],
    [14, 11, 8, 3],
  );
  assert.equal(progressLabel(s), '00 / 36');
  const s2 = albumStats(['card_01', 'card_36', 'card_37', 'nope']);
  assert.equal(s2.owned, 2);
  assert.equal(s2.byTier.prism.owned, 1);
  assert.equal(progressLabel(s2), '02 / 36');
});

test('popup sorting uses tier, then order, removes duplicates, and drops unknown ids', () => {
  assert.deepEqual(
    sortForPopup(['card_37', 'card_36', 'card_15', 'card_01', 'card_34', 'card_15', 'unknown']),
    ['card_01', 'card_15', 'card_34', 'card_37', 'card_36'],
  );
});

test('v0.5.0 card texts, and albumStats keeps 全册 apart from the count', () => {
  const orbit = cardDef('card_37');
  const complete = cardDef('card_36');
  assert.deepEqual(orbit?.name, { zh: '星轨', en: 'STAR ORBIT' });
  assert.equal(orbit?.how.zh, '10 首不同的曲子原速零失误');
  assert.deepEqual(complete?.how, { zh: '集齐 36 张', en: 'Collect all 36' });
  const only = albumStats(['card_36', 'card_unknown']);
  assert.deepEqual([only.owned, only.total, only.complete], [0, 36, true]);
  assert.equal(albumStats(['card_37']).complete, false);
});
