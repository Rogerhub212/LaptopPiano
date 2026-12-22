import assert from 'node:assert/strict';
import test from 'node:test';
import { MAX_TAKE_MS } from '../src/types/freestyle.ts';
import { TakeRecorder, takeTitle } from '../src/utils/recording.ts';

test('records, closes repeated notes, clamps short notes and trims leading silence', () => {
  const recorder = new TakeRecorder(1000);
  recorder.noteOn(60, 90, 0, 0, 1200);
  recorder.noteOn(60, 80, 0, 0, 1250);
  recorder.noteOff(60, 0, 1255);
  recorder.noteOn(64, 90, 0, 0, 1400);
  recorder.noteOff(64, 0, 1500);
  recorder.noteOn(67, 90, 1, 33, 1600);
  recorder.noteOff(67, 1, 1700);
  const take = recorder.finish(1800, 90, 4);
  assert.ok(take);
  assert.deepEqual(take.notes.map((note) => note.start_ms), [200, 250, 400, 600]);
  assert.equal(take.notes[0].end_ms, 250);
  assert.equal(take.notes[1].end_ms, 280);
  assert.equal(take.duration_ms, 1200);
  const leftHand = take.notes.find((note) => note.pitch === 67);
  assert.equal(leftHand?.channel, 1);
  assert.equal(leftHand?.program, 33);
});

test('trims silence only when it exceeds 200ms and finishes open notes and pedals', () => {
  const recorder = new TakeRecorder(0);
  recorder.noteOn(60, 90, 0, 0, 500);
  recorder.noteOff(60, 0, 530);
  recorder.noteOn(62, 90, 0, 0, 600);
  recorder.noteOn(64, 90, 0, 0, 700);
  recorder.pedal(true, 650);
  const take = recorder.finish(800, 0, 0);
  assert.ok(take);
  assert.equal(take.notes[0].start_ms, 200);
  assert.equal(take.notes[1].end_ms, 500);
  assert.equal(take.pedals.at(-1)?.down, false);
  assert.equal(take.duration_ms, 1000);
  assert.equal(take.bpm, 120);
  assert.equal(take.beats_per_bar, 4);

  const short = new TakeRecorder(0);
  short.noteOn(60, 90, 0, 0, 100);
  short.noteOff(60, 0, 150);
  short.noteOn(62, 90, 0, 0, 200);
  short.noteOff(62, 0, 250);
  short.noteOn(64, 90, 0, 0, 300);
  short.noteOff(64, 0, 350);
  assert.equal(short.finish(400, 120, 4)?.notes[0].start_ms, 100);
});

test('trims from the first note even when the pedal was pressed earlier', () => {
  const recorder = new TakeRecorder(0);
  recorder.pedal(true, 60);
  recorder.noteOn(60, 90, 0, 0, 5060);
  recorder.noteOff(60, 0, 5200);
  recorder.noteOn(62, 90, 0, 0, 5300);
  recorder.noteOff(62, 0, 5400);
  recorder.noteOn(64, 90, 0, 0, 5500);
  recorder.noteOff(64, 0, 5600);
  recorder.pedal(false, 5700);
  const take = recorder.finish(6000, 120, 4);
  assert.ok(take);
  assert.equal(take.notes[0].start_ms, 200);
  assert.deepEqual(take.pedals, [
    { time_ms: 0, down: true },
    { time_ms: 840, down: false },
  ]);
  assert.equal(take.duration_ms, 840 + 500);
});

test('returns null for an empty take and for exactly two notes', () => {
  assert.equal(new TakeRecorder(0).finish(1000, 120, 4), null);

  const two = new TakeRecorder(0);
  two.noteOn(60, 90, 0, 0, 100);
  two.noteOff(60, 0, 200);
  two.noteOn(62, 90, 0, 0, 300);
  two.noteOff(62, 0, 400);
  assert.equal(two.finish(500, 120, 4), null);
});

test('returns a take for exactly three notes, counting notes still held at finish', () => {
  const recorder = new TakeRecorder(0);
  recorder.noteOn(60, 90, 0, 0, 100);
  recorder.noteOff(60, 0, 200);
  recorder.noteOn(62, 90, 0, 0, 300);
  recorder.noteOn(64, 90, 0, 0, 300);
  const take = recorder.finish(500, 120, 4);
  assert.ok(take);
  assert.equal(take.notes.length, 3);
  assert.deepEqual(take.notes.map((note) => note.pitch), [60, 62, 64]);
  assert.deepEqual(take.notes.map((note) => note.end_ms), [200, 500, 500]);
});

test('returns null for one note and tracks full takes', () => {
  const recorder = new TakeRecorder(0);
  recorder.noteOn(60, 90, 0, 0, 30);
  recorder.noteOff(60, 0, 40);
  assert.equal(recorder.finish(100, 120, 4), null);
  assert.equal(recorder.isFull(), false);
  recorder.noteOn(62, 90, 0, 0, MAX_TAKE_MS + 1);
  assert.equal(recorder.isFull(), true);
});

test('notes released after the 30 minute cap end at the cap', () => {
  const recorder = new TakeRecorder(0);
  recorder.noteOn(60, 90, 0, 0, 0);
  recorder.noteOff(60, 0, 100);
  recorder.noteOn(62, 90, 0, 0, 200);
  recorder.noteOff(62, 0, 300);
  recorder.noteOn(64, 90, 0, 0, MAX_TAKE_MS - 1000);
  recorder.noteOff(64, 0, MAX_TAKE_MS + 60000);
  const take = recorder.finish(MAX_TAKE_MS + 70000, 120, 4);
  assert.ok(take);
  for (const note of take.notes) {
    assert.ok(note.end_ms <= take.duration_ms, `end ${note.end_ms} > duration ${take.duration_ms}`);
  }
  assert.equal(take.notes[2].end_ms, MAX_TAKE_MS);
  assert.equal(take.duration_ms, MAX_TAKE_MS);
});

test('finishes a very dense take without spreading arrays into arguments', () => {
  const recorder = new TakeRecorder(0);
  const count = 300000;
  for (let i = 0; i < count; i += 1) {
    const at = 1000 + i * 5;
    recorder.noteOn(60 + (i % 12), 90, 0, 0, at);
    recorder.noteOff(60 + (i % 12), 0, at + 40);
  }
  const take = recorder.finish(1000 + count * 5 + 100, 120, 4);
  assert.ok(take);
  assert.equal(take.notes.length, count);
  assert.equal(take.notes[0].start_ms, 200);
});

test('formats localized take titles', () => {
  const date = new Date(2026, 11, 21, 14, 30);
  assert.equal(takeTitle(date, 'zh'), '作品 12-21 14:30');
  assert.equal(takeTitle(date, 'en'), 'Take 12-21 14:30');
});

test('notes pressed just before the 30-minute cap never end past it', () => {
  const recorder = new TakeRecorder(0);
  recorder.noteOn(60, 90, 0, 0, 1000);
  recorder.noteOn(62, 90, 0, 0, 2000);
  recorder.noteOn(64, 90, 0, 0, MAX_TAKE_MS - 10);
  recorder.noteOff(64, 0, MAX_TAKE_MS - 5);
  recorder.noteOn(65, 90, 0, 0, MAX_TAKE_MS - 10);
  const take = recorder.finish(MAX_TAKE_MS + 5000, 120, 4);
  assert.ok(take);
  for (const note of take.notes) assert.ok(note.end_ms <= take.duration_ms, `${note.pitch} ends past duration`);
});
