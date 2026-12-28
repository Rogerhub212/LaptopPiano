import type { RecordedTake, TakeNote, TakePedal } from '../types/freestyle.ts';
import { MAX_TAKE_MS } from '../types/freestyle.ts';

/** Minimum note length kept in a take, in ms. */
const MIN_NOTE_MS = 30;
/** Leading silence kept before the first note after trimming, in ms. */
const LEAD_IN_MS = 200;
/** Tail added after the last note or pedal event, in ms. */
const TAIL_MS = 500;
/** Takes with fewer notes than this are treated as accidental and dropped. */
const MIN_TAKE_NOTES = 3;

type OpenNote = {
  pitch: number;
  velocity: number;
  channel: number;
  program: number;
  start_ms: number;
};

export class TakeRecorder {
  private readonly startPerfMs: number;
  private readonly openNotes = new Map<string, OpenNote>();
  private readonly lastClosedNotes = new Map<string, TakeNote>();
  private readonly notes: TakeNote[] = [];
  private readonly pedals: TakePedal[] = [];
  private full = false;

  constructor(startPerfMs: number) {
    this.startPerfMs = startPerfMs;
  }

  private time(perfMs: number): number {
    return Math.max(0, Math.round(perfMs - this.startPerfMs));
  }

  private key(pitch: number, channel: number): string {
    return `${pitch}:${channel}`;
  }

  noteOn(pitch: number, velocity: number, channel: number, program: number, perfMs: number): void {
    const start_ms = this.time(perfMs);
    if (start_ms > MAX_TAKE_MS) {
      this.full = true;
      return;
    }
    const key = this.key(pitch, channel);
    const open = this.openNotes.get(key);
    if (open) {
      if (start_ms > open.start_ms) {
        const closed: TakeNote = { ...open, end_ms: start_ms };
        this.notes.push(closed);
        this.lastClosedNotes.set(key, closed);
      }
      this.openNotes.delete(key);
    } else {
      const previous = this.lastClosedNotes.get(key);
      if (previous && previous.end_ms > start_ms) {
        if (start_ms > previous.start_ms) {
          previous.end_ms = start_ms;
        } else {
          const idx = this.notes.lastIndexOf(previous);
          if (idx >= 0) this.notes.splice(idx, 1);
          this.lastClosedNotes.delete(key);
        }
      }
    }
    this.openNotes.set(key, { pitch, velocity, channel, program, start_ms });
  }

  noteOff(pitch: number, channel: number, perfMs: number): void {
    const key = this.key(pitch, channel);
    const open = this.openNotes.get(key);
    if (!open) {
      return;
    }
    // A note released after the 30-minute cap still ends at the cap, so no
    // note tail runs past duration_ms.
    const released = Math.min(MAX_TAKE_MS, this.time(perfMs));
    const end_ms = Math.min(MAX_TAKE_MS, Math.max(open.start_ms + MIN_NOTE_MS, released));
    const closed: TakeNote = { ...open, end_ms };
    this.notes.push(closed);
    this.lastClosedNotes.set(key, closed);
    this.openNotes.delete(key);
  }

  pedal(down: boolean, perfMs: number): void {
    const time_ms = this.time(perfMs);
    if (time_ms <= MAX_TAKE_MS) {
      this.pedals.push({ time_ms, down });
    }
  }

  finish(perfMs: number, bpm: number, beats_per_bar: number): RecordedTake | null {
    const finishMs = Math.min(MAX_TAKE_MS, this.time(perfMs));
    for (const open of this.openNotes.values()) {
      this.notes.push({ ...open, end_ms: Math.min(MAX_TAKE_MS, Math.max(open.start_ms + MIN_NOTE_MS, finishMs)) });
    }
    this.openNotes.clear();
    if (this.pedals.length > 0 && this.pedals[this.pedals.length - 1].down) {
      this.pedals.push({ time_ms: finishMs, down: false });
    }
    if (this.notes.length < MIN_TAKE_NOTES) {
      return null;
    }

    // Trim the silence before the first NOTE (pedals do not count: pressing
    // the pedal and then starting to play is common). Loops instead of
    // Math.min(...arr) so a long, dense take cannot overflow the argument limit.
    let firstNoteMs = Infinity;
    for (const note of this.notes) {
      if (note.start_ms < firstNoteMs) {
        firstNoteMs = note.start_ms;
      }
    }
    const shift = Math.max(0, firstNoteMs - LEAD_IN_MS);

    const notes = this.notes.map((note) => ({
      ...note,
      start_ms: note.start_ms - shift,
      end_ms: note.end_ms - shift,
    }));
    const pedals = this.pedals.map((pedal) => ({
      ...pedal,
      time_ms: Math.max(0, pedal.time_ms - shift),
    }));

    let lastMs = 0;
    for (const note of notes) {
      if (note.end_ms > lastMs) {
        lastMs = note.end_ms;
      }
    }
    for (const pedal of pedals) {
      if (pedal.time_ms > lastMs) {
        lastMs = pedal.time_ms;
      }
    }

    notes.sort((a, b) => a.start_ms - b.start_ms || a.pitch - b.pitch);
    return {
      notes,
      pedals,
      bpm: bpm || 120,
      beats_per_bar: beats_per_bar || 4,
      duration_ms: Math.min(MAX_TAKE_MS, lastMs + TAIL_MS),
    };
  }

  /**
   * True once a noteOn arrived after MAX_TAKE_MS. Per the contract this only
   * flips on a noteOn; the UI keeps its own timer to stop a silent take.
   */
  isFull(): boolean {
    return this.full;
  }
}

export function takeTitle(date: Date, locale: 'zh' | 'en'): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const hour = String(date.getHours()).padStart(2, '0');
  const minute = String(date.getMinutes()).padStart(2, '0');
  return `${locale === 'zh' ? '作品' : 'Take'} ${month}-${day} ${hour}:${minute}`;
}
