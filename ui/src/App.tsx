import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { backend } from './api/backend';
import { UploadDropIcon } from './components/Icons';
import { PedalFooter } from './components/PedalFooter';
import { PianoDeck } from './components/PianoDeck';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { WaterfallStage } from './components/WaterfallStage';
import {
  ALL_KEYS_BY_PITCH,
  FLOW_KEYS,
  KEY_TO_BLACK,
  KEY_TO_WHITE,
  PREROLL_SEC,
  effectivePitch,
  flowFreePitch,
} from './constants/keyboard';
import {
  STRINGS,
  detectInitialLocale,
  localizeSong,
  saveLocale,
  type Locale,
} from './i18n';
import type {
  AudioSettings,
  BeamEffect,
  HarmonyMode,
  LayoutMode,
  LoadedSong,
  PlayMode,
  RuntimeNote,
  SongSummary,
  TranscribePreset,
  TranscribeProgress,
} from './types/music';
import {
  drawWaterfall,
  flowLaneXAndW,
  fmtTime,
  getPedalCueAt,
  laneXAndW,
  type PedalCueState,
} from './utils/waterfallRenderer';

const MIDI_EXTS = ['.mid', '.midi'];
const AUDIO_EXTS = ['.mp3', '.wav', '.flac', '.m4a', '.ogg', '.aac'];
const FLOW_KEYS_STORAGE = 'laptoppiano_flow_keys';
const DEFAULT_FLOW_KEYS = ['a', 's', 'd', 'f', 'j', 'k', 'l', ';'];
const HOLD_MIN_DUR_SEC = 0.55;

function loadFlowKeys(): string[] {
  try {
    const raw = window.localStorage.getItem(FLOW_KEYS_STORAGE);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length === 8 && parsed.every((k) => typeof k === 'string')) {
        return parsed.map((k) => k.toLowerCase());
      }
    }
  } catch {
    // ignore storage errors
  }
  return [...DEFAULT_FLOW_KEYS];
}

function formatKeyLabel(k: string): string {
  if (k === ';') return ';';
  if (k === ' ') return 'SPC';
  return k.length === 1 ? k.toUpperCase() : k.slice(0, 3).toUpperCase();
}

function extOf(path: string): string {
  const idx = path.lastIndexOf('.');
  return idx >= 0 ? path.slice(idx).toLowerCase() : '';
}

interface PlaybackEngineState {
  notes: RuntimeNote[];
  pedalEvents: { time: number; down: boolean; fired: boolean }[];
  totalTime: number;
  bpm: number;
  beatsPerBar: number;
  songId: string | null;
  mode: PlayMode;
  layout: LayoutMode;
  harmonyMode: HarmonyMode;
  scaleTonic: number;
  scaleIsMinor: boolean;
  ergoOverlap: boolean;
  autoAccomp: boolean;
  showAccompBars: boolean;
  forgivingWait: boolean;
  autoPedal: boolean;
  metronome: boolean;
  speed: number;
  lookahead: number;
  playing: boolean;
  time: number;
  combo: number;
  lastMelodyPitch: number | null;
  pressedPitches: Set<number>;
  pressedPitchHarmonies: Map<number, number[]>;
  pressedFlowLanes: Map<number, number[]>;
  activeHoldByLane: Map<number, RuntimeNote>;
  activeHoldByPitch: Map<number, RuntimeNote>;
  flowKeyBindings: string[];
  sustainedPitches: Set<number>;
  pedalDown: boolean;
  beams: BeamEffect[];
  lastBeatTicked: number;
  lastSavedProgressPct: number;
  autoTimers: Set<number>;
}

export const App: React.FC = () => {
  const [locale, setLocale] = useState<Locale>(() => detectInitialLocale());
  const t = STRINGS[locale];
  const localeRef = useRef<Locale>(locale);
  useEffect(() => {
    localeRef.current = locale;
    document.documentElement.lang = locale;
  }, [locale]);

  const handleToggleLocale = useCallback(() => {
    setLocale((prev) => {
      const next: Locale = prev === 'zh' ? 'en' : 'zh';
      saveLocale(next);
      return next;
    });
  }, []);

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [songs, setSongs] = useState<SongSummary[]>([]);
  const [loadedSong, setLoadedSong] = useState<LoadedSong | null>(null);
  const [selectedTrack, setSelectedTrack] = useState<number | null>(null);

  const [mode, setMode] = useState<PlayMode>('follow');
  const [layout, setLayout] = useState<LayoutMode>('flow');
  const [flowKeys, setFlowKeys] = useState<string[]>(() => loadFlowKeys());
  const [capturingFlowLane, setCapturingFlowLane] = useState<number | null>(null);
  const capturingFlowLaneRef = useRef<number | null>(null);
  useEffect(() => {
    capturingFlowLaneRef.current = capturingFlowLane;
  }, [capturingFlowLane]);
  const flowKeyLabels = useMemo(() => flowKeys.map(formatKeyLabel), [flowKeys]);
  const [harmonyMode, setHarmonyMode] = useState<HarmonyMode>('soft');
  const [ergoOverlap, setErgoOverlap] = useState(true);
  const [autoAccomp, setAutoAccomp] = useState(true);
  const [showAccompBars, setShowAccompBars] = useState(true);
  const [forgivingWait, setForgivingWait] = useState(true);
  const [autoPedal, setAutoPedal] = useState(false);
  const [pedalCue, setPedalCue] = useState<PedalCueState>('idle');
  const [metronome, setMetronome] = useState(false);
  const [speed, setSpeed] = useState(1.0);
  const [lookahead, setLookahead] = useState(4.2);
  const [playing, setPlaying] = useState(false);
  const [combo, setCombo] = useState(0);
  const [judgeText, setJudgeText] = useState<string | null>(null);
  const [pedalDown, setPedalDown] = useState(false);
  const [audioStatus, setAudioStatus] = useState('大厅混响');
  const [preset, setPreset] = useState<TranscribePreset>('piano');
  const [transcribing, setTranscribing] = useState<TranscribeProgress | null>(null);
  const [draggingOver, setDraggingOver] = useState(false);
  const [toast, setToast] = useState<{ msg: string; error?: boolean } | null>(null);

  const [audioSettings, setAudioSettings] = useState<AudioSettings>({
    reverb: 0.48,
    natural_tail_ms: 1100,
    master_volume: 0.95,
    accomp_volume: 0.68,
    accomp_mode: 'band',
  });

  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const canvasCtxRef = useRef<CanvasRenderingContext2D | null>(null);
  const canvasSizeRef = useRef<{ width: number; height: number }>({ width: 0, height: 0 });
  const prevTargetPitchesRef = useRef<Set<number>>(new Set());
  const prevTargetFlowRef = useRef<Set<number>>(new Set());
  const prevTimeSecRef = useRef<number>(-1);
  const prevSeekValRef = useRef<number>(-1);
  const prevPedalCueRef = useRef<PedalCueState>('idle');
  const timeCurRef = useRef<HTMLSpanElement | null>(null);
  const seekRef = useRef<HTMLInputElement | null>(null);
  const keyElementsRef = useRef<Map<number, HTMLDivElement>>(new Map());
  const flowElementsRef = useRef<Map<number, HTMLDivElement>>(new Map());
  const judgeTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const engineRef = useRef<PlaybackEngineState>({
    notes: [],
    pedalEvents: [],
    totalTime: 10,
    bpm: 90,
    beatsPerBar: 4,
    songId: null,
    mode: 'follow',
    layout: 'flow',
    harmonyMode: 'soft',
    scaleTonic: 0,
    scaleIsMinor: false,
    ergoOverlap: true,
    autoAccomp: true,
    showAccompBars: true,
    forgivingWait: true,
    autoPedal: false,
    metronome: false,
    speed: 1.0,
    lookahead: 4.2,
    playing: false,
    time: 0,
    combo: 0,
    lastMelodyPitch: null,
    pressedPitches: new Set<number>(),
    pressedPitchHarmonies: new Map<number, number[]>(),
    pressedFlowLanes: new Map<number, number[]>(),
    activeHoldByLane: new Map<number, RuntimeNote>(),
    activeHoldByPitch: new Map<number, RuntimeNote>(),
    flowKeyBindings: loadFlowKeys(),
    sustainedPitches: new Set<number>(),
    pedalDown: false,
    beams: [],
    lastBeatTicked: -1,
    lastSavedProgressPct: 0,
    autoTimers: new Set<number>(),
  });

  const showToast = useCallback((msg: string, error = false) => {
    setToast({ msg, error });
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 3600);
  }, []);

  const showJudge = useCallback((text: string) => {
    setJudgeText(text);
    if (judgeTimerRef.current !== null) {
      window.clearTimeout(judgeTimerRef.current);
    }
    judgeTimerRef.current = window.setTimeout(() => {
      setJudgeText(null);
    }, 460);
  }, []);

  const clearAutoTimers = useCallback(() => {
    const timers = engineRef.current.autoTimers;
    timers.forEach((id) => window.clearTimeout(id));
    timers.clear();
  }, []);

  const spawnBeam = useCallback((pitch: number) => {
    const width = canvasSizeRef.current.width;
    if (width <= 0) return;
    const { x, w, color } = laneXAndW(pitch, width);
    engineRef.current.beams.push({ x, w, color, life: 1.0 });
  }, []);

  const spawnFlowBeam = useCallback((lane: number) => {
    const width = canvasSizeRef.current.width;
    if (width <= 0) return;
    const { x, w, color } = flowLaneXAndW(lane, width);
    engineRef.current.beams.push({ x, w, color, life: 1.0 });
  }, []);

  /** Trigger a melody note plus optional Smart Harmony voices (soft 3rd/6th or rich + octave). */
  const playWithSmartHarmony = useCallback(
    (soundPitch: number, velocity: number, harmonyPitches?: number[]): number[] => {
      const eng = engineRef.current;
      const baseVel =
        velocity <= 1.0 ? Math.round(velocity * 127) : Math.min(127, Math.max(20, Math.round(velocity)));
      backend.noteOn(soundPitch, baseVel, false, 0, 0, false);
      const sounded = [soundPitch];

      if (eng.harmonyMode !== 'off' && harmonyPitches && harmonyPitches.length > 0) {
        const h1 = harmonyPitches[0];
        if (h1 && h1 !== soundPitch) {
          sounded.push(h1);
          const v1 = Math.max(22, Math.round(baseVel * (eng.harmonyMode === 'rich' ? 0.38 : 0.44)));
          const t1 = window.setTimeout(() => {
            eng.autoTimers.delete(t1);
            backend.noteOn(h1, v1, false, 0, 0, false);
          }, 14);
          eng.autoTimers.add(t1);
        }
        if (eng.harmonyMode === 'rich' && harmonyPitches.length > 1) {
          const h2 = harmonyPitches[1];
          if (h2 && h2 !== soundPitch && h2 !== h1) {
            sounded.push(h2);
            const v2 = Math.max(24, Math.round(baseVel * 0.45));
            const t2 = window.setTimeout(() => {
              eng.autoTimers.delete(t2);
              backend.noteOn(h2, v2, false, 0, 0, false);
            }, 26);
            eng.autoTimers.add(t2);
          }
        }
      }
      return sounded;
    },
    [],
  );

  const refreshSustainIndicators = useCallback((down: boolean) => {
    const eng = engineRef.current;
    keyElementsRef.current.forEach((el, pitch) => {
      const sustained =
        down &&
        (eng.sustainedPitches.has(pitch) ||
          eng.pressedPitches.has(pitch) ||
          backend.hasWebVoice(pitch));
      el.classList.toggle('sustained', sustained);
    });
  }, []);

  const setPedal = useCallback(
    (down: boolean) => {
      const eng = engineRef.current;
      if (eng.pedalDown === down) return;
      eng.pedalDown = down;
      setPedalDown(down);
      backend.setPedal(down);
      if (!down) {
        eng.sustainedPitches.clear();
      } else {
        eng.pressedPitches.forEach((p) => eng.sustainedPitches.add(p));
      }
      refreshSustainIndicators(down);
    },
    [refreshSustainIndicators],
  );

  const restartSong = useCallback(
    (autoPlay = false) => {
      const eng = engineRef.current;
      clearAutoTimers();
      backend.allNotesOff();
      eng.time = 0;
      eng.combo = 0;
      eng.lastBeatTicked = -1;
      eng.notes.forEach((n) => {
        n.hit = false;
        n.autoPlayed = false;
        n.holdState = 'idle';
        n.holdProgress = 0;
      });
      eng.activeHoldByLane.clear();
      eng.activeHoldByPitch.clear();
      eng.pedalEvents.forEach((p) => {
        p.fired = false;
      });
      eng.playing = autoPlay;
      setCombo(0);
      setPlaying(autoPlay);
      if (timeCurRef.current) timeCurRef.current.textContent = '0:00';
      if (seekRef.current) seekRef.current.value = '0';
    },
    [clearAutoTimers],
  );

  const loadSongById = useCallback(
    async (id: string, nextLayout: LayoutMode, trackIdx: number | null, autoPlay = false) => {
      try {
        const loaded = await backend.loadSong(id, nextLayout, trackIdx);
        clearAutoTimers();
        backend.allNotesOff();

        const runtimeNotes: RuntimeNote[] = loaded.timeline.notes
          .map((n) => {
            const dur = Math.max(0.08, n.duration_ms / 1000);
            return {
              ...n,
              time: PREROLL_SEC + n.time_ms / 1000,
              dur,
              isHold: n.role === 'melody' && !n.is_drum && dur >= HOLD_MIN_DUR_SEC,
              hit: false,
              autoPlayed: false,
              holdState: 'idle' as const,
              holdProgress: 0,
            };
          })
          .sort((a, b) => a.time - b.time || a.pitch - b.pitch);

        const totalSec = Math.max(
          PREROLL_SEC + loaded.timeline.total_ms / 1000,
          runtimeNotes.reduce((m, n) => Math.max(m, n.time + n.dur), 0) + 1.5,
        );

        const eng = engineRef.current;
        eng.notes = runtimeNotes;
        eng.pedalEvents = (loaded.timeline.pedal_events ?? []).map((ev) => ({
          time: PREROLL_SEC + ev.time_ms / 1000,
          down: ev.down,
          fired: false,
        }));
        eng.totalTime = totalSec;
        eng.bpm = loaded.timeline.bpm || 90;
        eng.beatsPerBar = loaded.timeline.beats_per_bar || 4;
        eng.scaleTonic = loaded.timeline.scale_tonic ?? 0;
        eng.scaleIsMinor = loaded.timeline.scale_is_minor ?? false;
        eng.songId = loaded.id;
        eng.time = 0;
        eng.combo = 0;
        eng.lastBeatTicked = -1;
        eng.lastMelodyPitch = null;
        eng.lastSavedProgressPct = 0;
        eng.playing = autoPlay;

        setLoadedSong(loaded);
        setCombo(0);
        setPlaying(autoPlay);
        if (timeCurRef.current) timeCurRef.current.textContent = '0:00';
        if (seekRef.current) seekRef.current.value = '0';
      } catch (err) {
        showToast(
          STRINGS[localeRef.current].toastLoadFailed(
            err instanceof Error ? err.message : String(err),
          ),
          true,
        );
      }
    },
    [clearAutoTimers, showToast],
  );

  const refreshSongList = useCallback(async (): Promise<SongSummary[]> => {
    try {
      const list = await backend.listSongs();
      setSongs(list);
      return list;
    } catch (err) {
      showToast(
        STRINGS[localeRef.current].toastListFailed(
          err instanceof Error ? err.message : String(err),
        ),
        true,
      );
      return [];
    }
  }, [showToast]);

  // Sync reactive UI toggles into engineRef for zero-overhead 60fps loop reads
  useEffect(() => {
    engineRef.current.mode = mode;
  }, [mode]);

  useEffect(() => {
    engineRef.current.layout = layout;
  }, [layout]);

  useEffect(() => {
    engineRef.current.harmonyMode = harmonyMode;
  }, [harmonyMode]);

  useEffect(() => {
    engineRef.current.flowKeyBindings = flowKeys;
    try {
      window.localStorage.setItem(FLOW_KEYS_STORAGE, JSON.stringify(flowKeys));
    } catch {
      // ignore
    }
  }, [flowKeys]);

  useEffect(() => {
    engineRef.current.ergoOverlap = ergoOverlap;
  }, [ergoOverlap]);

  useEffect(() => {
    engineRef.current.autoAccomp = autoAccomp;
  }, [autoAccomp]);

  useEffect(() => {
    engineRef.current.showAccompBars = showAccompBars;
  }, [showAccompBars]);

  useEffect(() => {
    engineRef.current.forgivingWait = forgivingWait;
  }, [forgivingWait]);

  useEffect(() => {
    engineRef.current.autoPedal = autoPedal;
    if (!autoPedal) {
      setPedal(false);
    }
  }, [autoPedal, setPedal]);

  useEffect(() => {
    engineRef.current.metronome = metronome;
  }, [metronome]);

  useEffect(() => {
    engineRef.current.speed = speed;
  }, [speed]);

  useEffect(() => {
    engineRef.current.lookahead = lookahead;
  }, [lookahead]);

  // Initial load: audio settings, audio status, song list, first song
  useEffect(() => {
    backend.updateAudioSettings(audioSettings);
    void backend.getAudioStatus().then((status) => setAudioStatus(status));

    void (async () => {
      const list = await refreshSongList();
      if (list.length > 0) {
        await loadSongById(list[0].id, 'flow', null, false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // File import helper (shared by button pickers and drag-and-drop)
  const handlePathsImport = useCallback(
    async (paths: string[], activePreset: TranscribePreset) => {
      for (const path of paths) {
        const ext = extOf(path);
        if (MIDI_EXTS.includes(ext)) {
          try {
            const added = await backend.importMidiFile(path);
            await refreshSongList();
            setSelectedTrack(null);
            await loadSongById(added.id, engineRef.current.layout, null, false);
            showToast(STRINGS[localeRef.current].toastImportedMidi(added.title));
          } catch (err) {
            showToast(
              STRINGS[localeRef.current].toastImportMidiFailed(
                err instanceof Error ? err.message : String(err),
              ),
              true,
            );
          }
        } else if (AUDIO_EXTS.includes(ext)) {
          try {
            const name = path.split(/[\\/]/).pop() ?? path;
            setTranscribing({ title: name, progress: 0.05 });
            await backend.startTranscription(path, activePreset);
          } catch (err) {
            setTranscribing(null);
            showToast(
              STRINGS[localeRef.current].toastTranscribeStartFailed(
                err instanceof Error ? err.message : String(err),
              ),
              true,
            );
          }
        } else {
          showToast(STRINGS[localeRef.current].toastUnsupportedFormat(ext || path), true);
        }
      }
    },
    [loadSongById, refreshSongList, showToast],
  );

  // Listen for Tauri transcription & drag-drop events
  const presetRef = useRef<TranscribePreset>(preset);
  useEffect(() => {
    presetRef.current = preset;
  }, [preset]);

  useEffect(() => {
    let unlistenProgress: (() => void) | null = null;
    let unlistenDone: (() => void) | null = null;
    let unlistenDrop: (() => void) | null = null;

    void (async () => {
      unlistenProgress = await backend.onTranscribeProgress((payload) => {
        setTranscribing(payload);
      });
      unlistenDone = await backend.onTranscribeDone((payload) => {
        setTranscribing(null);
        if (payload.ok && payload.song) {
          const song = payload.song;
          void refreshSongList().then(() => {
            setSelectedTrack(null);
            void loadSongById(song.id, engineRef.current.layout, null, false);
          });
          showToast(STRINGS[localeRef.current].toastTranscribeDone(song.title));
        } else {
          const cur = STRINGS[localeRef.current];
          showToast(cur.toastTranscribeFailed(payload.error ?? cur.unknownError), true);
        }
      });
      unlistenDrop = await backend.onTauriDragDrop((paths) => {
        setDraggingOver(false);
        void handlePathsImport(paths, presetRef.current);
      });
    })();

    return () => {
      unlistenProgress?.();
      unlistenDone?.();
      unlistenDrop?.();
    };
  }, [handlePathsImport, loadSongById, refreshSongList, showToast]);

  // HTML5 drag-drop overlay handlers
  useEffect(() => {
    let dragCounter = 0;
    const onDragEnter = (e: DragEvent) => {
      e.preventDefault();
      dragCounter++;
      setDraggingOver(true);
    };
    const onDragOver = (e: DragEvent) => {
      e.preventDefault();
    };
    const onDragLeave = (e: DragEvent) => {
      e.preventDefault();
      dragCounter = Math.max(0, dragCounter - 1);
      if (dragCounter === 0) setDraggingOver(false);
    };
    const onDrop = (e: DragEvent) => {
      e.preventDefault();
      dragCounter = 0;
      setDraggingOver(false);
      if (!backend.isTauri()) {
        showToast(STRINGS[localeRef.current].toastDragDropDesktopOnly, true);
      }
    };

    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, [showToast]);

  // Waiting notes helper
  const getWaitingNotes = useCallback((): RuntimeNote[] => {
    const eng = engineRef.current;
    const eps = 0.055;
    const pending: RuntimeNote[] = [];
    for (const n of eng.notes) {
      if (n.hit) continue;
      if (eng.autoAccomp && n.role === 'accompaniment') continue;
      if (n.time <= eng.time + eps) pending.push(n);
      else break;
    }
    return pending;
  }, []);

  const triggerUserPress = useCallback(
    (pitch: number) => {
      const eng = engineRef.current;
      if (eng.pressedPitches.has(pitch)) return;
      eng.pressedPitches.add(pitch);
      if (eng.pedalDown) {
        eng.sustainedPitches.add(pitch);
      }
      eng.lastMelodyPitch = pitch;
      keyElementsRef.current.get(pitch)?.classList.add('pressed');
      if (eng.pedalDown) {
        keyElementsRef.current.get(pitch)?.classList.add('sustained');
      }
      spawnBeam(pitch);

      let matchedNote: RuntimeNote | null = null;
      if (eng.mode === 'wait') {
        const waiting = getWaitingNotes();
        const match = waiting.find(
          (n) => effectivePitch(n.pitch, eng.layout) === pitch && !n.hit,
        );
        if (match) {
          matchedNote = match;
          match.hit = true;
          eng.combo++;
          eng.playing = true;
          setPlaying(true);
          setCombo(eng.combo);
        } else if (waiting.length > 0) {
          eng.combo = 0;
          setCombo(0);
          const expectedPitch = effectivePitch(waiting[0].pitch, eng.layout);
          const expectedLabel = ALL_KEYS_BY_PITCH.get(expectedPitch)?.label ?? '';
          if (eng.forgivingWait) {
            waiting[0].hit = true;
            eng.playing = true;
            setPlaying(true);
            if (expectedLabel) showJudge(STRINGS[localeRef.current].judgeTry(expectedLabel));
          } else if (expectedLabel) {
            showJudge(STRINGS[localeRef.current].judgePress(expectedLabel));
          }
        }
      } else if (eng.mode === 'follow' && eng.playing) {
        let best: RuntimeNote | null = null;
        let bestDiff = 0.3;
        for (const n of eng.notes) {
          if (n.hit) continue;
          if (eng.autoAccomp && n.role === 'accompaniment') continue;
          if (effectivePitch(n.pitch, eng.layout) !== pitch) continue;
          const diff = Math.abs(n.time - eng.time);
          if (diff < bestDiff) {
            bestDiff = diff;
            best = n;
          }
        }
        if (best) {
          matchedNote = best;
          best.hit = true;
          eng.combo++;
          setCombo(eng.combo);
          if (best.isHold) {
            best.holdState = 'holding';
            best.holdProgress = 0;
            eng.activeHoldByPitch.set(pitch, best);
          } else {
            showJudge(bestDiff < 0.12 ? 'PERFECT' : 'GOOD');
          }
        }
      }

      const sounded = playWithSmartHarmony(
        matchedNote?.sound_pitch ?? pitch,
        matchedNote?.velocity ?? 108,
        matchedNote?.harmony_pitches,
      );
      eng.pressedPitchHarmonies.set(pitch, sounded);
    },
    [getWaitingNotes, playWithSmartHarmony, showJudge, spawnBeam],
  );

  const triggerUserRelease = useCallback(
    (pitch: number) => {
      const eng = engineRef.current;
      eng.pressedPitches.delete(pitch);
      const heldNote = eng.activeHoldByPitch.get(pitch);
      if (heldNote) {
        eng.activeHoldByPitch.delete(pitch);
        if (heldNote.holdState === 'holding') {
          if ((heldNote.holdProgress ?? 0) < 0.65) {
            heldNote.holdState = 'short';
            showJudge(STRINGS[localeRef.current].judgeHoldShort);
          } else {
            heldNote.holdState = 'completed';
            showJudge('PERFECT');
          }
        }
      }
      const sounded = eng.pressedPitchHarmonies.get(pitch) ?? [pitch];
      eng.pressedPitchHarmonies.delete(pitch);
      for (const sp of sounded) {
        backend.noteOff(sp, false, 0, false);
      }
      keyElementsRef.current.get(pitch)?.classList.remove('pressed');
    },
    [showJudge],
  );

  /** 8-key Home-Row Flow Mode press: plays 100% authentic original 88-key pitch + Smart Harmony! */
  const triggerFlowPress = useCallback(
    (lane: number) => {
      const eng = engineRef.current;
      if (eng.pressedFlowLanes.has(lane)) return;
      flowElementsRef.current.get(lane)?.classList.add('pressed');
      if (eng.pedalDown) {
        flowElementsRef.current.get(lane)?.classList.add('sustained');
      }
      spawnFlowBeam(lane);

      let targetNote: RuntimeNote | null = null;
      if (eng.mode === 'wait') {
        const waiting = getWaitingNotes();
        const match = waiting.find((n) => (n.flow_lane ?? 3) === lane && !n.hit);
        if (match) {
          targetNote = match;
          match.hit = true;
          eng.combo++;
          eng.playing = true;
          setPlaying(true);
          setCombo(eng.combo);
        } else if (waiting.length > 0) {
          eng.combo = 0;
          setCombo(0);
          const expLane = waiting[0].flow_lane ?? 3;
          const expLbl = FLOW_KEYS[expLane]?.label ?? '';
          if (eng.forgivingWait) {
            // In forgiving flow mode, play the intended original note so the song stays harmonious!
            targetNote = waiting[0];
            waiting[0].hit = true;
            eng.playing = true;
            setPlaying(true);
            if (expLbl) showJudge(STRINGS[localeRef.current].judgeTry(expLbl));
          } else if (expLbl) {
            showJudge(STRINGS[localeRef.current].judgePress(expLbl));
          }
        }
      } else if (eng.mode === 'follow' && eng.playing) {
        let best: RuntimeNote | null = null;
        let bestDiff = 0.34;
        for (const n of eng.notes) {
          if (n.hit || n.role !== 'melody' || n.is_drum) continue;
          if ((n.flow_lane ?? 3) !== lane) continue;
          const diff = Math.abs(n.time - eng.time);
          if (diff < bestDiff) {
            bestDiff = diff;
            best = n;
          }
        }
        if (best) {
          targetNote = best;
          best.hit = true;
          eng.combo++;
          setCombo(eng.combo);
          if (best.isHold) {
            best.holdState = 'holding';
            best.holdProgress = 0;
            eng.activeHoldByLane.set(lane, best);
          } else {
            showJudge(bestDiff < 0.13 ? 'PERFECT' : 'GOOD');
          }
        }
      }

      const soundPitch =
        targetNote?.sound_pitch ?? flowFreePitch(lane, eng.scaleTonic, eng.scaleIsMinor);
      const vel = targetNote?.velocity ?? 104;
      const sounded = playWithSmartHarmony(soundPitch, vel, targetNote?.harmony_pitches);
      eng.pressedFlowLanes.set(lane, sounded);
    },
    [getWaitingNotes, playWithSmartHarmony, showJudge, spawnFlowBeam],
  );

  const triggerFlowRelease = useCallback(
    (lane: number) => {
      const eng = engineRef.current;
      const heldNote = eng.activeHoldByLane.get(lane);
      if (heldNote) {
        eng.activeHoldByLane.delete(lane);
        if (heldNote.holdState === 'holding') {
          if ((heldNote.holdProgress ?? 0) < 0.65) {
            heldNote.holdState = 'short';
            showJudge(STRINGS[localeRef.current].judgeHoldShort);
          } else {
            heldNote.holdState = 'completed';
            showJudge('PERFECT');
          }
        }
      }
      const sounded = eng.pressedFlowLanes.get(lane);
      eng.pressedFlowLanes.delete(lane);
      if (sounded) {
        for (const sp of sounded) {
          backend.noteOff(sp, false, 0, false);
        }
      }
      flowElementsRef.current.get(lane)?.classList.remove('pressed');
    },
    [showJudge],
  );

  const isFlowLanePressed = useCallback((lane: number) => {
    return engineRef.current.pressedFlowLanes.has(lane);
  }, []);

  const isPitchPressed = useCallback((pitch: number) => {
    return engineRef.current.pressedPitches.has(pitch);
  }, []);

  // Keyboard event bindings
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;

      if (e.code === 'Space') {
        e.preventDefault();
        setPedal(true);
        return;
      }
      if (e.code === 'F5') {
        e.preventDefault();
        restartSong(true);
        return;
      }

      const k = e.key.toLowerCase();
      const eng = engineRef.current;

      // Custom keybinding capture for Flow 8-key slots
      const capLane = capturingFlowLaneRef.current;
      if (capLane !== null) {
        e.preventDefault();
        if (e.key === 'Escape') {
          setCapturingFlowLane(null);
          return;
        }
        if (k.length === 1 && k !== ' ') {
          setFlowKeys((prev) => {
            const next = [...prev];
            const existingIdx = next.indexOf(k);
            if (existingIdx !== -1 && existingIdx !== capLane) {
              next[existingIdx] = next[capLane];
            }
            next[capLane] = k;
            return next;
          });
          setCapturingFlowLane(null);
        }
        return;
      }

      if (eng.layout === 'flow') {
        const flowLane = eng.flowKeyBindings.indexOf(k);
        if (flowLane !== -1) {
          triggerFlowPress(flowLane);
        }
        return;
      }

      if (!eng.ergoOverlap && (k === 'k' || k === 'l')) return;

      if (e.shiftKey && eng.layout === '36' && KEY_TO_BLACK.has(k)) {
        const bk = KEY_TO_BLACK.get(k);
        if (bk) triggerUserPress(bk.pitch);
        return;
      }
      if (KEY_TO_WHITE.has(k)) {
        const wk = KEY_TO_WHITE.get(k);
        if (wk) triggerUserPress(wk.pitch);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        e.preventDefault();
        setPedal(false);
        return;
      }
      const k = e.key.toLowerCase();
      const flowLane = engineRef.current.flowKeyBindings.indexOf(k);
      if (flowLane !== -1 && engineRef.current.pressedFlowLanes.has(flowLane)) {
        triggerFlowRelease(flowLane);
      }
      const bk = KEY_TO_BLACK.get(k);
      if (bk) triggerUserRelease(bk.pitch);
      const wk = KEY_TO_WHITE.get(k);
      if (wk) triggerUserRelease(wk.pitch);
    };

    const onBlur = () => {
      setPedal(false);
      [...engineRef.current.pressedPitches].forEach((p) => triggerUserRelease(p));
      [...engineRef.current.pressedFlowLanes.keys()].forEach((l) => triggerFlowRelease(l));
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [
    restartSong,
    setPedal,
    triggerFlowPress,
    triggerFlowRelease,
    triggerUserPress,
    triggerUserRelease,
  ]);

  // Canvas resize observer (caches logical dimensions & 2D ctx so rAF never triggers layout reflow)
  const resizeCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const width = wrap.clientWidth;
    const height = wrap.clientHeight;
    canvasSizeRef.current = { width, height };
    canvas.width = Math.max(1, Math.floor(width * dpr));
    canvas.height = Math.max(1, Math.floor(height * dpr));
    const ctx = canvas.getContext('2d', { alpha: true, desynchronized: true });
    canvasCtxRef.current = ctx;
    if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }, []);

  useEffect(() => {
    resizeCanvas();
    const wrap = wrapRef.current;
    const ro = wrap ? new ResizeObserver(() => resizeCanvas()) : null;
    if (ro && wrap) ro.observe(wrap);
    window.addEventListener('resize', resizeCanvas);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', resizeCanvas);
    };
  }, [resizeCanvas]);

  // 60fps Master Animation & Playback Loop
  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();

    const loop = (ts: number) => {
      const dt = Math.min(0.05, (ts - lastTs) / 1000);
      lastTs = ts;
      const eng = engineRef.current;

      if (eng.playing) {
        let blocked = false;
        if (eng.mode === 'wait' && getWaitingNotes().length > 0) {
          blocked = true;
        }

        if (!blocked) {
          const prevTime = eng.time;
          eng.time += dt * eng.speed;

          // Metronome
          if (eng.metronome && eng.time >= PREROLL_SEC) {
            const beatSec = 60 / Math.max(20, eng.bpm);
            const beatIdx = Math.floor((eng.time - PREROLL_SEC) / beatSec);
            if (beatIdx !== eng.lastBeatTicked && beatIdx >= 0) {
              eng.lastBeatTicked = beatIdx;
              backend.playMetronome(beatIdx % Math.max(1, eng.beatsPerBar) === 0);
            }
          }

          // Fire authentic MIDI sustain pedal events during Demo or Auto-Pedal mode
          if ((eng.mode === 'demo' || eng.autoPedal) && eng.pedalEvents.length > 0) {
            for (const pev of eng.pedalEvents) {
              if (pev.fired) continue;
              if (pev.time <= eng.time) {
                pev.fired = true;
                setPedal(pev.down);
              } else {
                break;
              }
            }
          }

          // Auto-Accompaniment & Demo mode playback (uses 100% authentic 88-key sound_pitch + GM instruments + real dynamics!)
          for (const n of eng.notes) {
            if (n.autoPlayed) continue;
            const shouldAuto =
              eng.mode === 'demo' ||
              (eng.autoAccomp && n.role === 'accompaniment');
            if (shouldAuto && n.time <= eng.time && n.time >= prevTime - 0.08) {
              n.autoPlayed = true;
              const visualPitch = effectivePitch(n.pitch, eng.layout);
              const soundPitch = n.sound_pitch ?? visualPitch;
              const isAcc = n.role === 'accompaniment';
              const rawVel = n.velocity > 0 ? n.velocity : isAcc ? 72 : 96;
              const vel = rawVel <= 1.0 ? Math.round(rawVel * 127) : Math.min(127, Math.max(12, rawVel));

              let soundedMelody: number[] = [soundPitch];
              if (isAcc) {
                backend.noteOn(soundPitch, vel, true, n.channel, n.program, n.is_drum);
              } else {
                soundedMelody = playWithSmartHarmony(soundPitch, vel, n.harmony_pitches);
              }

              const flowLane = n.flow_lane ?? 3;
              const keyEl = !n.is_drum
                ? eng.layout === 'flow'
                  ? flowElementsRef.current.get(flowLane)
                  : keyElementsRef.current.get(visualPitch)
                : undefined;
              if (keyEl && !isAcc) {
                keyEl.classList.add('pressed');
                if (eng.layout === 'flow') spawnFlowBeam(flowLane);
                else spawnBeam(visualPitch);
              }

              const releaseMs = Math.max(95, (n.dur / eng.speed) * 1000 * 0.94);
              const timerId = window.setTimeout(() => {
                eng.autoTimers.delete(timerId);
                if (isAcc) {
                  backend.noteOff(soundPitch, true, n.channel, n.is_drum);
                } else {
                  for (const sp of soundedMelody) {
                    backend.noteOff(sp, false, 0, false);
                  }
                }
                const stillHeld =
                  eng.layout === 'flow'
                    ? eng.pressedFlowLanes.has(flowLane)
                    : eng.pressedPitches.has(visualPitch);
                if (keyEl && !isAcc && !stillHeld) {
                  keyEl.classList.remove('pressed');
                }
              }, releaseMs);
              eng.autoTimers.add(timerId);
            }
          }

          // Periodic progress saving (every 10% milestone or end of song)
          if (eng.songId && eng.totalTime > 0 && eng.mode !== 'demo') {
            const pct = Math.min(100, Math.round((eng.time / eng.totalTime) * 100));
            if (pct >= eng.lastSavedProgressPct + 10 || pct >= 99) {
              eng.lastSavedProgressPct = pct;
              const sid = eng.songId;
              void backend.saveProgress(sid, pct);
              setSongs((prev) =>
                prev.map((s) =>
                  s.id === sid ? { ...s, progress_pct: Math.max(s.progress_pct, pct) } : s,
                ),
              );
            }
          }

          if (eng.time >= eng.totalTime) {
            eng.playing = false;
            setPlaying(false);
          }
        }
      }

      // Throttled scrubber DOM sync (zero redundant DOM writes per frame)
      const curSec = Math.max(0, Math.floor(eng.time));
      if (curSec !== prevTimeSecRef.current) {
        prevTimeSecRef.current = curSec;
        if (timeCurRef.current) {
          timeCurRef.current.textContent = fmtTime(eng.time);
        }
      }
      if (eng.totalTime > 0) {
        const seekVal = Math.min(1000, Math.max(0, Math.round((eng.time / eng.totalTime) * 1000)));
        if (seekVal !== prevSeekValRef.current) {
          prevSeekValRef.current = seekVal;
          if (seekRef.current) {
            seekRef.current.value = String(seekVal);
          }
        }
      }

      // Diff-based target key highlight (supports both 8-key Flow & 21/36-key Piano)
      const targetWindow = eng.mode === 'wait' ? 0.1 : 0.16;
      if (eng.layout === 'flow') {
        const nextFlow = new Set<number>();
        for (const n of eng.notes) {
          if (n.hit || n.role !== 'melody' || n.is_drum) continue;
          if (n.time >= eng.time - 0.06 && n.time <= eng.time + targetWindow) {
            nextFlow.add(n.flow_lane ?? 3);
          }
        }
        const prevFlow = prevTargetFlowRef.current;
        prevFlow.forEach((l) => {
          if (!nextFlow.has(l)) flowElementsRef.current.get(l)?.classList.remove('target');
        });
        nextFlow.forEach((l) => {
          if (!prevFlow.has(l)) flowElementsRef.current.get(l)?.classList.add('target');
        });
        prevTargetFlowRef.current = nextFlow;
      } else {
        const nextTargets = new Set<number>();
        for (const n of eng.notes) {
          if (n.hit || n.is_drum) continue;
          if (eng.autoAccomp && n.role === 'accompaniment') continue;
          if (n.time >= eng.time - 0.06 && n.time <= eng.time + targetWindow) {
            nextTargets.add(effectivePitch(n.pitch, eng.layout));
          }
        }
        const prevTargets = prevTargetPitchesRef.current;
        prevTargets.forEach((p) => {
          if (!nextTargets.has(p)) keyElementsRef.current.get(p)?.classList.remove('target');
        });
        nextTargets.forEach((p) => {
          if (!prevTargets.has(p)) keyElementsRef.current.get(p)?.classList.add('target');
        });
        prevTargetPitchesRef.current = nextTargets;
      }

      // Update live hold progress for active long-hold notes
      if (eng.playing) {
        const updateHold = (map: Map<number, RuntimeNote>) => {
          map.forEach((note, key) => {
            if (note.holdState !== 'holding') return;
            const prog = Math.min(1, Math.max(0, (eng.time - note.time) / Math.max(0.2, note.dur)));
            note.holdProgress = prog;
            if (prog >= 0.82) {
              note.holdState = 'completed';
              map.delete(key);
              showJudge(STRINGS[localeRef.current].judgeHoldPerfect);
            }
          });
        };
        updateHold(eng.activeHoldByLane);
        updateHold(eng.activeHoldByPitch);
      }

      // Live sustain pedal cue + optional Auto-Pedal per measure (when MIDI has no explicit CC 64)
      const nextPedalCue = eng.playing
        ? getPedalCueAt(eng.time, eng.totalTime, eng.bpm, eng.beatsPerBar)
        : 'idle';
      if (nextPedalCue !== prevPedalCueRef.current) {
        prevPedalCueRef.current = nextPedalCue;
        setPedalCue(nextPedalCue);
        if ((eng.autoPedal || eng.mode === 'demo') && eng.pedalEvents.length === 0) {
          setPedal(nextPedalCue === 'hold');
        }
      }

      // Canvas draw using cached context & dimensions (zero layout reflow!)
      const ctx = canvasCtxRef.current;
      const { width, height } = canvasSizeRef.current;
      if (ctx && width > 0 && height > 0) {
        drawWaterfall({
          ctx,
          width,
          height,
          dt,
          time: eng.time,
          totalTime: eng.totalTime,
          lookahead: eng.lookahead,
          bpm: eng.bpm,
          beatsPerBar: eng.beatsPerBar,
          notes: eng.notes,
          beams: eng.beams,
          layout: eng.layout,
          harmonyMode: eng.harmonyMode,
          autoAccomp: eng.autoAccomp,
          showAccompBars: eng.showAccompBars,
          ergoOverlap: eng.ergoOverlap,
          lastMelodyPitch: eng.lastMelodyPitch,
          pedalDown: eng.pedalDown,
          flowKeyLabels: eng.flowKeyBindings.map(formatKeyLabel),
          holdTag: STRINGS[localeRef.current].holdTag,
        });
      }

      rafId = window.requestAnimationFrame(loop);
    };

    rafId = window.requestAnimationFrame(loop);
    return () => {
      window.cancelAnimationFrame(rafId);
      clearAutoTimers();
    };
  }, [clearAutoTimers, getWaitingNotes, spawnBeam]);

  // Derived data for PianoDeck & HUD
  const usedBlackPitches = useMemo(() => {
    const set = new Set<number>();
    if (!loadedSong) return set;
    for (const n of loadedSong.timeline.notes) {
      if (n.role === 'melody' && n.is_black) {
        set.add(n.pitch);
      }
    }
    return set;
  }, [loadedSong]);

  const effectiveBpm = Math.round((loadedSong?.timeline.bpm ?? 90) * speed);
  const totalTimeFormatted = useMemo(() => {
    if (!loadedSong) return '0:00';
    return fmtTime(PREROLL_SEC + loadedSong.timeline.total_ms / 1000);
  }, [loadedSong]);

  // Handlers
  const handleModeChange = (nextMode: PlayMode) => {
    setMode(nextMode);
    engineRef.current.mode = nextMode;
    if (nextMode === 'demo') {
      restartSong(true);
    }
  };

  const handleTogglePlay = () => {
    const eng = engineRef.current;
    if (eng.time >= eng.totalTime - 0.1) {
      restartSong(true);
    } else {
      eng.playing = !eng.playing;
      setPlaying(eng.playing);
      if (!eng.playing) {
        clearAutoTimers();
        backend.allNotesOff();
      }
    }
  };

  const handleSeek = (ratio: number) => {
    const eng = engineRef.current;
    clearAutoTimers();
    backend.allNotesOff();
    eng.time = Math.max(0, Math.min(1, ratio)) * eng.totalTime;
    eng.notes.forEach((n) => {
      n.hit = n.time < eng.time;
      n.autoPlayed = n.time < eng.time;
    });
    eng.pedalEvents.forEach((p) => {
      p.fired = p.time < eng.time;
    });
  };

  const handleAudioSettingsChange = (next: AudioSettings) => {
    setAudioSettings(next);
    backend.updateAudioSettings(next);
  };

  const handleLayoutChange = (nextLayout: LayoutMode) => {
    setLayout(nextLayout);
    engineRef.current.layout = nextLayout;
    prevTargetPitchesRef.current.clear();
    prevTargetFlowRef.current.clear();
    if (loadedSong) {
      void loadSongById(loadedSong.id, nextLayout, selectedTrack, false);
    }
  };

  const handleSelectTrack = (trackIndex: number | null) => {
    setSelectedTrack(trackIndex);
    if (loadedSong) {
      void loadSongById(loadedSong.id, layout, trackIndex, false);
    }
  };

  const handleSelectSong = (song: SongSummary) => {
    setSelectedTrack(null);
    void loadSongById(song.id, layout, null, false);
  };

  const handleDeleteSong = async (song: SongSummary) => {
    try {
      await backend.deleteSong(song.id);
      const list = await refreshSongList();
      if (loadedSong?.id === song.id && list.length > 0) {
        setSelectedTrack(null);
        await loadSongById(list[0].id, layout, null, false);
      }
      showToast(t.toastDeleted(song.title));
    } catch (err) {
      showToast(
        t.toastDeleteFailed(err instanceof Error ? err.message : String(err)),
        true,
      );
    }
  };

  const handleImportMidi = async () => {
    if (!backend.isTauri()) {
      showToast(t.toastMidiDesktopOnly, true);
      return;
    }
    try {
      const path = await backend.pickMidiDialog();
      if (path) {
        await handlePathsImport([path], preset);
      }
    } catch (err) {
      showToast(
        t.toastFilePickerFailed(err instanceof Error ? err.message : String(err)),
        true,
      );
    }
  };

  const handlePickAudioTranscribe = async () => {
    if (!backend.isTauri()) {
      showToast(t.toastAudioDesktopOnly, true);
      return;
    }
    try {
      const path = await backend.pickAudioDialog();
      if (path) {
        await handlePathsImport([path], preset);
      }
    } catch (err) {
      showToast(
        t.toastAudioPickerFailed(err instanceof Error ? err.message : String(err)),
        true,
      );
    }
  };

  const localizedActiveSong = loadedSong
    ? localizeSong(loadedSong.title, loadedSong.subtitle, locale)
    : null;

  return (
    <div className="app">
      <TopBar
        locale={locale}
        onToggleLocale={handleToggleLocale}
        mode={mode}
        onModeChange={handleModeChange}
        autoAccomp={autoAccomp}
        onToggleAutoAccomp={() => setAutoAccomp((v) => !v)}
        metronome={metronome}
        onToggleMetronome={() => setMetronome((v) => !v)}
        playing={playing}
        onTogglePlay={handleTogglePlay}
        onRestart={() => restartSong(mode === 'demo')}
        onToggleSidebar={() => setSidebarCollapsed((v) => !v)}
        speed={speed}
        onSpeedChange={setSpeed}
        lookahead={lookahead}
        onLookaheadChange={setLookahead}
        audioSettings={audioSettings}
        onAudioSettingsChange={handleAudioSettingsChange}
        layout={layout}
        onLayoutChange={handleLayoutChange}
        harmonyMode={harmonyMode}
        onHarmonyModeChange={setHarmonyMode}
        ergoOverlap={ergoOverlap}
        onToggleErgoOverlap={() => setErgoOverlap((v) => !v)}
        showAccompBars={showAccompBars}
        onToggleShowAccompBars={() => setShowAccompBars((v) => !v)}
        forgivingWait={forgivingWait}
        onToggleForgivingWait={() => setForgivingWait((v) => !v)}
        autoPedal={autoPedal}
        onToggleAutoPedal={() => setAutoPedal((v) => !v)}
        flowKeyLabels={flowKeyLabels}
        capturingFlowLane={capturingFlowLane}
        onStartCaptureFlowLane={setCapturingFlowLane}
        onResetFlowKeys={() => {
          setFlowKeys([...DEFAULT_FLOW_KEYS]);
          setCapturingFlowLane(null);
        }}
        tracks={loadedSong?.timeline.tracks ?? []}
        selectedTrack={selectedTrack}
        onSelectTrack={handleSelectTrack}
      />

      <div className="main">
        <Sidebar
          locale={locale}
          layout={layout}
          collapsed={sidebarCollapsed}
          songs={songs}
          activeSongId={loadedSong?.id ?? null}
          onSelectSong={handleSelectSong}
          onDeleteSong={handleDeleteSong}
          onImportMidi={handleImportMidi}
          onPickAudioTranscribe={handlePickAudioTranscribe}
          preset={preset}
          onPresetChange={setPreset}
          transcribing={transcribing}
        />

        <main className="stage">
          <WaterfallStage
            locale={locale}
            wrapRef={wrapRef}
            canvasRef={canvasRef}
            timeCurRef={timeCurRef}
            seekRef={seekRef}
            title={localizedActiveSong?.title ?? 'LaptopPiano Studio'}
            subtitle={localizedActiveSong?.subtitle ?? t.loadingLibrary}
            effectiveBpm={effectiveBpm}
            combo={combo}
            judgeText={judgeText}
            totalTimeFormatted={totalTimeFormatted}
            onSeek={handleSeek}
          />

          <PianoDeck
            locale={locale}
            layout={layout}
            ergoOverlap={ergoOverlap}
            flowKeyLabels={flowKeyLabels}
            usedBlackPitches={usedBlackPitches}
            keyElementsRef={keyElementsRef}
            flowElementsRef={flowElementsRef}
            onPressPitch={triggerUserPress}
            onReleasePitch={triggerUserRelease}
            isPitchPressed={isPitchPressed}
            onPressFlowLane={triggerFlowPress}
            onReleaseFlowLane={triggerFlowRelease}
            isFlowLanePressed={isFlowLanePressed}
          />

          <PedalFooter
            locale={locale}
            pedalDown={pedalDown}
            pedalCue={pedalCue}
            autoPedal={autoPedal}
            onPedalChange={setPedal}
            layout={layout}
            audioStatus={audioStatus}
          />
        </main>
      </div>

      {draggingOver && (
        <div className="drop-overlay">
          <div className="drop-card">
            <UploadDropIcon />
            <h3>{t.dropTitle}</h3>
            <p>{t.dropDesc}</p>
          </div>
        </div>
      )}

      {toast && (
        <div className={`toast${toast.error ? ' error' : ''}`}>
          {toast.msg}
        </div>
      )}
    </div>
  );
};

export default App;
