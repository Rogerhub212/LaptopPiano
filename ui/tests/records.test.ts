import assert from 'node:assert/strict';
import test from 'node:test';
import { applyRun, emptySongRecord } from '../src/utils/records.ts';
import type { RunReport, SegmentPlan, SongRecord } from '../src/types/records.ts';

const plan: SegmentPlan = {
  fingerprint: 'v1:2:4',
  segments: [
    { index: 0, first_note_ms: 0, last_note_ms: 1_000, start_ms: 0, end_ms: 2_000 },
    { index: 1, first_note_ms: 2_000, last_note_ms: 3_000, start_ms: 2_000, end_ms: 4_000 },
  ],
};

function makeRun(overrides: Partial<RunReport> = {}): RunReport {
  return {
    song_id: 'song',
    title: 'Test Song',
    source_type: 'builtin',
    mode: 'follow',
    scope: 'full',
    range_start_ms: 0,
    range_end_ms: 4_000,
    min_speed: 1,
    max_combo: 100,
    beat_ms: 500,
    notes: [
      { time_ms: 0, hit: true, offset_ms: 0 },
      { time_ms: 1_000, hit: true, offset_ms: 0 },
      { time_ms: 2_000, hit: true, offset_ms: 0 },
      { time_ms: 3_000, hit: true, offset_ms: 0 },
    ],
    ...overrides,
  };
}

test('creates a fresh record and lights fully covered high-scoring segments', () => {
  const result = applyRun(null, makeRun(), plan, 4_000, 10);
  assert.equal(result.record.play_count, 1);
  assert.equal(result.record.best_score, 100);
  assert.equal(result.record.best_stars, 3);
  assert.equal(result.record.best_full_speed_stars, 3);
  assert.deepEqual(result.record.segments.map((segment) => segment.lit), [true, true]);
  assert.deepEqual(result.outcome.milestones.map((milestone) => milestone.kind), [
    'first_three_stars',
    'all_segments_lit',
    'first_star',
    'segment_first_lit',
    'combo_100',
    'first_play',
  ]);
  assert.equal(result.outcome.suggestion.kind, 'keep_going');
  assert.equal(result.outcome.timeline.length, 48);
  assert.equal(result.record.title_snapshot, 'Test Song');
  assert.equal(result.record.source_type, 'builtin');
  assert.equal(result.record.first_star_at, 10);
  assert.equal(result.record.first_three_stars_at, 10);
  assert.equal(result.record.all_lit_at, 10);
  assert.equal(result.record.first_combo_100_at, 10);
  assert.equal(result.record.first_zero_miss_at, 10);
  assert.equal(result.outcome.best_before, null);
  assert.equal(result.outcome.best_after, 100);
  assert.equal(result.outcome.segments[0].best_before, 0);
  assert.equal(result.outcome.segments[0].best_after, 100);
});

test('uses note anchors with 50ms coverage tolerance and floor(nodes/20) missed-node lighting rule', () => {
  const longPlan: SegmentPlan = {
    fingerprint: 'v1:1:20',
    segments: [{ index: 0, first_note_ms: 100, last_note_ms: 1_900, start_ms: 0, end_ms: 2_000 }],
  };
  const twentyWithOneMiss = Array.from({ length: 20 }, (_, index) => ({
    time_ms: 100 + index * 90,
    hit: index !== 5,
    offset_ms: 0,
  }));
  const litResult = applyRun(
    null,
    makeRun({ range_start_ms: 150, range_end_ms: 1_850, notes: twentyWithOneMiss }),
    longPlan,
    2_000,
    42,
  );
  assert.equal(litResult.outcome.segments[0].covered, true);
  assert.equal(litResult.outcome.segments[0].score, 95);
  assert.equal(litResult.record.segments[0].lit, true);

  const twentyWithTwoMisses = twentyWithOneMiss.map((note, index) => (index === 8 ? { ...note, hit: false } : note));
  const twoMissResult = applyRun(null, makeRun({ range_start_ms: 0, range_end_ms: 2_000, notes: twentyWithTwoMisses }), longPlan, 2_000, 43);
  assert.equal(twoMissResult.outcome.segments[0].score, 90);
  assert.equal(twoMissResult.record.segments[0].lit, false);

  const shortPlan: SegmentPlan = {
    fingerprint: 'v1:1:19',
    segments: [{ index: 0, first_note_ms: 100, last_note_ms: 1_720, start_ms: 0, end_ms: 2_000 }],
  };
  const nineteenWithOneAssisted = Array.from({ length: 19 }, (_, index) => ({
    time_ms: 100 + index * 90,
    hit: index !== 4,
    assisted: index === 4,
    wait_ms: 300,
  }));
  const assistedShortResult = applyRun(
    null,
    makeRun({ mode: 'wait', range_start_ms: 0, range_end_ms: 2_000, notes: nineteenWithOneAssisted }),
    shortPlan,
    2_000,
    44,
  );
  assert.ok((assistedShortResult.outcome.segments[0].score ?? 0) >= 85);
  assert.equal(assistedShortResult.record.segments[0].lit, false);
});

test('handles segment and from_position scopes without touching stars, play_count, best_score, or recent_runs', () => {
  let record: SongRecord = emptySongRecord(plan, 0);
  for (let attempt = 0; attempt < 6; attempt += 1) {
    record = applyRun(
      record,
      makeRun({ scope: 'segment', range_start_ms: 0, range_end_ms: 2_000, max_combo: 10 + attempt }),
      plan,
      4_000,
      100 + attempt,
    ).record;
  }
  assert.equal(record.play_count, 0);
  assert.equal(record.best_score, 0);
  assert.equal(record.best_stars, 0);
  assert.equal(record.recent_runs.length, 0);
  assert.equal(record.first_played_at, 100);
  assert.equal(record.segments[0].attempts, 6);
  assert.equal(record.segments[0].recent_scores.length, 5);
  assert.equal(record.segments[1].attempts, 0);
  assert.equal(record.best_combo, 15);

  const fromPosResult = applyRun(
    record,
    makeRun({
      scope: 'from_position',
      range_start_ms: 1_960,
      range_end_ms: 4_000,
      max_combo: 120,
    }),
    plan,
    4_000,
    200,
  );
  assert.equal(fromPosResult.outcome.stars, 0);
  assert.equal(fromPosResult.record.play_count, 0);
  assert.equal(fromPosResult.record.best_score, 0);
  assert.equal(fromPosResult.record.best_stars, 0);
  assert.equal(fromPosResult.record.recent_runs.length, 0);
  assert.equal(fromPosResult.record.best_combo, 120);
  assert.equal(fromPosResult.record.first_combo_100_at, 200);
  assert.equal(fromPosResult.record.first_zero_miss_at, null);
  assert.equal(fromPosResult.outcome.segments[0].covered, false);
  assert.equal(fromPosResult.outcome.segments[1].covered, true);
  assert.equal(fromPosResult.record.segments[1].lit, true);
});

test('shows slow_badge on wait or reduced-speed stars and clears it when full speed catches up', () => {
  const waitTwoStars = applyRun(
    null,
    makeRun({
      mode: 'wait',
      min_speed: 1,
      max_combo: 20,
      notes: [
        { time_ms: 0, hit: true, wait_ms: 900 },
        { time_ms: 1_000, hit: true, wait_ms: 900 },
        { time_ms: 2_000, hit: true, wait_ms: 900 },
        { time_ms: 3_000, hit: true, wait_ms: 900 },
      ],
    }),
    plan,
    4_000,
    10,
  );
  assert.equal(waitTwoStars.outcome.slow, true);
  assert.equal(waitTwoStars.outcome.stars, 2);
  assert.equal(waitTwoStars.record.best_stars, 2);
  assert.equal(waitTwoStars.record.best_full_speed_stars, 0);
  assert.equal(waitTwoStars.outcome.slow_badge, true);

  const fastZeroStar = applyRun(
    waitTwoStars.record,
    makeRun({
      mode: 'follow',
      min_speed: 1,
      max_combo: 10,
      notes: [
        { time_ms: 0, hit: true, offset_ms: 200 },
        { time_ms: 1_000, hit: true, offset_ms: 200 },
        { time_ms: 2_000, hit: true, offset_ms: 200 },
        { time_ms: 3_000, hit: false },
      ],
    }),
    plan,
    4_000,
    20,
  );
  assert.equal(fastZeroStar.outcome.stars, 0);
  assert.equal(fastZeroStar.outcome.slow_badge, true);

  const fastCatchUp = applyRun(
    fastZeroStar.record,
    makeRun({
      mode: 'follow',
      min_speed: 1,
      max_combo: 30,
      notes: [
        { time_ms: 0, hit: true, offset_ms: 0 },
        { time_ms: 1_000, hit: true, offset_ms: 200 },
        { time_ms: 2_000, hit: true, offset_ms: 200 },
        { time_ms: 3_000, hit: true, offset_ms: 200 },
      ],
    }),
    plan,
    4_000,
    30,
  );
  assert.equal(fastCatchUp.outcome.stars, 2);
  assert.equal(fastCatchUp.record.best_full_speed_stars, 2);
  assert.equal(fastCatchUp.outcome.slow_badge, false);
});

test('never decreases any record field on a lower-scoring run and caps recent_runs at 20', () => {
  const first = applyRun(
    null,
    makeRun({
      notes: makeRun().notes.map((note) => ({ ...note, wrong_before: true })),
    }),
    plan,
    4_000,
    10,
  ).record;
  assert.equal(first.first_zero_miss_at, 10);

  let current = first;
  for (let runIndex = 0; runIndex < 24; runIndex += 1) {
    current = applyRun(
      current,
      makeRun({
        min_speed: 0.8,
        max_combo: 5,
        notes: makeRun().notes.map((note) => ({ ...note, hit: false })),
      }),
      plan,
      4_000,
      20 + runIndex,
    ).record;
  }
  assert.equal(current.best_score, 100);
  assert.equal(current.best_stars, 3);
  assert.equal(current.best_full_speed_stars, 3);
  assert.equal(current.best_combo, 100);
  assert.equal(current.play_count, 25);
  assert.equal(current.first_played_at, 10);
  assert.equal(current.last_played_at, 43);
  assert.equal(current.first_star_at, 10);
  assert.equal(current.first_three_stars_at, 10);
  assert.equal(current.all_lit_at, 10);
  assert.equal(current.first_combo_100_at, 10);
  assert.equal(current.first_zero_miss_at, 10);
  assert.deepEqual(current.segments.map((segment) => segment.lit), [true, true]);
  assert.deepEqual(current.segments.map((segment) => segment.first_lit_at), [10, 10]);
  assert.deepEqual(current.segments.map((segment) => segment.best_score), [100, 100]);
  assert.equal(current.recent_runs.length, 20);
  assert.equal(current.recent_runs[0].at, 24);
  assert.equal(current.recent_runs[19].at, 43);
});

test('resets segments after a fingerprint change while preserving stars, best_score, and timestamps', () => {
  const old = applyRun(null, makeRun(), plan, 4_000, 10).record;
  const newPlan: SegmentPlan = {
    fingerprint: 'v1:3:5',
    segments: [
      { index: 0, first_note_ms: 0, last_note_ms: 0, start_ms: 0, end_ms: 1_000 },
      { index: 1, first_note_ms: 1_000, last_note_ms: 1_000, start_ms: 1_000, end_ms: 2_000 },
      { index: 2, first_note_ms: 2_000, last_note_ms: 3_000, start_ms: 2_000, end_ms: 4_000 },
    ],
  };
  const lowRun = makeRun({
    max_combo: 4,
    notes: makeRun().notes.map((note) => ({ ...note, hit: false })),
  });
  const result = applyRun(old, lowRun, newPlan, 4_000, 20);
  assert.equal(result.record.segment_fingerprint, newPlan.fingerprint);
  assert.equal(result.record.best_score, 100);
  assert.equal(result.record.best_stars, 3);
  assert.equal(result.record.best_full_speed_stars, 3);
  assert.equal(result.record.all_lit_at, 10);
  assert.equal(result.record.first_three_stars_at, 10);
  assert.equal(result.record.segments.length, 3);
  assert.equal(result.record.segments.every((segment) => !segment.lit), true);
  assert.equal(result.record.segments.every((segment) => segment.attempts === 1), true);
});

test('evaluates segment tones, 48-bucket timeline, milestones priority, fallback, and all four suggestions', () => {
  const firstTry = applyRun(
    null,
    makeRun({
      max_combo: 10,
      notes: [
        { time_ms: 0, hit: true, offset_ms: 0 },
        { time_ms: 1_000, hit: false },
        { time_ms: 2_000, hit: true, offset_ms: 200 },
        { time_ms: 3_000, hit: true, offset_ms: 200 },
      ],
    }),
    plan,
    4_000,
    10,
  );
  assert.equal(firstTry.outcome.segments[0].score, 50);
  assert.equal(firstTry.outcome.segments[0].tone, 'unsteady');
  assert.equal(firstTry.outcome.segments[1].score, 75);
  assert.equal(firstTry.outcome.segments[1].tone, 'unsteady');
  assert.deepEqual(firstTry.outcome.suggestion, { kind: 'slow_down', segment: 0, speed_pct: 80 });
  assert.deepEqual(firstTry.outcome.milestones, [{ kind: 'first_star' }, { kind: 'first_play' }]);

  const secondTry = applyRun(
    firstTry.record,
    makeRun({
      max_combo: 20,
      notes: [
        { time_ms: 0, hit: true, offset_ms: 200 },
        { time_ms: 1_000, hit: true, offset_ms: 200 },
        { time_ms: 2_000, hit: true, offset_ms: 0 },
        { time_ms: 3_000, hit: true, offset_ms: 0 },
      ],
    }),
    plan,
    4_000,
    20,
  );
  assert.equal(secondTry.outcome.segments[0].score, 75);
  assert.equal(secondTry.outcome.segments[0].tone, 'improved');
  assert.equal(secondTry.outcome.segments[1].score, 100);
  assert.equal(secondTry.outcome.segments[1].newly_lit, true);
  assert.equal(secondTry.outcome.segments[1].tone, 'improved');
  assert.deepEqual(secondTry.outcome.suggestion, { kind: 'practice_segment', segment: 0 });
  assert.deepEqual(secondTry.outcome.milestones, [
    { kind: 'segment_first_lit', segment: 1 },
    { kind: 'best_score_up', from: 63, to: 88 },
  ]);

  const thirdTryPartial = applyRun(
    secondTry.record,
    makeRun({
      scope: 'segment',
      range_start_ms: 2_000,
      range_end_ms: 4_000,
      min_speed: 0.8,
      max_combo: 15,
      notes: [
        { time_ms: 2_000, hit: true, offset_ms: 0 },
        { time_ms: 3_000, hit: true, offset_ms: 0 },
      ],
    }),
    plan,
    4_000,
    30,
  );
  assert.equal(thirdTryPartial.outcome.segments[0].tone, 'empty');
  assert.equal(thirdTryPartial.outcome.segments[1].tone, 'stable');
  assert.deepEqual(thirdTryPartial.outcome.timeline.slice(0, 24), Array.from({ length: 24 }, () => 'empty'));
  assert.deepEqual(thirdTryPartial.outcome.timeline.slice(24), Array.from({ length: 24 }, () => 'stable'));
  assert.deepEqual(thirdTryPartial.outcome.suggestion, { kind: 'try_full_speed' });
  assert.deepEqual(thirdTryPartial.outcome.milestones, []);

  const emptyPlan: SegmentPlan = { fingerprint: 'v1:0:0', segments: [] };
  const emptyOutcome = applyRun(null, makeRun({ notes: [] }), emptyPlan, 0, 40);
  assert.deepEqual(emptyOutcome.outcome.timeline, Array.from({ length: 48 }, () => 'empty'));
});

test('splits notes at segment boundaries before grouping nodes so nodes never cross segments', () => {
  const crossBoundaryNotes = [
    { time_ms: 0, hit: true, offset_ms: 0 },
    { time_ms: 1_980, hit: false },
    { time_ms: 2_000, hit: true, offset_ms: 0 },
    { time_ms: 3_000, hit: true, offset_ms: 0 },
  ];
  const result = applyRun(null, makeRun({ notes: crossBoundaryNotes }), plan, 4_000, 10);
  assert.equal(result.outcome.segments[0].score, 50);
  assert.equal(result.outcome.segments[1].score, 100);
  assert.equal(result.outcome.score, 75);
});

test('rework: all_segments_lit does not fire again after a fingerprint reset re-lights everything', () => {
  const old = applyRun(null, makeRun(), plan, 4_000, 10).record;
  assert.equal(old.all_lit_at, 10);
  const newPlan: SegmentPlan = {
    fingerprint: 'v1:2:5',
    segments: [
      { index: 0, first_note_ms: 0, last_note_ms: 1_000, start_ms: 0, end_ms: 2_000 },
      { index: 1, first_note_ms: 2_000, last_note_ms: 3_000, start_ms: 2_000, end_ms: 4_000 },
    ],
  };
  const result = applyRun(old, makeRun(), newPlan, 4_000, 20);
  assert.deepEqual(result.record.segments.map((segment) => segment.lit), [true, true]);
  assert.equal(result.record.all_lit_at, 10);
  const kinds = result.outcome.milestones.map((milestone) => milestone.kind);
  assert.equal(kinds.includes('all_segments_lit'), false);
  assert.equal(kinds.includes('segment_first_lit'), true);
});

test('rework: applyRun floors fractional now for every timestamp', () => {
  const result = applyRun(null, makeRun(), plan, 4_000, 1_700_000_000.987);
  const record = result.record;
  for (const value of [
    record.first_played_at,
    record.last_played_at,
    record.first_star_at,
    record.first_three_stars_at,
    record.all_lit_at,
    record.first_combo_100_at,
    record.first_zero_miss_at,
    record.recent_runs[0].at,
    record.segments[0].first_lit_at,
  ]) {
    assert.equal(value, 1_700_000_000);
  }
});

test('rework: suggestion targets the weakest covered segment even when it was lit before (all-lit then flubbed)', () => {
  const allLit = applyRun(null, makeRun(), plan, 4_000, 10).record;
  // 第 1 段 50 分、第 0 段 75 分，两段之前都亮过、本局都没亮。
  const flub = makeRun({
    notes: [
      { time_ms: 0, hit: true, offset_ms: 0 },
      { time_ms: 1_000, hit: true, offset_ms: 300 },
      { time_ms: 2_000, hit: true, offset_ms: 0 },
      { time_ms: 3_000, hit: false, offset_ms: 0 },
    ],
  });
  const result = applyRun(allLit, flub, plan, 4_000, 20);
  assert.deepEqual(result.outcome.segments.map((segment) => segment.score), [88, 50]);
  assert.deepEqual(result.outcome.suggestion, { kind: 'slow_down', segment: 1, speed_pct: 80 });
});

test('rework: suggestion skips segments lit this run and picks the weakest remaining covered one', () => {
  const longPlan: SegmentPlan = {
    fingerprint: 'v1:2:23',
    segments: [
      { index: 0, first_note_ms: 0, last_note_ms: 20_000, start_ms: 0, end_ms: 20_500 },
      { index: 1, first_note_ms: 21_000, last_note_ms: 22_000, start_ms: 21_000, end_ms: 23_000 },
    ],
  };
  // 段 0：4 个 1.0 + 17 个 0.75 → 80 分，未亮；段 1：全对 100 分，本局点亮。
  const notes = [
    ...Array.from({ length: 21 }, (_, index) => ({ time_ms: index * 1_000, hit: true, offset_ms: index < 4 ? 0 : 300 })),
    { time_ms: 21_000, hit: true, offset_ms: 0 },
    { time_ms: 22_000, hit: true, offset_ms: 0 },
  ];
  const result = applyRun(null, makeRun({ notes, range_end_ms: 23_000 }), longPlan, 23_000, 10);
  assert.deepEqual(result.outcome.segments.map((segment) => [segment.score, segment.lit_now]), [[80, false], [100, true]]);
  assert.deepEqual(result.outcome.suggestion, { kind: 'practice_segment', segment: 0 });
});

test('rework: a plan with the same fingerprint but different segment count is treated as a reset', () => {
  const old = applyRun(null, makeRun(), plan, 4_000, 10).record;
  const samePrintPlan: SegmentPlan = {
    fingerprint: plan.fingerprint,
    segments: [{ index: 0, first_note_ms: 0, last_note_ms: 3_000, start_ms: 0, end_ms: 4_000 }],
  };
  const result = applyRun(old, makeRun(), samePrintPlan, 4_000, 20);
  assert.equal(result.record.segments.length, 1);
  assert.equal(result.record.segments[0].attempts, 1);
  assert.equal(result.record.segments[0].first_lit_at, 20);
});

test('rework: zero-node plan and zero-node full run do not count as a play', () => {
  const emptyPlan: SegmentPlan = { fingerprint: 'v1:0:0', segments: [] };
  const result = applyRun(null, makeRun({ notes: [], max_combo: 0 }), emptyPlan, 4_000, 10);
  assert.equal(result.record.play_count, 0);
  assert.equal(result.record.recent_runs.length, 0);
  assert.equal(result.outcome.score, 0);
  assert.equal(result.outcome.stars, 0);
  assert.deepEqual(result.outcome.segments, []);
  assert.equal(result.outcome.timeline.every((tone) => tone === 'empty'), true);
  assert.deepEqual(result.outcome.milestones, []);
  assert.equal(result.outcome.suggestion.kind, 'keep_going');

  const played = applyRun(null, makeRun(), plan, 4_000, 10).record;
  const outOfRange = applyRun(played, makeRun({ range_start_ms: 5_000, range_end_ms: 6_000, max_combo: 0 }), plan, 4_000, 20);
  assert.equal(outOfRange.record.play_count, 1);
  assert.equal(outOfRange.record.recent_runs.length, 1);
});

test('rework: one-node plan scores and counts a full play', () => {
  const onePlan: SegmentPlan = {
    fingerprint: 'v1:1:1',
    segments: [{ index: 0, first_note_ms: 500, last_note_ms: 500, start_ms: 0, end_ms: 1_000 }],
  };
  const run = makeRun({ notes: [{ time_ms: 500, hit: true, offset_ms: 0 }], range_end_ms: 1_000, max_combo: 1 });
  const result = applyRun(null, run, onePlan, 1_000, 10);
  assert.equal(result.record.play_count, 1);
  assert.equal(result.outcome.score, 100);
  assert.equal(result.record.segments[0].lit, true);
  assert.equal(result.record.all_lit_at, 10);
  assert.deepEqual(result.outcome.milestones.map((milestone) => milestone.kind), [
    'first_three_stars',
    'all_segments_lit',
    'first_star',
    'segment_first_lit',
    'first_play',
  ]);
});

test('next: zero-miss timestamp only for full-speed follow runs (PLAN-next §2.8 card 26)', () => {
  const waitRun = applyRun(null, makeRun({ mode: 'wait', notes: makeRun().notes.map((n) => ({ ...n, offset_ms: undefined, wait_ms: 100 })) }), plan, 4_000, 10);
  assert.equal(waitRun.record.first_zero_miss_at, null);
  const slowRun = applyRun(null, makeRun({ min_speed: 0.8 }), plan, 4_000, 10);
  assert.equal(slowRun.record.first_zero_miss_at, null);
  const fast = applyRun(null, makeRun(), plan, 4_000, 10);
  assert.equal(fast.record.first_zero_miss_at, 10);
});

test('next: first_score is set by the first full run and never changes', () => {
  const seg = applyRun(null, makeRun({ scope: 'segment' }), plan, 4_000, 5);
  assert.equal(seg.record.first_score, null);
  const first = applyRun(seg.record, makeRun(), plan, 4_000, 10);
  assert.equal(typeof first.record.first_score, 'number');
  const firstScore = first.record.first_score;
  const second = applyRun(first.record, makeRun({ notes: makeRun().notes.map((n) => ({ ...n, hit: false, offset_ms: undefined })) }), plan, 4_000, 20);
  assert.equal(second.record.first_score, firstScore);
});

test('suggestionFor checks merged lit history rather than only lit_now', () => {
  // First run lights segment 0 (100) and misses segment 1 (0).
  const first = applyRun(
    null,
    makeRun({
      notes: [
        { time_ms: 0, hit: true, offset_ms: 0 },
        { time_ms: 1_000, hit: true, offset_ms: 0 },
        { time_ms: 2_000, hit: false },
        { time_ms: 3_000, hit: false },
      ],
    }),
    plan,
    4_000,
    10,
  );
  assert.deepEqual(first.record.segments.map((segment) => segment.lit), [true, false]);

  // Second run: segment 0 scores 0 (already lit before), segment 1 scores 50 (still never lit).
  const second = applyRun(
    first.record,
    makeRun({
      notes: [
        { time_ms: 0, hit: false },
        { time_ms: 1_000, hit: false },
        { time_ms: 2_000, hit: true, offset_ms: 0 },
        { time_ms: 3_000, hit: false },
      ],
    }),
    plan,
    4_000,
    20,
  );
  assert.deepEqual(second.outcome.segments.map((segment) => segment.score), [0, 50]);
  assert.deepEqual(second.outcome.suggestion, { kind: 'slow_down', segment: 1, speed_pct: 80 });
});
