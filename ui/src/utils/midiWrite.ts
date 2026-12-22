import type { RecordedTake } from '../types/freestyle.ts';
import type { TimelineNote } from '../types/music.ts';

const TPQ = 480;
const MAX_FLOW_LANE = 5;

function text(value: string): number[] {
  return [...value].map((char) => char.charCodeAt(0));
}

function u16(value: number): number[] {
  return [(value >> 8) & 255, value & 255];
}

function u32(value: number): number[] {
  return [(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255];
}

function clampInt(value: number, min: number, max: number): number {
  const rounded = Math.round(Number.isFinite(value) ? value : min);
  return Math.min(max, Math.max(min, rounded));
}

/** MIDI channel 0..15. */
function midiChannel(channel: number): number {
  return clampInt(channel, 0, 15);
}

/** Data byte 0..127 (pitch, program). */
function dataByte(value: number): number {
  return clampInt(value, 0, 127);
}

/** Note-on velocity 1..127; 0 would turn the note-on into a note-off. */
function noteVelocity(velocity: number): number {
  return clampInt(velocity, 1, 127);
}

/** Standard MIDI variable-length quantity. */
export function encodeVlq(value: number): number[] {
  const out = [value & 127];
  for (let rest = value >>> 7; rest > 0; rest >>>= 7) {
    out.unshift((rest & 127) | 128);
  }
  return out;
}

function effectiveBpm(bpm: number): number {
  return bpm > 0 ? bpm : 120;
}

function tick(ms: number, bpm: number): number {
  return Math.max(0, Math.round(ms * effectiveBpm(bpm) * TPQ / 60000));
}

type TrackEvent = {
  tick: number;
  /** Lower sorts first at the same tick: setup, pedal, note off, note on. */
  order: number;
  bytes: number[];
};

/**
 * Known limitation: each channel gets one program change at t=0, taken from
 * the first note on that channel. A voice change in the middle of a take is
 * exported with the first voice.
 */
export function takeToMidi(take: RecordedTake): Uint8Array {
  const bpm = effectiveBpm(take.bpm);
  const events: TrackEvent[] = [];

  const programs = new Map<number, number>();
  for (const note of take.notes) {
    const channel = midiChannel(note.channel);
    if (!programs.has(channel)) {
      programs.set(channel, dataByte(note.program));
    }
  }
  for (const [channel, program] of programs) {
    events.push({ tick: 0, order: 0, bytes: [0xc0 | channel, program] });
    events.push({ tick: 0, order: 0, bytes: [0xb0 | channel, 64, 0] });
  }

  for (const pedal of take.pedals) {
    for (const channel of [0, 1]) {
      if (!programs.has(channel)) {
        continue;
      }
      events.push({
        tick: tick(pedal.time_ms, bpm),
        order: 1,
        bytes: [0xb0 | channel, 64, pedal.down ? 127 : 0],
      });
    }
  }

  for (const note of take.notes) {
    const channel = midiChannel(note.channel);
    const pitch = dataByte(note.pitch);
    events.push({
      tick: tick(note.start_ms, bpm),
      order: 3,
      bytes: [0x90 | channel, pitch, noteVelocity(note.velocity)],
    });
    events.push({
      tick: tick(note.end_ms, bpm),
      order: 2,
      bytes: [0x80 | channel, pitch, 0],
    });
  }

  events.sort((a, b) => a.tick - b.tick || a.order - b.order);

  const tempo = Math.round(60000000 / bpm);
  const track: number[] = [
    0, 0xff, 0x51, 3,
    (tempo >>> 16) & 255, (tempo >>> 8) & 255, tempo & 255,
    0, 0xff, 0x58, 4, 4, 2, 24, 8,
  ];
  let previous = 0;
  for (const event of events) {
    track.push(...encodeVlq(event.tick - previous), ...event.bytes);
    previous = event.tick;
  }
  track.push(0, 0xff, 0x2f, 0);

  return new Uint8Array([
    ...text('MThd'), ...u32(6), ...u16(0), ...u16(1), ...u16(TPQ),
    ...text('MTrk'), ...u32(track.length), ...track,
  ]);
}

export interface ParsedMidiNote {
  pitch: number;
  channel: number;
  start_tick: number;
  end_tick: number;
  velocity: number;
}

export interface ParsedTakeMidi {
  notes: ParsedMidiNote[];
  programs: Record<number, number>;
  pedals: { channel: number; tick: number; down: boolean }[];
  bpm: number;
  /** Raw tempo meta value, microseconds per quarter note. */
  tempo_us: number;
  ticks_per_quarter: number;
}

function readVlq(bytes: Uint8Array, index: number): [number, number] {
  let value = 0;
  while (true) {
    const byte = bytes[index++];
    value = (value << 7) | (byte & 127);
    if (!(byte & 128)) {
      return [value, index];
    }
  }
}

/** Minimal single-track parser, only for round-trip tests. */
export function parseTakeMidiForTest(bytes: Uint8Array): ParsedTakeMidi {
  const division = (bytes[12] << 8) | bytes[13];
  const trackLength = ((bytes[18] << 24) >>> 0) | (bytes[19] << 16) | (bytes[20] << 8) | bytes[21];
  const end = 22 + trackLength;
  let index = 22;
  let absolute = 0;
  const programs: Record<number, number> = {};
  const pedals: ParsedTakeMidi['pedals'] = [];
  const open = new Map<string, ParsedMidiNote>();
  const notes: ParsedMidiNote[] = [];
  let tempo_us = 500000;

  while (index < end) {
    const [delta, next] = readVlq(bytes, index);
    index = next;
    absolute += delta;
    const status = bytes[index++];

    if (status === 0xff) {
      const meta = bytes[index++];
      const [length, after] = readVlq(bytes, index);
      index = after;
      if (meta === 0x51 && length === 3) {
        tempo_us = (bytes[index] << 16) | (bytes[index + 1] << 8) | bytes[index + 2];
      }
      index += length;
      continue;
    }

    const channel = status & 15;
    const kind = status & 0xf0;
    const data1 = bytes[index++];
    const data2 = kind === 0xc0 ? 0 : bytes[index++];
    const key = `${channel}:${data1}`;

    if (kind === 0xc0) {
      programs[channel] = data1;
    } else if (kind === 0xb0 && data1 === 64) {
      pedals.push({ channel, tick: absolute, down: data2 >= 64 });
    } else if (kind === 0x90 && data2 > 0) {
      open.set(key, { pitch: data1, channel, start_tick: absolute, end_tick: absolute, velocity: data2 });
    } else if (kind === 0x80 || (kind === 0x90 && data2 === 0)) {
      const note = open.get(key);
      if (note) {
        note.end_tick = absolute;
        notes.push(note);
        open.delete(key);
      }
    }
  }

  return {
    notes,
    programs,
    pedals,
    bpm: Math.round(60000000 / tempo_us),
    tempo_us,
    ticks_per_quarter: division,
  };
}

/**
 * Flow lane by pitch rank: distinct pitches sorted low to high are spread
 * evenly over lanes 0..5 (round(rank / (n - 1) * 5)). A single pitch gets lane 2.
 */
function flowLanesByPitch(pitches: number[]): Map<number, number> {
  const distinct = [...new Set(pitches)].sort((a, b) => a - b);
  const lanes = new Map<number, number>();
  if (distinct.length === 1) {
    lanes.set(distinct[0], 2);
    return lanes;
  }
  distinct.forEach((pitch, rank) => {
    lanes.set(pitch, Math.round(rank / (distinct.length - 1) * MAX_FLOW_LANE));
  });
  return lanes;
}

export function takeToTimelineNotes(take: RecordedTake): {
  notes: TimelineNote[];
  total_ms: number;
  bpm: number;
  pedal_events: RecordedTake['pedals'];
} {
  const bpm = effectiveBpm(take.bpm);
  const lanes = flowLanesByPitch(take.notes.map((note) => note.pitch));
  const notes = take.notes.map((note, id) => ({
    id,
    time_ms: note.start_ms,
    duration_ms: Math.max(30, note.end_ms - note.start_ms),
    beat: note.start_ms * bpm / 60000,
    pitch: note.pitch,
    original_pitch: note.pitch,
    velocity: note.velocity,
    role: note.channel === 1 ? 'accompaniment' as const : 'melody' as const,
    is_black: [1, 3, 6, 8, 10].includes(note.pitch % 12),
    channel: note.channel,
    program: note.program,
    flow_lane: lanes.get(note.pitch) ?? 2,
  }));
  return { notes, total_ms: take.duration_ms, bpm, pedal_events: take.pedals };
}
