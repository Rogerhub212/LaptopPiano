import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BREATH_RANGE,
  DEFAULT_FREESTYLE_SETTINGS,
  FREESTYLE_SETTINGS_KEY,
  formatTakeClock,
  loadFreestyleSettings,
  normalizeFreestyleSettings,
  saveFreestyleSettings,
  soundingPitch,
  touchVelocity,
  validateWorkTitle,
  type TouchContext,
} from '../src/utils/freestyleSettings.ts';

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
}

test('defaults match the contract', () => {
  assert.deepEqual(
    { ...DEFAULT_FREESTYLE_SETTINGS },
    {
      layout: '36',
      transpose: 0,
      metronome: false,
      bpm: 90,
      split: false,
      leftProgram: 4,
      splitPoint: 60,
      octave: 0,
      touch: 'balanced',
      pedalMode: 'hold',
      countIn: 'off',
    },
  );
  assert.ok(Object.isFrozen(DEFAULT_FREESTYLE_SETTINGS));
});

test('missing storage, empty value, broken JSON and non-objects load the defaults', () => {
  assert.deepEqual(loadFreestyleSettings(null), { ...DEFAULT_FREESTYLE_SETTINGS });
  assert.deepEqual(loadFreestyleSettings(memoryStorage()), { ...DEFAULT_FREESTYLE_SETTINGS });
  for (const raw of ['{not json', 'null', '42', '"x"', '[1,2]']) {
    const loaded = loadFreestyleSettings(memoryStorage({ [FREESTYLE_SETTINGS_KEY]: raw }));
    assert.deepEqual(loaded, { ...DEFAULT_FREESTYLE_SETTINGS }, raw);
  }
  const throwing = {
    getItem: () => {
      throw new Error('blocked');
    },
    setItem: () => {
      throw new Error('blocked');
    },
  };
  assert.deepEqual(loadFreestyleSettings(throwing), { ...DEFAULT_FREESTYLE_SETTINGS });
  assert.doesNotThrow(() => saveFreestyleSettings({ ...DEFAULT_FREESTYLE_SETTINGS }, throwing));
});

test('bad field values fall back per field; numbers are clamped and rounded', () => {
  const s = normalizeFreestyleSettings({
    layout: 'flow',
    transpose: 30,
    metronome: 'yes',
    bpm: 10,
    split: true,
    leftProgram: 5,
    splitPoint: 200,
    octave: -9,
    touch: 'loud',
    pedalMode: 'toggle',
    countIn: 'bar',
    extra: 1,
  });
  assert.deepEqual(s, {
    layout: '36',
    transpose: 12,
    metronome: false,
    bpm: 40,
    split: true,
    leftProgram: 4,
    splitPoint: 84,
    octave: -2,
    touch: 'balanced',
    pedalMode: 'toggle',
    countIn: 'bar',
  });
  assert.equal(normalizeFreestyleSettings({ transpose: -40 }).transpose, -12);
  assert.equal(normalizeFreestyleSettings({ bpm: 999 }).bpm, 200);
  assert.equal(normalizeFreestyleSettings({ bpm: 120.6 }).bpm, 121);
  assert.equal(normalizeFreestyleSettings({ octave: 5 }).octave, 2);
  assert.equal(normalizeFreestyleSettings({ splitPoint: 0 }).splitPoint, 36);
  assert.equal(normalizeFreestyleSettings({ bpm: Number.NaN }).bpm, 90);
  assert.equal(normalizeFreestyleSettings({ leftProgram: 48 }).leftProgram, 48);
  assert.equal(normalizeFreestyleSettings({ layout: '21' }).layout, '21');
});

test('save then load round-trips, and saving normalizes first', () => {
  const storage = memoryStorage();
  const custom = {
    ...DEFAULT_FREESTYLE_SETTINGS,
    layout: '21' as const,
    transpose: -5,
    metronome: true,
    bpm: 132,
    split: true,
    leftProgram: 32 as const,
    splitPoint: 55,
    octave: 1,
    touch: 'breath' as const,
    pedalMode: 'toggle' as const,
    countIn: 'bar' as const,
  };
  saveFreestyleSettings(custom, storage);
  assert.deepEqual(loadFreestyleSettings(storage), custom);
  saveFreestyleSettings({ ...custom, bpm: 500 }, storage);
  assert.equal(JSON.parse(storage.data.get(FREESTYLE_SETTINGS_KEY) ?? '{}').bpm, 200);
});

const ctx = (over: Partial<TouchContext> = {}): TouchContext => ({
  held: 1,
  pitch: 60,
  sinceLastMs: Infinity,
  rand: 0.5,
  ...over,
});

test('touch: three fixed styles sit on their base and wobble at most ±4', () => {
  assert.equal(touchVelocity('soft', ctx()), 68);
  assert.equal(touchVelocity('balanced', ctx()), 92);
  assert.equal(touchVelocity('bright', ctx()), 112);
  for (const [style, base] of [
    ['soft', 68],
    ['balanced', 92],
    ['bright', 112],
  ] as const) {
    const lo = touchVelocity(style, ctx({ rand: 0 }));
    const hi = touchVelocity(style, ctx({ rand: 0.9999 }));
    assert.equal(lo, base - 4, style);
    assert.equal(hi, base + 4, style);
    // Context does not change a fixed style.
    assert.equal(touchVelocity(style, ctx({ held: 6, pitch: 100, sinceLastMs: 10 })), base);
  }
  // Out-of-range rand is clamped, not extrapolated.
  assert.equal(touchVelocity('balanced', ctx({ rand: 5 })), 96);
  assert.equal(touchVelocity('balanced', ctx({ rand: -1 })), 88);
});

test('touch: breath gets lighter with chords, high notes and fast runs, within 50–118', () => {
  const single = touchVelocity('breath', ctx());
  const chord3 = touchVelocity('breath', ctx({ held: 3 }));
  const high = touchVelocity('breath', ctx({ pitch: 84 }));
  const fast = touchVelocity('breath', ctx({ sinceLastMs: 80 }));
  const medium = touchVelocity('breath', ctx({ sinceLastMs: 200 }));
  assert.equal(single, 104);
  assert.ok(chord3 < single, 'chord lighter');
  assert.ok(high < single, 'high register lighter');
  assert.ok(fast < medium && medium < single, 'faster is lighter');
  let min = Infinity;
  let max = -Infinity;
  for (const held of [1, 2, 4, 10, 20]) {
    for (const pitch of [21, 60, 90, 108]) {
      for (const sinceLastMs of [0, 150, 400, Infinity]) {
        for (const rand of [0, 0.5, 0.9999]) {
          const v = touchVelocity('breath', { held, pitch, sinceLastMs, rand });
          min = Math.min(min, v);
          max = Math.max(max, v);
        }
      }
    }
  }
  assert.ok(min >= BREATH_RANGE[0], `min ${min}`);
  assert.ok(max <= BREATH_RANGE[1], `max ${max}`);
  assert.equal(min, 50, 'a big fast high chord bottoms out at 50');
});

test('sounding pitch applies transpose and octave and stays on 88 keys', () => {
  assert.equal(soundingPitch(60, { transpose: 0, octave: 0 }), 60);
  assert.equal(soundingPitch(60, { transpose: -3, octave: 1 }), 69);
  assert.equal(soundingPitch(83, { transpose: 12, octave: 2 }), 108);
  assert.equal(soundingPitch(48, { transpose: -12, octave: -2 }), 21);
});

test('work title: trimmed, 1–40 characters', () => {
  assert.deepEqual(validateWorkTitle('  夜里  '), { ok: true, title: '夜里' });
  assert.deepEqual(validateWorkTitle('   '), { ok: false });
  assert.deepEqual(validateWorkTitle(''), { ok: false });
  assert.equal(validateWorkTitle('字'.repeat(40)).ok, true);
  assert.equal(validateWorkTitle('字'.repeat(41)).ok, false);
  // Counted in characters, not UTF-16 units.
  assert.equal(validateWorkTitle('🎹'.repeat(40)).ok, true);
});

test('take clock formats minutes and seconds', () => {
  assert.equal(formatTakeClock(0), '00:00');
  assert.equal(formatTakeClock(61_900), '01:01');
  assert.equal(formatTakeClock(30 * 60 * 1000), '30:00');
  assert.equal(formatTakeClock(-5), '00:00');
});
