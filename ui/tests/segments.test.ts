import assert from 'node:assert/strict';
import test from 'node:test';
import { cutSegments } from '../src/utils/segments.ts';

test('cuts 4, 5, and 6 segments across duration and node-count boundaries', () => {
  const shortByDuration = cutSegments({
    note_times_ms: Array.from({ length: 60 }, (_, index) => index * 500),
    total_ms: 34_999,
  });
  const shortByNodes = cutSegments({
    note_times_ms: Array.from({ length: 47 }, (_, index) => index * 1_000),
    total_ms: 60_000,
  });
  const mediumLowerEdge = cutSegments({
    note_times_ms: Array.from({ length: 48 }, (_, index) => index * 700),
    total_ms: 35_000,
  });
  const mediumUpperEdge = cutSegments({
    note_times_ms: Array.from({ length: 140 }, (_, index) => index * 600),
    total_ms: 90_000,
  });
  const longByDuration = cutSegments({
    note_times_ms: Array.from({ length: 60 }, (_, index) => index * 1_500),
    total_ms: 90_001,
  });
  const longByNodes = cutSegments({
    note_times_ms: Array.from({ length: 141 }, (_, index) => index * 400),
    total_ms: 60_000,
  });
  const sparseLongDuration = cutSegments({
    note_times_ms: Array.from({ length: 10 }, (_, index) => index * 9_000),
    total_ms: 100_000,
  });

  assert.equal(shortByDuration.segments.length, 4);
  assert.equal(shortByNodes.segments.length, 4);
  assert.equal(mediumLowerEdge.segments.length, 5);
  assert.equal(mediumUpperEdge.segments.length, 5);
  assert.equal(longByDuration.segments.length, 6);
  assert.equal(longByNodes.segments.length, 6);
  assert.equal(sparseLongDuration.segments.length, 4);
});

test('handles zero nodes, single-node exemption, and <8 node downgrade while keeping >=2 nodes per segment', () => {
  const emptyPlan = cutSegments({ note_times_ms: [], total_ms: 5_000 });
  assert.deepEqual(emptyPlan, { fingerprint: 'v1:0:0', segments: [] });

  const singlePlan = cutSegments({ note_times_ms: [250, 290], total_ms: 1_000 });
  assert.equal(singlePlan.fingerprint, 'v1:1:1');
  assert.deepEqual(singlePlan.segments, [
    { index: 0, first_note_ms: 250, last_note_ms: 250, start_ms: 0, end_ms: 1_000 },
  ]);

  const expectedCounts: Record<number, number> = {
    2: 1,
    3: 1,
    4: 2,
    5: 2,
    6: 3,
    7: 3,
  };
  for (let nodeCount = 2; nodeCount <= 20; nodeCount += 1) {
    const anchors = Array.from({ length: nodeCount }, (_, index) => 100 + index * 500);
    const plan = cutSegments({ note_times_ms: anchors, total_ms: nodeCount * 600 });
    const expectedSegmentCount = nodeCount < 8 ? expectedCounts[nodeCount] : 4;
    assert.equal(plan.segments.length, expectedSegmentCount);
    assert.equal(plan.fingerprint, `v1:${expectedSegmentCount}:${nodeCount}`);
    for (const segment of plan.segments) {
      const inside = anchors.filter((timeMs) => timeMs >= segment.start_ms && timeMs < segment.end_ms);
      assert.ok(inside.length >= 2);
      assert.equal(segment.first_note_ms, inside[0]);
      assert.equal(segment.last_note_ms, inside[inside.length - 1]);
    }
  }
});

test('anchors node merging at 55ms without chaining and never splits chords across segments', () => {
  const plan = cutSegments({ note_times_ms: [0, 54, 110, 164, 300, 301, 500], total_ms: 1_000 });
  assert.equal(plan.fingerprint, 'v1:2:4');
  assert.equal(plan.segments.length, 2);
  assert.deepEqual(plan.segments.map((segment) => [segment.start_ms, segment.end_ms]), [[0, 300], [300, 1_000]]);

  const arpeggioPlan = cutSegments({
    note_times_ms: [0, 54, 108, 500, 1_000, 1_500, 2_000, 2_500, 3_000],
    total_ms: 4_000,
  });
  assert.equal(arpeggioPlan.fingerprint, 'v1:4:8');

  const chordNotes = [
    0,
    500,
    1_000,
    1_025,
    1_050,
    1_800,
    2_300,
    2_800,
    3_300,
    3_800,
  ];
  const chordPlan = cutSegments({ note_times_ms: chordNotes, total_ms: 4_500 });
  const chordSegments = chordPlan.segments.filter(
    (segment) => [1_000, 1_025, 1_050].some((timeMs) => timeMs >= segment.start_ms && timeMs < segment.end_ms),
  );
  assert.equal(chordSegments.length, 1);
});

test('produces identical SegmentPlan on repeated calls regardless of input note order', () => {
  const input = { note_times_ms: [500, 0, 1_000, 1_050, 2_000, 3_000, 4_000, 5_000, 6_000], total_ms: 7_000 };
  const first = cutSegments(input);
  const second = cutSegments({ note_times_ms: [...input.note_times_ms].reverse(), total_ms: 7_000 });
  assert.deepEqual(first, second);
  for (const segment of first.segments.slice(1)) {
    assert.ok(input.note_times_ms.includes(segment.start_ms));
  }
  assert.equal(first.segments[0]?.start_ms, 0);
  assert.equal(first.segments.at(-1)?.end_ms, 7_000);
});

test('prefers bar downbeats when gaps are within 10% of max gap, without overriding much larger phrase rests', () => {
  const beatEvents = Array.from({ length: 16 }, (_, beatIndex) => ({
    time_ms: beatIndex * 500,
    bar_index: Math.floor(beatIndex / 4),
    beat_in_bar: beatIndex % 4,
    accent: beatIndex % 4 === 0 ? ('strong' as const) : ('weak' as const),
  }));

  const nearCutTimes = [0, 500, 1_000, 2_000, 3_080, 3_600, 4_200, 4_800, 5_400, 6_000];
  const offBeatWinsWithoutGrid = cutSegments({ note_times_ms: nearCutTimes, total_ms: 7_000 });
  const downbeatWinsWithinTenPct = cutSegments({
    note_times_ms: nearCutTimes,
    total_ms: 7_000,
    beat_events: beatEvents,
  });
  assert.equal(offBeatWinsWithoutGrid.segments[1].start_ms, 3_080);
  assert.equal(downbeatWinsWithinTenPct.segments[1].start_ms, 2_000);

  const bigPhraseRestTimes = [0, 500, 1_000, 2_000, 4_500, 5_000, 5_500, 6_000, 6_500, 7_000];
  const phraseRestPreserved = cutSegments({
    note_times_ms: bigPhraseRestTimes,
    total_ms: 8_000,
    beat_events: beatEvents,
  });
  assert.equal(phraseRestPreserved.segments[1].start_ms, 4_500);
});

test('rework: last segment end_ms covers notes at or after total_ms', () => {
  const atTotal = cutSegments({ note_times_ms: [0, 1_000, 2_000, 3_000, 4_000], total_ms: 4_000 });
  const last = atTotal.segments[atTotal.segments.length - 1];
  assert.equal(last.end_ms, 4_001);
  assert.ok(4_000 >= last.start_ms && 4_000 < last.end_ms);

  // 并入末节点但晚于锚点的音也要落进末段。
  const chordTail = cutSegments({ note_times_ms: [0, 1_000, 2_000, 3_000, 3_950, 4_000], total_ms: 3_950 });
  assert.equal(chordTail.segments[chordTail.segments.length - 1].end_ms, 4_001);

  const normal = cutSegments({ note_times_ms: [0, 1_000, 2_000, 3_000], total_ms: 10_000 });
  assert.equal(normal.segments[normal.segments.length - 1].end_ms, 10_000);
});
