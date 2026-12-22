import assert from 'node:assert/strict';
import test from 'node:test';
import type { RecordedTake } from '../src/types/freestyle.ts';
import { encodeVlq, parseTakeMidiForTest, takeToMidi, takeToTimelineNotes } from '../src/utils/midiWrite.ts';

const take: RecordedTake = {
  notes: [
    { start_ms: 0, end_ms: 500, pitch: 60, velocity: 100, channel: 0, program: 0 },
    { start_ms: 500, end_ms: 1000, pitch: 64, velocity: 90, channel: 1, program: 33 },
  ],
  pedals: [
    { time_ms: 0, down: true },
    { time_ms: 750, down: false },
  ],
  bpm: 120,
  beats_per_bar: 4,
  duration_ms: 1500,
};

test('writes the exact SMF bytes for a one-note take', () => {
  const bytes = takeToMidi({
    notes: [{ start_ms: 0, end_ms: 500, pitch: 60, velocity: 100, channel: 0, program: 0 }],
    pedals: [],
    bpm: 120,
    beats_per_bar: 4,
    duration_ms: 1000,
  });
  const track = [
    0x00, 0xff, 0x51, 0x03, 0x07, 0xa1, 0x20, // tempo 500000 us = 120 bpm
    0x00, 0xff, 0x58, 0x04, 0x04, 0x02, 0x18, 0x08, // 4/4
    0x00, 0xc0, 0x00, // program 0
    0x00, 0xb0, 0x40, 0x00, // CC64 reset
    0x00, 0x90, 0x3c, 0x64, // note on C4 vel 100
    0x83, 0x60, 0x80, 0x3c, 0x00, // +480 ticks, note off
    0x00, 0xff, 0x2f, 0x00, // End of Track
  ];
  const header = [
    0x4d, 0x54, 0x68, 0x64, 0x00, 0x00, 0x00, 0x06, // MThd, length 6
    0x00, 0x00, 0x00, 0x01, 0x01, 0xe0, // format 0, 1 track, 480 tpq
    0x4d, 0x54, 0x72, 0x6b, 0x00, 0x00, 0x00, track.length, // MTrk + length
  ];
  assert.equal(track.length, 35);
  assert.deepEqual([...bytes.slice(0, 22)], header);
  assert.deepEqual([...bytes.slice(-4)], [0x00, 0xff, 0x2f, 0x00]);
  assert.equal(bytes.length, 22 + track.length);
  assert.deepEqual([...bytes], [...header, ...track]);
});

test('writes tempo, programs, pedal and correctly ordered notes', () => {
  const parsed = parseTakeMidiForTest(takeToMidi(take));
  assert.equal(parsed.ticks_per_quarter, 480);
  assert.equal(parsed.bpm, 120);
  assert.deepEqual(parsed.programs, { 0: 0, 1: 33 });
  assert.deepEqual(
    parsed.notes.map((note) => [note.pitch, note.channel, note.start_tick, note.end_tick]),
    [[60, 0, 0, 480], [64, 1, 480, 960]],
  );
  assert.deepEqual(
    parsed.pedals.filter((pedal) => pedal.channel === 0).map((pedal) => [pedal.tick, pedal.down]),
    [[0, false], [0, true], [720, false]],
  );
  assert.deepEqual(
    parsed.pedals.filter((pedal) => pedal.channel === 1).map((pedal) => [pedal.tick, pedal.down]),
    [[0, false], [0, true], [720, false]],
  );
});

test('round trips pitch, bpm and timing within one tick at 90 / 120 / 200 bpm', () => {
  const expectedTempo: Record<number, number> = { 90: 666667, 120: 500000, 200: 300000 };
  for (const bpm of [90, 120, 200]) {
    const source: RecordedTake = {
      ...take,
      bpm,
      notes: [{ ...take.notes[0], start_ms: 137, end_ms: 61313 }],
    };
    const parsed = parseTakeMidiForTest(takeToMidi(source));
    assert.equal(parsed.bpm, bpm);
    assert.equal(parsed.tempo_us, expectedTempo[bpm]);
    // Independent check: ticks = ms / (us per quarter / 1000) * tpq, using the tempo in the file.
    const msPerTick = expectedTempo[bpm] / 1000 / 480;
    const expectedStart = 137 / msPerTick;
    const expectedEnd = 61313 / msPerTick;
    assert.equal(parsed.notes[0].pitch, 60);
    assert.ok(Math.abs(parsed.notes[0].start_tick - expectedStart) <= 1, `${bpm}: start ${parsed.notes[0].start_tick} vs ${expectedStart}`);
    assert.ok(Math.abs(parsed.notes[0].end_tick - expectedEnd) <= 1, `${bpm}: end ${parsed.notes[0].end_tick} vs ${expectedEnd}`);
  }
});

test('writes 120 bpm when the take bpm is 0', () => {
  const parsed = parseTakeMidiForTest(takeToMidi({ ...take, bpm: 0 }));
  assert.equal(parsed.tempo_us, 500000);
  assert.deepEqual(parsed.notes.map((note) => note.end_tick), [480, 960]);
});

test('orders note off before note on at the same tick', () => {
  const bytes = takeToMidi({
    ...take,
    pedals: [],
    notes: [
      { ...take.notes[0], start_ms: 0, end_ms: 500 },
      { ...take.notes[0], start_ms: 500, end_ms: 700 },
    ],
  });
  const parsed = parseTakeMidiForTest(bytes);
  assert.deepEqual(parsed.notes.map((note) => [note.start_tick, note.end_tick]), [[0, 480], [480, 672]]);
  const raw = [...bytes];
  const off = raw.findIndex((byte, i) => byte === 0x80 && raw[i + 1] === 60);
  const secondOn = raw.findIndex((byte, i) => i > off && byte === 0x90 && raw[i + 1] === 60);
  assert.ok(off > 0 && secondOn > off);
  assert.equal(raw[secondOn - 1], 0x00); // delta 0 between the off and the next on
});

test('encodes VLQ boundaries', () => {
  assert.deepEqual(encodeVlq(0), [0x00]);
  assert.deepEqual(encodeVlq(127), [0x7f]);
  assert.deepEqual(encodeVlq(128), [0x81, 0x00]);
  assert.deepEqual(encodeVlq(16383), [0xff, 0x7f]);
  assert.deepEqual(encodeVlq(16384), [0x81, 0x80, 0x00]);
});

test('clamps velocity, pitch and channel to valid MIDI values', () => {
  const bytes = takeToMidi({
    ...take,
    pedals: [],
    notes: [
      { start_ms: 0, end_ms: 100, pitch: 60, velocity: 0.85, channel: 0, program: 0 },
      { start_ms: 200, end_ms: 300, pitch: 62, velocity: 128, channel: 0, program: 0 },
      { start_ms: 400, end_ms: 500, pitch: 200, velocity: 90, channel: 20, program: 300 },
    ],
  });
  const parsed = parseTakeMidiForTest(bytes);
  assert.deepEqual(
    parsed.notes.map((note) => [note.pitch, note.velocity, note.channel]),
    [[60, 1, 0], [62, 127, 0], [127, 90, 15]],
  );
  assert.deepEqual(parsed.programs, { 0: 0, 15: 127 });
  for (const byte of bytes.slice(22)) {
    assert.ok(byte >= 0 && byte <= 255);
  }
});

test('converts takes to timeline notes with millisecond timing', () => {
  const preview = takeToTimelineNotes(take);
  assert.equal(preview.notes[0].beat, 0);
  assert.equal(preview.notes[1].beat, 1);
  assert.equal(preview.notes[1].role, 'accompaniment');
  assert.equal(preview.notes[1].program, 33);
  assert.equal(preview.total_ms, 1500);
  assert.equal(preview.pedal_events.length, 2);
  assert.equal(takeToTimelineNotes({ ...take, bpm: 0 }).notes[1].beat, 1);
});

test('spreads flow lanes by distinct pitch rank within one octave', () => {
  const scale = [60, 62, 64, 65, 67, 69, 71];
  const preview = takeToTimelineNotes({
    ...take,
    notes: scale.map((pitch, i) => ({ start_ms: i * 100, end_ms: i * 100 + 90, pitch, velocity: 90, channel: 0, program: 0 })),
  });
  assert.deepEqual(preview.notes.map((note) => note.flow_lane), [0, 1, 2, 3, 3, 4, 5]);

  const repeated = takeToTimelineNotes({
    ...take,
    notes: [72, 48, 72, 60].map((pitch, i) => ({ start_ms: i * 100, end_ms: i * 100 + 90, pitch, velocity: 90, channel: 0, program: 0 })),
  });
  assert.deepEqual(repeated.notes.map((note) => note.flow_lane), [5, 0, 5, 3]);

  const single = takeToTimelineNotes({
    ...take,
    notes: [0, 1, 2].map((i) => ({ start_ms: i * 100, end_ms: i * 100 + 90, pitch: 60, velocity: 90, channel: 0, program: 0 })),
  });
  assert.deepEqual(single.notes.map((note) => note.flow_lane), [2, 2, 2]);
});
