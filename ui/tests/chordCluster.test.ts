import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ALL_KEYS_BY_PITCH,
  CLUSTER_KEYS,
  backendLayoutMode,
  clusterPitchForKey,
  effectivePitch,
  keyLabelForPitch,
  pitchToName,
} from '../src/constants/keyboard.ts';
import { activeCaptureLane, judgeableNotes, nextChordPitches } from '../src/utils/nextKeys.ts';

// Written out from the agreed key table, not derived from the source.
const EXPECTED: [code: string, label: string, note: string][] = [
  ['KeyA', 'A', 'C3'], ['KeyZ', 'Z', 'C#3'], ['KeyQ', 'Q', 'D3'], ['KeyX', 'X', 'Eb3'],
  ['KeyS', 'S', 'E3'], ['KeyW', 'W', 'F3'], ['KeyC', 'C', 'F#3'], ['KeyD', 'D', 'G3'],
  ['KeyE', 'E', 'Ab3'], ['KeyF', 'F', 'A3'], ['KeyV', 'V', 'Bb3'], ['KeyR', 'R', 'B3'],
  ['KeyG', 'G', 'C4'], ['KeyB', 'B', 'C#4'], ['KeyT', 'T', 'D4'], ['KeyN', 'N', 'Eb4'],
  ['KeyH', 'H', 'E4'], ['KeyY', 'Y', 'F4'], ['KeyM', 'M', 'F#4'], ['KeyJ', 'J', 'G4'],
  ['KeyU', 'U', 'Ab4'], ['KeyK', 'K', 'A4'], ['Comma', ',', 'Bb4'], ['KeyI', 'I', 'B4'],
  ['KeyL', 'L', 'C5'], ['Period', '.', 'C#5'], ['KeyO', 'O', 'D5'], ['Slash', '/', 'Eb5'],
  ['Semicolon', ';', 'E5'], ['KeyP', 'P', 'F5'], ['Minus', '-', 'F#5'], ['Quote', "'", 'G5'],
  ['BracketLeft', '[', 'Ab5'], ['BracketRight', ']', 'A5'], ['Equal', '=', 'Bb5'],
  ['Backslash', '\\', 'B5'],
];

const press = (code: string, mods: Partial<KeyboardEvent> = {}) =>
  clusterPitchForKey({ code, ctrlKey: false, altKey: false, metaKey: false, ...mods });

describe('chord cluster keys', () => {
  it('maps 36 keys to C3–B5 exactly as agreed', () => {
    assert.equal(CLUSTER_KEYS.length, 36);
    EXPECTED.forEach(([code, label, note], i) => {
      const pitch = 48 + i;
      assert.equal(press(code), pitch, code);
      assert.equal(keyLabelForPitch(pitch, 'cluster'), label);
      assert.equal(pitchToName(pitch), note);
    });
    assert.equal(new Set(EXPECTED.map(([code]) => press(code))).size, 36);
  });

  it('agrees with the piano on zones and black keys', () => {
    for (const k of CLUSTER_KEYS) {
      const piano = ALL_KEYS_BY_PITCH.get(k.pitch);
      assert.equal(k.zone, piano?.zone);
      assert.equal(k.isBlack, piano?.isBlack);
    }
  });

  it('gives every key its own spot on the keyboard map', () => {
    assert.equal(new Set(CLUSTER_KEYS.map((k) => `${k.row}:${k.x}`)).size, 36);
  });

  it('plays major triads from one cluster', () => {
    assert.deepEqual(['KeyG', 'KeyH', 'KeyJ'].map((c) => press(c)), [60, 64, 67]);
    assert.deepEqual(['KeyA', 'KeyW', 'KeyF'].map((c) => press(c)), [48, 53, 57]);
    assert.deepEqual(['KeyQ', 'KeyD', 'KeyR'].map((c) => press(c)), [50, 55, 59]);
  });

  it('ignores Shift, shortcuts and unmapped keys', () => {
    assert.equal(press('KeyB', { shiftKey: true, key: 'B' }), 61);
    assert.equal(press('KeyB', { key: 'Process' }), 61);
    for (const mod of ['ctrlKey', 'altKey', 'metaKey']) assert.equal(press('KeyB', { [mod]: true }), null);
    for (const code of ['Digit1', 'Enter', 'Tab', 'ShiftLeft']) assert.equal(press(code), null);
  });

  it('keeps original pitches and reuses the chromatic backend mapping', () => {
    assert.equal(effectivePitch(61, 'cluster'), 61);
    assert.equal(backendLayoutMode('cluster'), 'chromatic36');
    assert.equal(backendLayoutMode('36'), 'chromatic36');
    assert.equal(backendLayoutMode('21'), 'white21');
    assert.equal(backendLayoutMode('flow'), 'flow8');
  });

  it('leaves the labels of the older layouts alone', () => {
    assert.equal(keyLabelForPitch(72, '36'), 'Q');
    assert.equal(keyLabelForPitch(60, '21'), 'A');
  });
});

it('captures a new 8-key binding only while the 8-key layout is active', () => {
  assert.equal(activeCaptureLane(0, 'flow'), 0);
  for (const layout of ['21', '36', 'cluster'] as const) assert.equal(activeCaptureLane(0, layout), null);
});

describe('next chord', () => {
  const note = (time: number, pitch: number, extra = {}) =>
    ({ time, pitch, hit: false, role: 'melody' as const, ...extra });
  const state = { time: 0, playing: false, mode: 'follow' as const, autoAccomp: true };
  const next = (notes: ReturnType<typeof note>[], over = {}) =>
    [...nextChordPitches(notes, { ...state, ...over })];

  it('shows the whole next chord while paused, however far away', () => {
    assert.deepEqual(next([note(9, 60), note(9.04, 64), note(9.5, 67)]), [60, 64]);
  });

  it('waits until a chord is about to be due while playing', () => {
    const notes = [note(2, 60), note(2, 64)];
    assert.deepEqual(next(notes, { playing: true, time: 1 }), []);
    assert.deepEqual(next(notes, { playing: true, time: 1.6 }), [60, 64]);
  });

  it('keeps unplayed notes of an overdue chord in wait mode only', () => {
    const notes = [note(1, 60, { hit: true }), note(1, 64), note(3, 67)];
    assert.deepEqual(next(notes, { mode: 'wait', time: 1.5 }), [64]);
    assert.deepEqual(next(notes, { time: 1.5 }), [67]);
  });

  it('lights only what wait mode will accept when notes are 40ms apart', () => {
    const notes = [note(1, 60), note(1.04, 64)];
    // Ahead of the stop, stopped on the first note, then stopped on the second.
    assert.deepEqual(next(notes, { mode: 'wait', time: 0 }), [60]);
    assert.deepEqual(next(notes, { mode: 'wait', time: 0.95, playing: true }), [60]);
    notes[0].hit = true;
    assert.deepEqual(next(notes, { mode: 'wait', time: 0.95, playing: true }), [64]);
  });

  const judged = (notes: ReturnType<typeof note>[], over = {}) =>
    judgeableNotes(notes, { ...state, ...over }).map((n) => n.pitch);

  it('judges the same notes it lights while wait mode is stopped', () => {
    const drum = note(0.9, 48, { role: 'accompaniment', is_drum: true });
    const notes = [drum, note(1, 60), note(1, 64), note(1.04, 67), note(3, 72)];
    const stopped = { mode: 'wait', time: 0.95, playing: true, autoAccomp: false };
    assert.deepEqual(judged(notes, stopped), [60, 64]);
    assert.deepEqual(next(notes, stopped), [60, 64]);
  });

  it('never asks for a drum, in any judged mode', () => {
    const drum = [note(1, 48, { role: 'accompaniment', is_drum: true })];
    for (const mode of ['wait', 'follow']) {
      assert.deepEqual(judged(drum, { mode, time: 1, playing: true, autoAccomp: false }), []);
    }
  });

  it('previews a follow note before it counts', () => {
    const notes = [note(2, 60)];
    const at = (time: number, playing = true) => [next(notes, { time, playing }), judged(notes, { time, playing })];
    assert.deepEqual(at(1.6), [[60], []]);
    assert.deepEqual(at(1.75), [[60], [60]]);
    assert.deepEqual(at(1.75, false), [[60], []]);
  });

  it('keeps the follow scoring edge strictly inside 0.3s, early and late', () => {
    // [note time, press time, counts]
    const presses: [number, number, boolean][] = [
      [2, 1.7, false], // 2 - 1.7 is just over 0.3 in floating point
      [2, 1.701, true],
      [0.3, 0, false],
      [0.299, 0, true],
      [0, 0.3, false],
      [0, 0.299, true],
      [2, 2.3, true], // 2 - 2.3 is just under 0.3 in floating point
      [2, 2.301, false],
    ];
    for (const [at, time, counts] of presses) {
      assert.equal(Math.abs(at - time) < 0.3, counts, `original rule: note ${at}, press ${time}`);
      assert.equal(judged([note(at, 60)], { time, playing: true }).length === 1, counts, `note ${at}, press ${time}`);
    }
  });

  it('skips drums and automatic accompaniment', () => {
    const notes = [note(1, 48, { role: 'accompaniment' }), note(1, 36, { is_drum: true }), note(1, 60)];
    assert.deepEqual(next(notes), [60]);
    assert.deepEqual(next(notes, { autoAccomp: false }), [48, 60]);
  });
});
