import {
  ALL_KEYS_BY_PITCH,
  clampFlowLane,
  effectivePitch,
  getActiveFlowKeyCount,
  type FlowKeyCount,
} from '../constants/keyboard.ts';
import type {
  BeatAccent,
  LayoutMode,
  LoadedSong,
  NoteRole,
  SongSummary,
  TimelineBeatEvent,
  TimelineNote,
} from '../types/music';
import type { RecordedTake } from '../types/freestyle';
import { takeToMidi, takeToTimelineNotes } from '../utils/midiWrite.ts';
import { normalizeProgressPct } from '../utils/progressTracker.ts';

type RawEvent = [beat: number, durBeat: number, pitch: number, role: NoteRole];

interface MockSongSeed {
  id: string;
  title: string;
  subtitle: string;
  bpm: number;
  beats_per_bar: number;
  events: RawEvent[];
}

const MOCK_SEEDS: MockSongSeed[] = [
  {
    id: 'canon',
    title: '卡农 · Canon in C',
    subtitle: 'C Major · 72 BPM · 抒情慢板，适合体验延音踏板',
    bpm: 72,
    beats_per_bar: 4,
    events: [
      [0, 1.0, 76, 'melody'], [0, 2.0, 48, 'accompaniment'], [0.5, 1.5, 55, 'accompaniment'], [1, 1.0, 74, 'melody'], [1, 1.0, 60, 'accompaniment'],
      [2, 1.0, 72, 'melody'], [2, 2.0, 55, 'accompaniment'], [2.5, 1.5, 59, 'accompaniment'], [3, 1.0, 71, 'melody'], [3, 1.0, 62, 'accompaniment'],
      [4, 1.0, 69, 'melody'], [4, 2.0, 57, 'accompaniment'], [4.5, 1.5, 60, 'accompaniment'], [5, 1.0, 67, 'melody'], [5, 1.0, 64, 'accompaniment'],
      [6, 1.0, 69, 'melody'], [6, 2.0, 52, 'accompaniment'], [6.5, 1.5, 55, 'accompaniment'], [7, 1.0, 71, 'melody'], [7, 1.0, 59, 'accompaniment'],
      [8, 0.5, 72, 'melody'], [8.5, 0.5, 71, 'melody'], [9, 0.5, 72, 'melody'], [9.5, 0.5, 60, 'melody'],
      [8, 2.0, 53, 'accompaniment'], [8.5, 1.5, 57, 'accompaniment'], [9, 1.0, 60, 'accompaniment'],
      [10, 0.5, 59, 'melody'], [10.5, 0.5, 67, 'melody'], [11, 0.5, 62, 'melody'], [11.5, 0.5, 64, 'melody'],
      [10, 2.0, 48, 'accompaniment'], [10.5, 1.5, 55, 'accompaniment'], [11, 1.0, 60, 'accompaniment'],
      [12, 0.5, 65, 'melody'], [12.5, 0.5, 69, 'melody'], [13, 0.5, 67, 'melody'], [13.5, 0.5, 65, 'melody'],
      [12, 2.0, 53, 'accompaniment'], [12.5, 1.5, 57, 'accompaniment'], [13, 1.0, 60, 'accompaniment'],
      [14, 0.5, 64, 'melody'], [14.5, 0.5, 62, 'melody'], [15, 0.5, 64, 'melody'], [15.5, 0.5, 67, 'melody'],
      [14, 2.0, 55, 'accompaniment'], [14.5, 1.5, 59, 'accompaniment'], [15, 1.0, 62, 'accompaniment'],
      [16, 3.0, 72, 'melody'], [16, 3.0, 48, 'accompaniment'], [16, 3.0, 55, 'accompaniment'], [16, 3.0, 60, 'accompaniment'],
    ],
  },
  {
    id: 'elise',
    title: '致爱丽丝 · Für Elise',
    subtitle: 'A Minor · 92 BPM · 开启 36 键体验真实 D# / G# 半音',
    bpm: 92,
    beats_per_bar: 3,
    events: [
      [0.0, 0.5, 76, 'melody'], [0.5, 0.5, 75, 'melody'],
      [1.0, 0.5, 76, 'melody'], [1.5, 0.5, 75, 'melody'], [2.0, 0.5, 76, 'melody'],
      [2.5, 0.5, 71, 'melody'], [3.0, 0.5, 74, 'melody'], [3.5, 0.5, 72, 'melody'],
      [4.0, 1.5, 69, 'melody'],
      [4.0, 1.5, 57, 'accompaniment'], [4.5, 0.5, 52, 'accompaniment'], [5.0, 0.5, 57, 'accompaniment'],
      [5.5, 0.5, 60, 'melody'], [6.0, 0.5, 64, 'melody'], [6.5, 0.5, 69, 'melody'],
      [7.0, 1.5, 71, 'melody'],
      [7.0, 1.5, 52, 'accompaniment'], [7.5, 0.5, 56, 'accompaniment'], [8.0, 0.5, 59, 'accompaniment'],
      [8.5, 0.5, 64, 'melody'], [9.0, 0.5, 68, 'melody'], [9.5, 0.5, 71, 'melody'],
      [10.0, 1.5, 72, 'melody'],
      [10.0, 1.5, 57, 'accompaniment'], [10.5, 0.5, 52, 'accompaniment'], [11.0, 0.5, 57, 'accompaniment'],
      [11.5, 0.5, 64, 'melody'],
      [12.0, 0.5, 76, 'melody'], [12.5, 0.5, 75, 'melody'],
      [13.0, 0.5, 76, 'melody'], [13.5, 0.5, 75, 'melody'], [14.0, 0.5, 76, 'melody'],
      [14.5, 0.5, 71, 'melody'], [15.0, 0.5, 74, 'melody'], [15.5, 0.5, 72, 'melody'],
      [16.0, 1.5, 69, 'melody'],
      [16.0, 1.5, 57, 'accompaniment'], [16.5, 0.5, 52, 'accompaniment'], [17.0, 0.5, 57, 'accompaniment'],
      [17.5, 0.5, 60, 'melody'], [18.0, 0.5, 64, 'melody'], [18.5, 0.5, 69, 'melody'],
      [19.0, 1.5, 71, 'melody'],
      [19.0, 1.5, 52, 'accompaniment'], [19.5, 0.5, 56, 'accompaniment'], [20.0, 0.5, 59, 'accompaniment'],
      [20.5, 0.5, 64, 'melody'], [21.0, 0.5, 72, 'melody'], [21.5, 0.5, 71, 'melody'],
      [22.0, 2.5, 69, 'melody'], [22.0, 2.5, 57, 'accompaniment'], [22.0, 2.5, 60, 'accompaniment'],
    ],
  },
  {
    id: 'twinkle',
    title: '小星星 · Twinkle Variations',
    subtitle: 'C Major · 96 BPM · 纯白键轻松上手',
    bpm: 96,
    beats_per_bar: 4,
    events: [
      [0, 0.9, 60, 'melody'], [0, 2, 48, 'accompaniment'], [1, 0.9, 60, 'melody'], [1, 1, 55, 'accompaniment'],
      [2, 0.9, 67, 'melody'], [2, 2, 48, 'accompaniment'], [3, 0.9, 67, 'melody'], [3, 1, 55, 'accompaniment'],
      [4, 0.9, 69, 'melody'], [4, 2, 53, 'accompaniment'], [5, 0.9, 69, 'melody'], [5, 1, 57, 'accompaniment'],
      [6, 1.9, 67, 'melody'], [6, 2, 48, 'accompaniment'], [7, 1, 55, 'accompaniment'],
      [8, 0.9, 65, 'melody'], [8, 2, 53, 'accompaniment'], [9, 0.9, 65, 'melody'], [9, 1, 57, 'accompaniment'],
      [10, 0.9, 64, 'melody'], [10, 2, 48, 'accompaniment'], [11, 0.9, 64, 'melody'], [11, 1, 55, 'accompaniment'],
      [12, 0.9, 62, 'melody'], [12, 2, 55, 'accompaniment'], [13, 0.9, 62, 'melody'], [13, 1, 59, 'accompaniment'],
      [14, 2.2, 60, 'melody'], [14, 2.2, 48, 'accompaniment'], [14, 2.2, 52, 'accompaniment'],
    ],
  },
];

const mockProgress = new Map<string, number>();

export function listMockSongs(): SongSummary[] {
  const works = readWebWorks()
    .sort((a, b) => b.created_at - a.created_at)
    .map(workSummary);
  const builtins: SongSummary[] = MOCK_SEEDS.map((s) => ({
    id: s.id,
    title: s.title,
    subtitle: s.subtitle,
    source_type: 'builtin',
    bpm: s.bpm,
    beats_per_bar: s.beats_per_bar,
    progress_pct: mockProgress.get(s.id) ?? 0,
  }));
  return [...works, ...builtins];
}

/**
 * Browser-preview stand-in for the backend Flow mapper: spreads melody pitches evenly over the
 * lanes. Notes that already carry a lane keep it; every lane ends up inside 0..count-1.
 */
export function assignMockFlowLanes(notes: TimelineNote[], count: FlowKeyCount): TimelineNote[] {
  const melody = notes.filter((n) => n.role === 'melody').map((n) => n.pitch);
  const lo = melody.length > 0 ? Math.min(...melody) : 60;
  const hi = melody.length > 0 ? Math.max(...melody) : 72;
  const span = Math.max(1, hi - lo);
  return notes.map((n) => {
    const guess =
      n.flow_lane ?? Math.round(((Math.max(lo, Math.min(hi, n.pitch)) - lo) / span) * (count - 1));
    return { ...n, flow_lane: clampFlowLane(guess, count) };
  });
}

export function loadMockSong(
  id: string,
  layout: LayoutMode,
  flowKeyCount: FlowKeyCount = getActiveFlowKeyCount(),
): LoadedSong {
  const seed = MOCK_SEEDS.find((s) => s.id === id) ?? MOCK_SEEDS[0];
  const msPerBeat = (60 / seed.bpm) * 1000;
  let snapped = 0;

  const mapped: TimelineNote[] = seed.events
    .map((ev, idx) => {
      const [beat, durBeat, origPitch, role] = ev;
      const pitch = effectivePitch(origPitch, layout);
      if (pitch !== origPitch) snapped++;
      const isBlack = ALL_KEYS_BY_PITCH.get(pitch)?.isBlack ?? false;
      return {
        id: idx,
        time_ms: Math.round(beat * msPerBeat),
        duration_ms: Math.round(durBeat * msPerBeat),
        beat,
        pitch,
        original_pitch: origPitch,
        velocity: role === 'accompaniment' ? 0.62 : 0.85,
        role,
        is_black: isBlack,
      };
    })
    .sort((a, b) => a.time_ms - b.time_ms || a.pitch - b.pitch);
  const notes: TimelineNote[] = layout === 'flow' ? assignMockFlowLanes(mapped, flowKeyCount) : mapped;

  const totalMs =
    notes.reduce((m, n) => Math.max(m, n.time_ms + n.duration_ms), 0) + 1500;
  const usesBlackKeys = notes.some((n) => n.role === 'melody' && n.is_black);
  const beatEvents: TimelineBeatEvent[] = [];
  const bpb = Math.max(1, seed.beats_per_bar);
  for (let beatIdx = 0; ; beatIdx += 1) {
    const timeMs = beatIdx * msPerBeat;
    if (timeMs >= totalMs) break;
    const beatInBar = beatIdx % bpb;
    const accent: BeatAccent =
      beatInBar === 0 ? 'strong' : bpb === 4 && beatInBar === 2 ? 'medium' : 'weak';
    beatEvents.push({
      time_ms: timeMs,
      bar_index: Math.floor(beatIdx / bpb),
      beat_in_bar: beatInBar,
      accent,
    });
  }

  return {
    id: seed.id,
    title: seed.title,
    subtitle: seed.subtitle,
    timeline: {
      notes,
      bpm: seed.bpm,
      beats_per_bar: seed.beats_per_bar,
      total_ms: totalMs,
      transpose: 0,
      snapped,
      folded: 0,
      uses_black_keys: usesBlackKeys,
      tracks: [
        {
          index: 0,
          name: '主旋律 + 伴奏',
          note_count: notes.length,
        },
      ],
      beat_events: beatEvents,
    },
  };
}

export function saveMockProgress(id: string, progressPct: number): void {
  const clamped = normalizeProgressPct(progressPct);
  if (clamped === null) return;
  const prev = mockProgress.get(id) ?? 0;
  if (clamped > prev) {
    mockProgress.set(id, clamped);
  }
}

// ---------- Browser-preview works (PLAN-next §2.5) ----------

export const WORKS_STORAGE_KEY = 'laptoppiano_works_v1';
const WORK_ID_PREFIX = 'work:';
const WEB_WORK_ID_PREFIX = 'work:web-';
const MAX_TITLE_CHARS = 40;

export interface WebWork {
  id: string;
  title: string;
  /** Unix seconds. */
  created_at: number;
  take: RecordedTake;
}

/** Same rule as Rust `validate_song_title`: trimmed, 1–40 characters (code points). */
export function validateWorkTitle(title: string): string {
  const trimmed = title.trim();
  const length = [...trimmed].length;
  if (length === 0) throw new Error('名称不能为空');
  if (length > MAX_TITLE_CHARS) throw new Error(`名称最多 ${MAX_TITLE_CHARS} 个字`);
  return trimmed;
}

/** Same rule as Rust `validate_rename`: only `work:` ids may be renamed. */
export function validateWorkRename(id: string, title: string): string {
  if (!id.startsWith(WORK_ID_PREFIX)) throw new Error('只有自己录的作品可以改名');
  return validateWorkTitle(title);
}

/** Same rule as Rust `export_file_name`: safe file name that ends with `.mid`. */
export function exportFileName(defaultName: string): string {
  const cleaned = [...defaultName.trim()]
    .map((c) => (/[<>:"/\\|?*]/.test(c) || c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127 ? '_' : c))
    .join('')
    .replace(/[. ]+$/, '');
  const stem = cleaned.length > 0 ? cleaned : 'LaptopPiano';
  return stem.toLowerCase().endsWith('.mid') ? stem : `${stem}.mid`;
}

function webStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

function isWebWork(value: unknown): value is WebWork {
  if (typeof value !== 'object' || value === null) return false;
  const work = value as Partial<WebWork>;
  return (
    typeof work.id === 'string' &&
    work.id.startsWith(WORK_ID_PREFIX) &&
    typeof work.title === 'string' &&
    typeof work.created_at === 'number' &&
    typeof work.take === 'object' &&
    work.take !== null &&
    Array.isArray(work.take.notes)
  );
}

export function readWebWorks(): WebWork[] {
  const store = webStorage();
  if (!store) return [];
  try {
    const parsed: unknown = JSON.parse(store.getItem(WORKS_STORAGE_KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter(isWebWork) : [];
  } catch {
    return [];
  }
}

function writeWebWorks(works: WebWork[]): void {
  const store = webStorage();
  if (!store) throw new Error('浏览器存储不可用，作品没有保存');
  try {
    store.setItem(WORKS_STORAGE_KEY, JSON.stringify(works));
  } catch {
    throw new Error('浏览器存储已满或不可用，作品没有保存');
  }
}

function workSummary(work: WebWork): SongSummary {
  const bpm = Math.round(work.take.bpm || 120);
  return {
    id: work.id,
    title: work.title,
    subtitle: `作品 · ${bpm} BPM · ${work.take.notes.length} 音符`,
    source_type: 'work',
    bpm,
    beats_per_bar: work.take.beats_per_bar || 4,
    progress_pct: mockProgress.get(work.id) ?? 0,
  };
}

export function saveMockWork(title: string, take: RecordedTake): SongSummary {
  const clean = validateWorkTitle(title);
  if (take.notes.length === 0) throw new Error('这段录音里没有音符');
  const works = readWebWorks();
  let stamp = Date.now();
  while (works.some((w) => w.id === `${WEB_WORK_ID_PREFIX}${stamp}`)) stamp += 1;
  const work: WebWork = {
    id: `${WEB_WORK_ID_PREFIX}${stamp}`,
    title: clean,
    created_at: Math.floor(Date.now() / 1000),
    take,
  };
  writeWebWorks([work, ...works]);
  return workSummary(work);
}

export function renameMockSong(id: string, title: string): SongSummary {
  const clean = validateWorkRename(id, title);
  const works = readWebWorks();
  const work = works.find((w) => w.id === id);
  if (!work) throw new Error(`曲库中找不到曲目：${id}`);
  work.title = clean;
  writeWebWorks(works);
  return workSummary(work);
}

export function deleteMockSong(id: string): void {
  if (!id.startsWith(WORK_ID_PREFIX)) throw new Error('网页预览里只能删除自己录的作品');
  const works = readWebWorks();
  const next = works.filter((w) => w.id !== id);
  if (next.length === works.length) throw new Error(`曲库中找不到曲目：${id}`);
  writeWebWorks(next);
  mockProgress.delete(id);
}

export function loadMockWork(
  id: string,
  layout: LayoutMode,
  flowKeyCount: FlowKeyCount = getActiveFlowKeyCount(),
): LoadedSong | null {
  const work = readWebWorks().find((w) => w.id === id);
  if (!work) return null;
  const mapped = takeToTimelineNotes(work.take);
  let snapped = 0;
  const placed: TimelineNote[] = mapped.notes.map((note) => {
    const pitch = effectivePitch(note.original_pitch, layout);
    if (pitch !== note.original_pitch) snapped++;
    return { ...note, pitch, is_black: ALL_KEYS_BY_PITCH.get(pitch)?.isBlack ?? note.is_black };
  });
  const notes = layout === 'flow' ? assignMockFlowLanes(placed, flowKeyCount) : placed;
  const beatsPerBar = Math.max(1, work.take.beats_per_bar || 4);
  const msPerBeat = 60000 / mapped.bpm;
  const beatEvents: TimelineBeatEvent[] = [];
  for (let beatIdx = 0; beatIdx * msPerBeat < mapped.total_ms; beatIdx += 1) {
    const beatInBar = beatIdx % beatsPerBar;
    beatEvents.push({
      time_ms: beatIdx * msPerBeat,
      bar_index: Math.floor(beatIdx / beatsPerBar),
      beat_in_bar: beatInBar,
      accent: beatInBar === 0 ? 'strong' : beatsPerBar === 4 && beatInBar === 2 ? 'medium' : 'weak',
    });
  }
  return {
    id: work.id,
    title: work.title,
    subtitle: workSummary(work).subtitle,
    timeline: {
      notes,
      bpm: mapped.bpm,
      beats_per_bar: beatsPerBar,
      total_ms: mapped.total_ms,
      transpose: 0,
      snapped,
      folded: 0,
      uses_black_keys: notes.some((n) => n.role === 'melody' && n.is_black),
      tracks: [{ index: 0, name: '作品', note_count: notes.length }],
      pedal_events: mapped.pedal_events,
      beat_events: beatEvents,
    },
  };
}

/** Browser-preview stand-in for built-in export: rebuild a take from the mock seed. */
function mockSeedTake(id: string): RecordedTake | null {
  const seed = MOCK_SEEDS.find((s) => s.id === id);
  if (!seed) return null;
  const msPerBeat = 60000 / seed.bpm;
  const notes = seed.events.map(([beat, durBeat, pitch, role]) => ({
    start_ms: Math.round(beat * msPerBeat),
    end_ms: Math.round((beat + durBeat) * msPerBeat),
    pitch,
    velocity: role === 'accompaniment' ? 79 : 108,
    channel: role === 'accompaniment' ? 1 : 0,
    program: 0,
  }));
  const duration = notes.reduce((m, n) => Math.max(m, n.end_ms), 0) + 500;
  return { notes, pedals: [], bpm: seed.bpm, beats_per_bar: seed.beats_per_bar, duration_ms: duration };
}

/** MIDI bytes the browser preview can export for `id` (works and mock built-ins). */
export function mockSongMidiBytes(id: string): Uint8Array {
  const work = readWebWorks().find((w) => w.id === id);
  const take = work?.take ?? mockSeedTake(id);
  if (!take) throw new Error(`曲库中找不到曲目：${id}`);
  return takeToMidi(take);
}

/** Download the song as a `.mid` file; returns the file name used. */
export function exportMockSongMidi(id: string, defaultName: string): string {
  const bytes = mockSongMidiBytes(id);
  const fileName = exportFileName(defaultName);
  const blob = new Blob([bytes as BlobPart], { type: 'audio/midi' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  // Revoking right away can cancel the download in some browsers.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return fileName;
}
