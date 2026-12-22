import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import type {
  AudioSettings,
  BeatAccent,
  LayoutMode,
  LoadedSong,
  PianoDownloadId,
  PianoTierId,
  PianoTierState,
  SongSummary,
  TranscribeDone,
  TranscribePreset,
  TranscribeProgress,
} from '../types/music';
import type { RecordedTake } from '../types/freestyle';
import type { RecordsFile, RecordsMeta, SongRecord } from '../types/records';
import { backendLayoutMode } from '../constants/keyboard';
import {
  deleteMockSong,
  exportMockSongMidi,
  listMockSongs,
  loadMockSong,
  loadMockWork,
  renameMockSong,
  saveMockProgress,
  saveMockWork,
} from './mockSongs';
import { WebPianoAudio } from './webAudio';
import { normalizeProgressPct } from '../utils/progressTracker';

declare global {
  interface Window {
    __TAURI_INTERNALS__?: unknown;
  }
}

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && typeof window.__TAURI_INTERNALS__ !== 'undefined';
}

const webAudio = new WebPianoAudio();
const RECORDS_STORAGE_KEY = 'laptoppiano_records_v1';
let webRecordsNotice: 'backed_up' | 'unreadable' | null = null;
let webUnreadableReported = false;

function emptyRecordsFile(): RecordsFile {
  return {
    schema_version: 1,
    songs: {},
    global: {},
    achievements: {},
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function backupCorruptWebRecords(raw: string): void {
  const ts = Math.floor(Date.now() / 1000);
  try {
    window.localStorage.setItem(`${RECORDS_STORAGE_KEY}_corrupt_${ts}`, raw);
    window.localStorage.removeItem(RECORDS_STORAGE_KEY);
    webRecordsNotice = 'backed_up';
  } catch {
    if (!webUnreadableReported) {
      webUnreadableReported = true;
      webRecordsNotice = 'unreadable';
    }
  }
}

function readWebRecords(): RecordsFile {
  if (typeof window === 'undefined') return emptyRecordsFile();
  let raw: string | null;
  try {
    raw = window.localStorage.getItem(RECORDS_STORAGE_KEY);
  } catch {
    if (!webUnreadableReported) {
      webUnreadableReported = true;
      webRecordsNotice = 'unreadable';
    }
    return emptyRecordsFile();
  }
  if (!raw) return emptyRecordsFile();
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || !isRecord(parsed.songs)) {
      backupCorruptWebRecords(raw);
      return emptyRecordsFile();
    }
    return {
      ...parsed,
      schema_version: 1,
      songs: { ...(parsed.songs as Record<string, SongRecord>) },
      global: isRecord(parsed.global) ? (parsed.global as Record<string, number>) : {},
      achievements: isRecord(parsed.achievements)
        ? (parsed.achievements as RecordsFile['achievements'])
        : {},
    };
  } catch {
    backupCorruptWebRecords(raw);
    return emptyRecordsFile();
  }
}

export const backend = {
  isTauri: isTauriRuntime,

  noteOn(
    pitch: number,
    velocity: number,
    isAccomp: boolean,
    channel?: number,
    program?: number,
    isDrum?: boolean,
  ): void {
    if (isTauriRuntime()) {
      const velU8 =
        velocity <= 1.0
          ? Math.max(1, Math.min(127, Math.round(velocity * 127)))
          : Math.max(1, Math.min(127, Math.round(velocity)));
      void invoke('note_on', {
        pitch,
        velocity: velU8,
        isAccomp,
        channel: channel ?? (isAccomp ? 1 : 0),
        program: program ?? 0,
        isDrum: isDrum ?? false,
      });
    } else {
      if (isDrum) return;
      const velNorm = velocity > 1.0 ? Math.min(1, velocity / 127) : velocity;
      webAudio.noteOn(pitch, velNorm, isAccomp);
    }
  },

  noteOff(pitch: number, isAccomp: boolean, channel?: number, isDrum?: boolean): void {
    if (isTauriRuntime()) {
      void invoke('note_off', {
        pitch,
        isAccomp,
        channel: channel ?? (isAccomp ? 1 : 0),
        isDrum: isDrum ?? false,
      });
    } else {
      if (isDrum) return;
      webAudio.noteOff(pitch, isAccomp);
    }
  },

  allNotesOff(): void {
    if (isTauriRuntime()) {
      void invoke('all_notes_off');
    } else {
      webAudio.allNotesOff();
    }
  },

  setPedal(down: boolean): void {
    if (isTauriRuntime()) {
      void invoke('set_pedal', { down });
    } else {
      webAudio.setPedal(down);
    }
  },

  playMetronome(accent: boolean | BeatAccent): void {
    const level: BeatAccent =
      typeof accent === 'boolean' ? (accent ? 'strong' : 'weak') : accent;
    if (isTauriRuntime()) {
      void invoke('play_metronome', { accent: level === 'strong', accentLevel: level });
    } else {
      webAudio.playMetronome(level);
    }
  },

  updateAudioSettings(settings: AudioSettings): void {
    if (isTauriRuntime()) {
      void invoke('update_audio_settings', { settings });
    } else {
      webAudio.updateSettings(settings);
    }
  },

  async getAudioStatus(): Promise<string> {
    if (isTauriRuntime()) {
      try {
        return await invoke<string>('get_audio_status');
      } catch {
        return '本地钢琴音源 · 大厅混响';
      }
    }
    return 'Web Audio 预览引擎 · 大厅混响';
  },

  /** Null in the browser preview, which has no sampled pianos to switch between. */
  async getPianoTiers(): Promise<PianoTierState | null> {
    if (!isTauriRuntime()) return null;
    return await invoke<PianoTierState>('get_piano_tiers');
  },

  async setPianoTier(id: PianoTierId): Promise<PianoTierState | null> {
    if (!isTauriRuntime()) return null;
    return await invoke<PianoTierState>('set_piano_tier', { id });
  },

  /** Answers right away; progress arrives through `onPianoTiersChanged`. */
  async downloadPianoTier(id: PianoDownloadId): Promise<PianoTierState | null> {
    if (!isTauriRuntime()) return null;
    return await invoke<PianoTierState>('download_piano_tier', { id });
  },

  async cancelPianoDownload(): Promise<PianoTierState | null> {
    if (!isTauriRuntime()) return null;
    return await invoke<PianoTierState>('cancel_piano_download');
  },

  async onPianoTiersChanged(cb: (state: PianoTierState) => void): Promise<UnlistenFn> {
    if (!isTauriRuntime()) return () => {};
    return await listen<PianoTierState>('piano-tiers-changed', (ev) => cb(ev.payload));
  },

  async listSongs(): Promise<SongSummary[]> {
    if (isTauriRuntime()) {
      return await invoke<SongSummary[]>('list_songs');
    }
    return listMockSongs();
  },

  async loadSong(id: string, layout: LayoutMode, track?: number | null): Promise<LoadedSong> {
    if (isTauriRuntime()) {
      return await invoke<LoadedSong>('load_song', {
        id,
        layout: backendLayoutMode(layout),
        track: track ?? null,
      });
    }
    if (id.startsWith('work:')) {
      const work = loadMockWork(id, layout);
      if (!work) throw new Error(`曲库中找不到曲目：${id}`);
      return work;
    }
    return loadMockSong(id, layout);
  },

  /**
   * Save a freestyle take as a work. Desktop stores `bytes` (from `takeToMidi`);
   * the browser preview stores `take` itself, so it is required there.
   */
  async saveWork(title: string, bytes: Uint8Array, take?: RecordedTake): Promise<SongSummary> {
    if (isTauriRuntime()) {
      return await invoke<SongSummary>('save_work', { title, bytes: Array.from(bytes) });
    }
    if (!take) throw new Error('网页预览保存作品需要录音数据');
    return saveMockWork(title, take);
  },

  /** Only `work:` songs; title is trimmed and must be 1–40 characters. */
  async renameSong(id: string, title: string): Promise<SongSummary> {
    if (isTauriRuntime()) {
      return await invoke<SongSummary>('rename_song', { id, title });
    }
    return renameMockSong(id, title);
  },

  /**
   * Desktop: save dialog, resolves to the written path or `null` when cancelled.
   * Browser preview: triggers a download and resolves to the file name.
   */
  async exportSongMidi(id: string, defaultName: string): Promise<string | null> {
    if (isTauriRuntime()) {
      return await invoke<string | null>('export_song_midi', { id, defaultName });
    }
    return exportMockSongMidi(id, defaultName);
  },

  async getRecordsMeta(): Promise<RecordsMeta> {
    if (isTauriRuntime()) {
      return await invoke<RecordsMeta>('get_records_meta');
    }
    const records = readWebRecords();
    return { global: records.global, achievements: records.achievements };
  },

  /** Desktop guard-merges (counters only go up, unlocks keep the earliest time). Browser preview stores as-is. */
  async saveRecordsMeta(meta: RecordsMeta): Promise<RecordsMeta> {
    if (isTauriRuntime()) {
      return await invoke<RecordsMeta>('save_records_meta', { meta });
    }
    const records = readWebRecords();
    records.global = { ...records.global, ...meta.global };
    records.achievements = { ...records.achievements, ...meta.achievements };
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(RECORDS_STORAGE_KEY, JSON.stringify(records));
      } catch {
        // Browser preview remains usable when storage is unavailable or full.
      }
    }
    return { global: records.global, achievements: records.achievements };
  },

  async importMidiFile(path: string): Promise<SongSummary> {
    if (isTauriRuntime()) {
      return await invoke<SongSummary>('import_midi_file', { path });
    }
    throw new Error('MIDI 文件导入需要在桌面客户端（Tauri）中运行');
  },

  async startTranscription(path: string, preset: TranscribePreset, jobId: string): Promise<void> {
    if (isTauriRuntime()) {
      const rustPreset =
        preset === 'vocal' ? 'vocals' : preset === 'full' ? 'full_mix' : 'solo_piano';
      await invoke('start_transcription', { path, preset: rustPreset, jobId });
      return;
    }
    throw new Error('音频 AI 扒谱需要在桌面客户端（Tauri）中运行');
  },

  async pickMidiDialog(): Promise<string | null> {
    if (isTauriRuntime()) {
      return await invoke<string | null>('pick_midi_dialog');
    }
    return null;
  },

  async pickAudioDialog(): Promise<string | null> {
    if (isTauriRuntime()) {
      return await invoke<string | null>('pick_audio_dialog');
    }
    return null;
  },

  async deleteSong(id: string): Promise<void> {
    if (isTauriRuntime()) {
      await invoke('delete_song', { id });
      return;
    }
    deleteMockSong(id);
  },

  async saveProgress(id: string, progressPct: number): Promise<void> {
    const clamped = normalizeProgressPct(progressPct);
    if (clamped === null) return;
    if (isTauriRuntime()) {
      await invoke('save_progress', { id, progressPct: clamped });
    } else {
      saveMockProgress(id, clamped);
    }
  },

  async getSongRecords(): Promise<Record<string, SongRecord>> {
    if (isTauriRuntime()) {
      return await invoke<Record<string, SongRecord>>('get_song_records');
    }
    return readWebRecords().songs;
  },

  async takeRecordsNotice(): Promise<'backed_up' | 'unreadable' | null> {
    if (isTauriRuntime()) {
      const notice = await invoke<string | null>('take_records_notice');
      return notice === 'backed_up' || notice === 'unreadable' ? notice : null;
    }
    readWebRecords();
    const notice = webRecordsNotice;
    webRecordsNotice = null;
    return notice;
  },

  async saveSongRecord(id: string, record: SongRecord): Promise<SongRecord> {
    if (isTauriRuntime()) {
      return await invoke<SongRecord>('save_song_record', { id, record });
    }
    if (typeof window !== 'undefined') {
      const records = readWebRecords();
      records.songs[id] = record;
      try {
        window.localStorage.setItem(RECORDS_STORAGE_KEY, JSON.stringify(records));
      } catch {
        // Browser preview remains usable when storage is unavailable or full.
      }
    }
    return record;
  },

  hasWebVoice(pitch: number): boolean {
    return !isTauriRuntime() && webAudio.hasActiveVoice(pitch);
  },

  async onTranscribeProgress(cb: (payload: TranscribeProgress) => void): Promise<UnlistenFn> {
    if (!isTauriRuntime()) return () => {};
    return await listen<TranscribeProgress>('transcribe-progress', (ev) => cb(ev.payload));
  },

  async onTranscribeDone(cb: (payload: TranscribeDone) => void): Promise<UnlistenFn> {
    if (!isTauriRuntime()) return () => {};
    return await listen<TranscribeDone>('transcribe-done', (ev) => cb(ev.payload));
  },

  async onTauriDragDrop(cb: (paths: string[]) => void): Promise<UnlistenFn> {
    if (!isTauriRuntime()) return () => {};
    return await listen<{ paths?: string[] }>('tauri://drag-drop', (ev) => {
      if (ev.payload?.paths && ev.payload.paths.length > 0) {
        cb(ev.payload.paths);
      }
    });
  },
};
