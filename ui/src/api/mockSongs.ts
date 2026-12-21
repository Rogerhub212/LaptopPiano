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
  return MOCK_SEEDS.map((s) => ({
    id: s.id,
    title: s.title,
    subtitle: s.subtitle,
    source_type: 'builtin',
    bpm: s.bpm,
    beats_per_bar: s.beats_per_bar,
    progress_pct: mockProgress.get(s.id) ?? 0,
  }));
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
