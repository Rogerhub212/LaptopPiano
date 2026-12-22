import type { NoteResult, RunReport, RunScope } from '../types/records';

/**
 * Collects one run (PLAN.md §2.1–2.3, E2) for the result page. Pure: App.tsx feeds it events,
 * it never reads the engine. All times are score time in ms (timeline `time_ms`, no preroll).
 */

/** A note sitting right on the start point still belongs to the run. */
const ON_START_EPS_MS = 1;

export interface CollectorNote {
  /** RuntimeNote id. */
  id: number;
  time_ms: number;
}

export interface RunMeta {
  song_id: string;
  title: string;
  source_type: RunReport['source_type'];
  bpm: number;
}

export interface RunStart {
  meta: RunMeta;
  mode: 'wait' | 'follow';
  scope: RunScope;
  /** Score time the run starts from. Notes before it are not part of the run. */
  start_ms: number;
  /** Exclusive end for a segment run; song end (`total_ms`) otherwise. */
  end_ms: number;
  /** Every note the player has to play in the song (see `isPlayerNote`). */
  notes: readonly CollectorNote[];
}

interface NoteState {
  time_ms: number;
  hit: boolean;
  offset_ms?: number;
  wait_ms?: number;
  hold_short?: boolean;
  assisted?: boolean;
  wrong_before?: boolean;
  /** Run clock (ms of running playback) when wait mode started waiting on this note. */
  waitingSince?: number;
}

interface PlayerNoteLike {
  role: 'melody' | 'accompaniment';
  is_drum?: boolean;
}

/**
 * Notes the player is asked to play (PLAN §2.1): never drums; with auto-accompaniment on only
 * melody. Flow keys can only play melody, so flow layout always counts melody only.
 */
export function isPlayerNote(n: PlayerNoteLike, layout: string, autoAccomp: boolean): boolean {
  if (n.is_drum) return false;
  if (layout === 'flow') return n.role === 'melody';
  return !(autoAccomp && n.role === 'accompaniment');
}

/** Run scope for a run starting at `start_ms` (E2: anything but the very start is from_position). */
export function scopeForStart(start_ms: number): RunScope {
  return start_ms <= 0 ? 'full' : 'from_position';
}

export class RunCollector {
  readonly meta: RunMeta;
  readonly mode: 'wait' | 'follow';
  readonly scope: RunScope;
  readonly start_ms: number;
  readonly end_ms: number;
  private readonly notes = new Map<number, NoteState>();
  /** ms of playback that was actually running (pauses excluded). */
  private clock = 0;
  private minSpeed = Infinity;
  private maxCombo = 0;

  constructor(start: RunStart) {
    this.meta = start.meta;
    this.mode = start.mode;
    this.scope = start.scope;
    this.start_ms = Math.max(0, start.start_ms);
    this.end_ms = start.end_ms;
    for (const n of start.notes) {
      if (n.time_ms < this.start_ms - ON_START_EPS_MS) continue;
      if (start.scope === 'segment' ? n.time_ms >= this.end_ms : n.time_ms > this.end_ms) continue;
      this.notes.set(n.id, { time_ms: n.time_ms, hit: false });
    }
  }

  /** Number of notes this run judges. Zero → no result page, nothing saved (E3). */
  get noteCount(): number {
    return this.notes.size;
  }

  has(id: number): boolean {
    return this.notes.has(id);
  }

  /** Call every frame while playback is running (wait mode's blocked frames included). */
  advance(dtMs: number): void {
    if (dtMs > 0) this.clock += dtMs;
  }

  /** Wait mode: the notes it is waiting on right now. Starts their hesitation clock once. */
  markWaiting(ids: Iterable<number>): void {
    for (const id of ids) {
      const s = this.notes.get(id);
      if (s && !s.hit && !s.assisted && s.waitingSince === undefined) s.waitingSince = this.clock;
    }
  }

  /** A correct press by the player. `offsetMs` = |press − note| in follow mode. */
  hit(id: number, speed: number, offsetMs?: number): void {
    const s = this.notes.get(id);
    if (!s || s.hit || s.assisted) return;
    s.hit = true;
    this.sample(speed);
    if (this.mode === 'follow') {
      s.offset_ms = Math.round(Math.abs(offsetMs ?? 0));
    } else {
      s.wait_ms = Math.round(s.waitingSince === undefined ? 0 : this.clock - s.waitingSince);
    }
  }

  /** Forgiving wait filled the note in after a wrong key. */
  assist(id: number, speed: number): void {
    const s = this.notes.get(id);
    if (!s || s.hit || s.assisted) return;
    s.assisted = true;
    this.sample(speed);
  }

  /** A wrong key while these notes were due. Silent; stored only. */
  wrongKey(dueIds: Iterable<number>): void {
    for (const id of dueIds) {
      const s = this.notes.get(id);
      if (s && !s.hit && !s.assisted) s.wrong_before = true;
    }
  }

  /** A note slid past its follow window unplayed. Judged now, so it samples the speed. */
  missed(id: number, speed: number): void {
    const s = this.notes.get(id);
    if (!s || s.hit || s.assisted) return;
    this.sample(speed);
  }

  holdShort(id: number): void {
    const s = this.notes.get(id);
    if (s && s.hit) s.hold_short = true;
  }

  combo(value: number): void {
    if (value > this.maxCombo) this.maxCombo = value;
  }

  /** The run's report, or null when it judged no notes (nothing to show or save). */
  finish(): RunReport | null {
    if (this.notes.size === 0) return null;
    const notes: NoteResult[] = [...this.notes.values()]
      .sort((a, b) => a.time_ms - b.time_ms)
      .map((s) => {
        const r: NoteResult = { time_ms: s.time_ms, hit: s.hit };
        if (s.hit && s.offset_ms !== undefined) r.offset_ms = s.offset_ms;
        if (s.hit && s.wait_ms !== undefined) r.wait_ms = s.wait_ms;
        if (s.hold_short) r.hold_short = true;
        if (s.assisted) r.assisted = true;
        if (s.wrong_before) r.wrong_before = true;
        return r;
      });
    const bpm = this.meta.bpm > 0 ? this.meta.bpm : 90;
    return {
      song_id: this.meta.song_id,
      title: this.meta.title,
      source_type: this.meta.source_type,
      mode: this.mode,
      scope: this.scope,
      range_start_ms: this.start_ms,
      range_end_ms: this.end_ms,
      // Nothing was judged (every note missed silently before any sample): treat as full speed.
      min_speed: Number.isFinite(this.minSpeed) ? this.minSpeed : 1,
      max_combo: this.maxCombo,
      beat_ms: 60000 / bpm,
      notes,
    };
  }

  /** min_speed is sampled only when a note is judged (E2: speed changes before the first note do not count). */
  private sample(speed: number): void {
    if (speed > 0 && speed < this.minSpeed) this.minSpeed = speed;
  }
}
