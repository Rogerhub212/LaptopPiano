import assert from 'node:assert/strict';
import test from 'node:test';
import type { TimelineBeatEvent } from '../src/types/music.ts';
import {
  DEFAULT_PREROLL_SEC,
  MetronomeCursor,
  type MetronomeTick,
} from '../src/utils/metronomeCursor.ts';

function make68At120Bpm(bars = 2): TimelineBeatEvent[] {
  const events: TimelineBeatEvent[] = [];
  for (let bar = 0; bar < bars; bar++) {
    for (let beat = 0; beat < 6; beat++) {
      events.push({
        time_ms: (bar * 6 + beat) * 250,
        bar_index: bar,
        beat_in_bar: beat,
        accent: beat === 0 ? 'strong' : beat === 3 ? 'medium' : 'weak',
      });
    }
  }
  return events;
}

function make54At120Bpm(bars = 2): TimelineBeatEvent[] {
  const events: TimelineBeatEvent[] = [];
  for (let bar = 0; bar < bars; bar++) {
    for (let beat = 0; beat < 5; beat++) {
      events.push({
        time_ms: (bar * 5 + beat) * 500,
        bar_index: bar,
        beat_in_bar: beat,
        accent: beat === 0 ? 'strong' : 'weak',
      });
    }
  }
  return events;
}

test('120 BPM 6/8 has 1500ms measures, strong beat 1 at 0ms, and medium beat 4 at 750ms', () => {
  const ticks: MetronomeTick[] = [];
  const cursor = new MetronomeCursor({
    prerollSec: DEFAULT_PREROLL_SEC,
    onBeat: (t) => ticks.push(t),
  });
  cursor.setEvents(make68At120Bpm(2));

  // Step through 2.0s after preroll in 10ms increments
  for (let ms = 0; ms <= 3600; ms += 10) {
    cursor.advanceTo(ms / 1000, true);
  }

  // Expect 6 beats in bar 0 (0..1250ms) + bar 1 beats at 1500, 1750, 2000ms = 9 ticks
  assert.equal(ticks.length, 9);
  assert.equal(Math.round((ticks[0].time - DEFAULT_PREROLL_SEC) * 1000), 0);
  assert.equal(ticks[0].accent, 'strong');
  assert.equal(ticks[0].isAccented, true);

  // 4th eighth note (beatInBar = 3) at 750ms with medium accent
  assert.equal(Math.round((ticks[3].time - DEFAULT_PREROLL_SEC) * 1000), 750);
  assert.equal(ticks[3].barIndex, 0);
  assert.equal(ticks[3].beatInBar, 3);
  assert.equal(ticks[3].accent, 'medium');
  assert.equal(ticks[3].isAccented, false);

  // Bar 2 downbeat at 1500ms -> 1500ms measure duration
  assert.equal(Math.round((ticks[6].time - DEFAULT_PREROLL_SEC) * 1000), 1500);
  assert.equal(ticks[6].barIndex, 1);
  assert.equal(ticks[6].beatInBar, 0);
  assert.equal(ticks[6].accent, 'strong');
  assert.equal(ticks[6].isAccented, true);
});

test('5/4 meter spaces 5 quarter-note beats per 2500ms bar with strong downbeat only', () => {
  const ticks: MetronomeTick[] = [];
  const cursor = new MetronomeCursor({
    prerollSec: DEFAULT_PREROLL_SEC,
    onBeat: (t) => ticks.push(t),
  });
  cursor.setEvents(make54At120Bpm(2));

  cursor.advanceTo(DEFAULT_PREROLL_SEC + 4.6, true);

  assert.equal(ticks.length, 10);
  assert.deepEqual(
    ticks.map((t) => Math.round((t.time - DEFAULT_PREROLL_SEC) * 1000)),
    [0, 500, 1000, 1500, 2000, 2500, 3000, 3500, 4000, 4500],
  );
  assert.deepEqual(
    ticks.map((t) => t.accent),
    ['strong', 'weak', 'weak', 'weak', 'weak', 'strong', 'weak', 'weak', 'weak', 'weak'],
  );
});

test('follows 120 -> 60 BPM tempo change without drifting from accompaniment score time', () => {
  const tempoChangeBeats: TimelineBeatEvent[] = [
    // Bar 0 at 120 BPM (500ms/beat)
    { time_ms: 0, bar_index: 0, beat_in_bar: 0, accent: 'strong' },
    { time_ms: 500, bar_index: 0, beat_in_bar: 1, accent: 'weak' },
    { time_ms: 1000, bar_index: 0, beat_in_bar: 2, accent: 'medium' },
    { time_ms: 1500, bar_index: 0, beat_in_bar: 3, accent: 'weak' },
    // Bar 1 switches to 60 BPM (1000ms/beat)
    { time_ms: 2000, bar_index: 1, beat_in_bar: 0, accent: 'strong' },
    { time_ms: 3000, bar_index: 1, beat_in_bar: 1, accent: 'weak' },
    { time_ms: 4000, bar_index: 1, beat_in_bar: 2, accent: 'medium' },
    { time_ms: 5000, bar_index: 1, beat_in_bar: 3, accent: 'weak' },
  ];

  const ticks: MetronomeTick[] = [];
  const cursor = new MetronomeCursor({
    prerollSec: DEFAULT_PREROLL_SEC,
    onBeat: (t) => ticks.push(t),
  });
  cursor.setEvents(tempoChangeBeats);

  const accompanimentDownbeatSec = DEFAULT_PREROLL_SEC + 2.0;
  let scoreTime = 0;
  for (let frame = 0; frame < 700; frame++) {
    scoreTime += 0.01;
    cursor.advanceTo(scoreTime, true);
  }

  assert.deepEqual(
    ticks.map((t) => Math.round((t.time - DEFAULT_PREROLL_SEC) * 1000)),
    [0, 500, 1000, 1500, 2000, 3000, 4000, 5000],
  );
  assert.equal(ticks[4].time, accompanimentDownbeatSec);
  assert.equal(ticks[4].accent, 'strong');
});

test('0.5x playback speed advances in score time without double-scaling beat timestamps', () => {
  const ticksWithWallClock: Array<{ wallMs: number; scoreMs: number }> = [];
  let wallMs = 0;
  const speed = 0.5;
  let scoreTime = 0;

  const cursor = new MetronomeCursor({
    prerollSec: DEFAULT_PREROLL_SEC,
    onBeat: (tick) => {
      ticksWithWallClock.push({
        wallMs,
        scoreMs: Math.round((tick.time - DEFAULT_PREROLL_SEC) * 1000),
      });
    },
  });
  cursor.setEvents(make68At120Bpm(1));

  // Step 6 seconds of wall time at 0.5x speed => 3.0s of score time (covers PREROLL 1.6s + 1.4s of bar 0)
  for (let step = 1; step <= 240; step++) {
    wallMs = step * 25;
    scoreTime = (wallMs * speed) / 1000;
    cursor.advanceTo(scoreTime, true);
  }

  // At 0.5x speed, 250ms score beats occur every 500ms of wall clock after the 3200ms wall-clock preroll
  assert.deepEqual(ticksWithWallClock, [
    { wallMs: 3200, scoreMs: 0 },
    { wallMs: 3700, scoreMs: 250 },
    { wallMs: 4200, scoreMs: 500 },
    { wallMs: 4700, scoreMs: 750 },
    { wallMs: 5200, scoreMs: 1000 },
    { wallMs: 5700, scoreMs: 1250 },
  ]);
});

test('seek forward and backward fires first beat at or after seek time without replaying past beats', () => {
  const ticks: MetronomeTick[] = [];
  const cursor = new MetronomeCursor({
    prerollSec: DEFAULT_PREROLL_SEC,
    onBeat: (t) => ticks.push(t),
  });
  cursor.setEvents(make68At120Bpm(2));

  // Play past first two beats (0ms, 250ms)
  cursor.advanceTo(DEFAULT_PREROLL_SEC + 0.3, true);
  assert.deepEqual(
    ticks.map((t) => Math.round((t.time - DEFAULT_PREROLL_SEC) * 1000)),
    [0, 250],
  );

  // Seek forward to exact 750ms beat (4th eighth note, medium accent)
  ticks.length = 0;
  cursor.seekTo(DEFAULT_PREROLL_SEC + 0.75);
  cursor.advanceTo(DEFAULT_PREROLL_SEC + 0.8, true);
  assert.equal(ticks.length, 1);
  assert.equal(Math.round((ticks[0].time - DEFAULT_PREROLL_SEC) * 1000), 750);
  assert.equal(ticks[0].accent, 'medium');

  // Seek forward slightly past 1000ms (1010ms) -> skips 1000ms, fires 1250ms
  ticks.length = 0;
  cursor.seekTo(DEFAULT_PREROLL_SEC + 1.01);
  cursor.advanceTo(DEFAULT_PREROLL_SEC + 1.3, true);
  assert.deepEqual(
    ticks.map((t) => Math.round((t.time - DEFAULT_PREROLL_SEC) * 1000)),
    [1250],
  );

  // Seek backward to 500ms -> fires 500ms, 750ms
  ticks.length = 0;
  cursor.seekTo(DEFAULT_PREROLL_SEC + 0.5);
  cursor.advanceTo(DEFAULT_PREROLL_SEC + 0.8, true);
  assert.deepEqual(
    ticks.map((t) => Math.round((t.time - DEFAULT_PREROLL_SEC) * 1000)),
    [500, 750],
  );
});

test('toggling metronome on mid-song never dumps past beats and empty beat_events falls back cleanly', () => {
  const ticks: MetronomeTick[] = [];
  const cursor = new MetronomeCursor({
    prerollSec: DEFAULT_PREROLL_SEC,
    onBeat: (t) => ticks.push(t),
  });
  cursor.setEvents(make68At120Bpm(2));

  // Advance muted past 0ms..600ms
  cursor.advanceTo(DEFAULT_PREROLL_SEC + 0.6, false);
  assert.equal(ticks.length, 0);

  // Turn metronome on at 0.8s -> only 750ms beat fires, not 0/250/500
  cursor.advanceTo(DEFAULT_PREROLL_SEC + 0.8, true);
  assert.deepEqual(
    ticks.map((t) => Math.round((t.time - DEFAULT_PREROLL_SEC) * 1000)),
    [750],
  );

  // Graceful fallback when beat_events is undefined/empty
  ticks.length = 0;
  cursor.setEvents(undefined, { bpm: 120, beatsPerBar: 3 });
  assert.equal(cursor.usingBeatEvents, false);
  cursor.advanceTo(DEFAULT_PREROLL_SEC + 1.1, true);
  assert.deepEqual(
    ticks.map((t) => ({
      ms: Math.round((t.time - DEFAULT_PREROLL_SEC) * 1000),
      accent: t.accent,
    })),
    [
      { ms: 0, accent: 'strong' },
      { ms: 500, accent: 'weak' },
      { ms: 1000, accent: 'weak' },
    ],
  );

  // Seek backward in fallback mode to 500ms -> next beat is 500ms
  ticks.length = 0;
  cursor.seekTo(DEFAULT_PREROLL_SEC + 0.5);
  cursor.advanceTo(DEFAULT_PREROLL_SEC + 1.6, true);
  assert.deepEqual(
    ticks.map((t) => ({
      ms: Math.round((t.time - DEFAULT_PREROLL_SEC) * 1000),
      accent: t.accent,
    })),
    [
      { ms: 500, accent: 'weak' },
      { ms: 1000, accent: 'weak' },
      { ms: 1500, accent: 'strong' },
    ],
  );
});
