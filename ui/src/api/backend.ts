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
import { listMockSongs, loadMockSong, saveMockProgress } from './mockSongs';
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
      const rustLayout =
        layout === 'flow' ? 'flow8' : layout === '36' ? 'chromatic36' : 'white21';
      return await invoke<LoadedSong>('load_song', {
        id,
        layout: rustLayout,
        track: track ?? null,
      });
    }
    return loadMockSong(id, layout);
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
    }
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
