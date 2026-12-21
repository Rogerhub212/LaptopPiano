import assert from 'node:assert/strict';
import test from 'node:test';
import {
  RunCollector,
  isPlayerNote,
  scopeForStart,
  type CollectorNote,
  type RunStart,
} from '../src/utils/runCollector.ts';

const META = { song_id: 's1', title: 'Song', source_type: 'builtin' as const, bpm: 120 };
const NOTES: CollectorNote[] = [
  { id: 1, time_ms: 0 },
  { id: 2, time_ms: 500 },
  { id: 3, time_ms: 1000 },
  { id: 4, time_ms: 1500 },
  { id: 5, time_ms: 2000 },
];

function run(over: Partial<RunStart> = {}): RunCollector {
  return new RunCollector({
    meta: META,
    mode: 'follow',
    scope: 'full',
    start_ms: 0,
    end_ms: 2500,
    notes: NOTES,
    ...over,
  });
}

test('isPlayerNote: drums never; auto-accompaniment leaves melody; flow is melody only', () => {
  assert.equal(isPlayerNote({ role: 'melody', is_drum: true }, '21', false), false);
  assert.equal(isPlayerNote({ role: 'accompaniment' }, '21', true), false);
  assert.equal(isPlayerNote({ role: 'accompaniment' }, '21', false), true);
  assert.equal(isPlayerNote({ role: 'accompaniment' }, 'flow', false), false);
  assert.equal(isPlayerNote({ role: 'melody' }, 'flow', true), true);
});

test('scopeForStart: only the very start is a full run', () => {
  assert.equal(scopeForStart(0), 'full');
  assert.equal(scopeForStart(-5), 'full');
  assert.equal(scopeForStart(1), 'from_position');
});

test('follow run reports hits with offset, misses as not hit, sorted by time', () => {
  const c = run();
  c.hit(3, 1, -40);
  c.hit(1, 1, 12.4);
  c.missed(2, 1);
  const r = c.finish();
  assert.ok(r);
  assert.equal(r.mode, 'follow');
  assert.equal(r.scope, 'full');
  assert.equal(r.range_start_ms, 0);
  assert.equal(r.range_end_ms, 2500);
  assert.equal(r.beat_ms, 500);
  assert.deepEqual(
    r.notes.map((n) => n.time_ms),
    [0, 500, 1000, 1500, 2000],
  );
  assert.deepEqual(r.notes[0], { time_ms: 0, hit: true, offset_ms: 12 });
  assert.deepEqual(r.notes[1], { time_ms: 500, hit: false });
  assert.deepEqual(r.notes[2], { time_ms: 1000, hit: true, offset_ms: 40 });
  assert.equal(r.notes[0].wait_ms, undefined);
});

test('a note is judged once: a second hit or a later assist does not change it', () => {
  const c = run();
  c.hit(1, 1, 10);
  c.hit(1, 1, 200);
  c.assist(1, 1);
  const r = c.finish();
  assert.deepEqual(r?.notes[0], { time_ms: 0, hit: true, offset_ms: 10 });
});

test('wait_ms counts only running playback, from when the note became the waited note', () => {
  const c = run({ mode: 'wait' });
  c.advance(300); // before the note is due: does not count
  c.markWaiting([1]);
  c.advance(400);
  // paused: App stops calling advance
  c.markWaiting([1]); // re-marking keeps the first start
  c.advance(200);
  c.hit(1, 1);
  const r = c.finish();
  assert.deepEqual(r?.notes[0], { time_ms: 0, hit: true, wait_ms: 600 });
  assert.equal(r?.notes[0].offset_ms, undefined);
});

test('wait: hit without a recorded waiting start counts as no hesitation', () => {
  const c = run({ mode: 'wait' });
  c.advance(1000);
  c.hit(2, 1);
  assert.equal(c.finish()?.notes[1].wait_ms, 0);
});

test('forgiving fill is assisted and not hit; wrong key flags the due notes only', () => {
  const c = run({ mode: 'wait' });
  c.markWaiting([1]);
  c.wrongKey([1, 99]);
  c.assist(1, 1);
  c.hit(2, 1);
  c.wrongKey([2]); // already played: untouched
  const r = c.finish();
  assert.deepEqual(r?.notes[0], { time_ms: 0, hit: false, assisted: true, wrong_before: true });
  assert.deepEqual(r?.notes[1], { time_ms: 500, hit: true, wait_ms: 0 });
});

test('hold_short only marks a played note', () => {
  const c = run();
  c.hit(1, 1, 0);
  c.holdShort(1);
  c.holdShort(2);
  const r = c.finish();
  assert.equal(r?.notes[0].hold_short, true);
  assert.equal(r?.notes[1].hold_short, undefined);
});

test('min_speed samples only judged notes: a speed set before the first note is ignored', () => {
  const c = run();
  // Player dragged speed to 0.5 before starting, then back to 1.0: nothing judged at 0.5.
  c.hit(1, 1.0, 0);
  c.hit(2, 0.8, 0);
  c.missed(3, 0.7);
  c.hit(4, 1.0, 0);
  assert.equal(c.finish()?.min_speed, 0.7);
});

test('min_speed defaults to 1 when nothing was judged', () => {
  assert.equal(run().finish()?.min_speed, 1);
});

test('max_combo keeps the longest combo', () => {
  const c = run();
  c.combo(3);
  c.combo(0);
  c.combo(2);
  assert.equal(c.finish()?.max_combo, 3);
});

test('E2 seek: a run from a position excludes earlier notes and never repeats one', () => {
  // App drops the old collector on seek and starts a new one at the seek point.
  const first = run();
  first.hit(1, 1, 0);
  first.hit(2, 1, 0);
  const second = run({ scope: scopeForStart(1000), start_ms: 1000 });
  second.hit(3, 1, 0);
  second.hit(1, 1, 0); // note before the start: not part of this run
  const r = second.finish();
  assert.equal(r?.scope, 'from_position');
  assert.equal(r?.range_start_ms, 1000);
  assert.deepEqual(
    r?.notes.map((n) => [n.time_ms, n.hit]),
    [
      [1000, true],
      [1500, false],
      [2000, false],
    ],
  );
  assert.equal(second.has(1), false);
});

test('E2 seek backwards: the new run covers from the new point, old hits do not carry over', () => {
  const first = run({ scope: 'from_position', start_ms: 1500 });
  first.hit(4, 1, 0);
  const second = run({ scope: 'from_position', start_ms: 500 });
  const r = second.finish();
  assert.deepEqual(
    r?.notes.map((n) => n.hit),
    [false, false, false, false],
  );
});

test('segment run keeps notes in [start, end) only', () => {
  const c = run({ scope: 'segment', start_ms: 500, end_ms: 1500 });
  assert.equal(c.noteCount, 2);
  const r = c.finish();
  assert.equal(r?.scope, 'segment');
  assert.equal(r?.range_end_ms, 1500);
  assert.deepEqual(
    r?.notes.map((n) => n.time_ms),
    [500, 1000],
  );
});

test('E3: a run with no notes to play reports nothing', () => {
  const c = run({ notes: [] });
  assert.equal(c.noteCount, 0);
  assert.equal(c.finish(), null);
  const late = run({ scope: 'from_position', start_ms: 2400 });
  assert.equal(late.finish(), null);
});

test('unknown bpm falls back to 90 for beat_ms', () => {
  const c = run({ meta: { ...META, bpm: 0 } });
  c.hit(1, 1, 0);
  assert.equal(c.finish()?.beat_ms, 60000 / 90);
});

// Result copy takes 0-based part indexes (milestones, suggestions) and 1-based numbers
// (partTag, practicePart, partLabel, part lines). Part 0 must read as "part 1", never "part 0".
test('result strings number parts from 1', async () => {
  const { STRINGS } = await import('../src/i18n/index.ts');
  for (const loc of ['zh', 'en'] as const) {
    const r = STRINGS[loc].result;
    const lines = [
      r.milestone({ kind: 'segment_first_lit', segment: 0 }),
      r.suggestion({ kind: 'slow_down', segment: 0, speed_pct: 80 }, 0),
      r.suggestion({ kind: 'slow_down', segment: 0, speed_pct: 80 }, 1),
      r.suggestion({ kind: 'practice_segment', segment: 0 }, 0),
      r.suggestion({ kind: 'practice_segment', segment: 0 }, 1),
      r.partTag(1),
      r.practicePart(1),
      r.partLabel(1, false),
      r.partLitLine(1, 0),
      r.partNotLitLine(1, 0),
    ];
    for (const line of lines) {
      assert.match(line, /(第 1 段|[Pp]art 1\b)/, `${loc}: ${line}`);
      assert.doesNotMatch(line, /(第 0 段|[Pp]art 0\b|第 2 段|[Pp]art 2\b)/, `${loc}: ${line}`);
    }
  }
  assert.equal(STRINGS.en.result.partsLit(1, 1), '1 of 1 part lit');
  assert.equal(STRINGS.en.result.partsLit(2, 4), '2 of 4 parts lit');
});
