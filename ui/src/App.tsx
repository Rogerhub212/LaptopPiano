import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import audio from './constants/audio.json';
import { backend } from './api/backend';
import {
  FreestyleDrawer,
  type FreestylePanel,
  type WorksActions,
} from './components/FreestyleDrawer';
import { FreestyleView, type FreestyleViewHandle } from './components/FreestyleView';
import { UploadDropIcon } from './components/Icons';
import { KeyboardMap, syncKeyboardMap } from './components/KeyboardMap';
import { PedalFooter } from './components/PedalFooter';
import { ResultCard, type ResultView } from './components/ResultCard';
import { CardAlbum } from './components/cards/CardAlbum';
import { ResultCardsSummary } from './components/cards/ResultCardsSummary';
import { grantCards, libraryOf, runFactsOf } from './components/cards/cardFlow';
import { createPendingAchievements } from './components/cards/pendingAchievements';
import { UnlockPopup } from './components/cards/unlock/UnlockPopup';
import { albumAchievementsWithoutPending } from './components/cards/unlockQueue';
import { useUnlockQueue } from './components/cards/useUnlockQueue';
import { PianoDeck } from './components/PianoDeck';
import { Sidebar } from './components/Sidebar';
import { TopBar, type AppMode, type RecPhase } from './components/TopBar';
import { WaterfallStage } from './components/WaterfallStage';
import {
  KEY_TO_BLACK,
  KEY_TO_WHITE,
  FLOW_COUNT_STORAGE,
  PREROLL_SEC,
  clampFlowLane,
  clusterPitchForKey,
  defaultFlowKeys,
  effectivePitch,
  flowFreePitch,
  flowKeysStorageKey,
  getActiveFlowKeyCount,
  loadFlowKeyCount,
  loadFlowKeys,
  setActiveFlowKeyCount,
  type FlowKeyCount,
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
  PianoDownloadId,
  PianoTierId,
  PlayMode,
  RuntimeNote,
  SongSummary,
  TranscribePreset,
  TranscribeProgress,
} from './types/music';
import type {
  AchievementCert,
  AchievementEntry,
  RecordsMeta,
  RunScope,
  SegmentPlan,
  SongRecord,
} from './types/records';
import { MAX_TAKE_MS } from './types/freestyle';
import {
  loadFreestyleSettings,
  normalizeFreestyleSettings,
  saveFreestyleSettings,
  soundingPitch,
  touchVelocity,
  type FreestyleSettings,
} from './utils/freestyleSettings';
import { takeToMidi } from './utils/midiWrite';
import { TakeRecorder, takeTitle } from './utils/recording';
import {
  drawWaterfall,
  flowLaneXAndW,
  fmtTime,
  getPedalCueAt,
  laneXAndW,
  type PedalCueState,
} from './utils/waterfallRenderer';
import {
  SmartHarmonyController,
  flowPressKey,
  normalPressKey,
  type SmartHarmonyPressHandle,
} from './utils/smartHarmony';
import {
  applyPedalState,
  pausePlayback,
  resetPlaybackState,
  restartPlayback,
  resumePlayback,
  seekPlayback,
  syncPedalForPlaybackState,
  type PedalSyncEffects,
  type PlaybackResetEffects,
  type RuntimePedalEvent,
} from './utils/playbackState';
import { PianoTierController, type PianoTierView } from './utils/pianoTiers';
import { isSelectTypeahead, isTextEntryTarget } from './utils/keyboardTarget';
import { activeCaptureLane, judgeableNotes, nextChordPitches } from './utils/nextKeys';
import { ProgressTracker } from './utils/progressTracker';
import { MetronomeCursor } from './utils/metronomeCursor';
import { RunCollector, isPlayerNote, scopeForStart, type RunMeta } from './utils/runCollector';
import { cutSegments } from './utils/segments';
import { applyRun } from './utils/records';
import { ImportSelectionGuard, SongSwitchCoordinator, type SongLoadRequest } from './utils/songSwitchGuard';

const MIDI_EXTS = ['.mid', '.midi'];
const AUDIO_EXTS = ['.mp3', '.wav', '.flac', '.m4a', '.ogg', '.aac'];
const HOLD_MIN_DUR_SEC = 0.55;
/** Past this, an unplayed note can no longer be hit (follow windows are 0.30 / 0.34 s). */
const MISS_AFTER_SEC = 0.34;
/** Wait mode stops 55 ms before the next part's first note, so a part run ends just before it. */
const PART_END_EPS_SEC = 0.06;
const TIMELINE_CELLS = 48;
/** 随心弹 time counts as playing for this long after the last key press. */
const FREESTYLE_ACTIVE_MS = 10_000;
const PLAY_MS_FLUSH_MS = 60_000;
const SAVED_TOAST_MS = 4000;

interface ToastAction {
  label: string;
  run: () => void;
}

interface ToastState {
  msg: string;
  error?: boolean;
  actions?: ToastAction[];
  /** Changes per toast so the fade animation restarts. */
  key: number;
  durationMs: number;
}
const EMPTY_PLAN: SegmentPlan = { fingerprint: 'v1:0:0', segments: [] };

/** How the next run starts: set by restart / seek / part practice / timeline jumps. */
interface RunSpec {
  scope: RunScope;
  start_ms: number;
  end_ms: number;
  segment: number | null;
  /** Engine time (with preroll) at which a part run ends; null = song end. */
  endSec: number | null;
}

/** Saved 6 / 8 key choice, made active for song loading before the first load. */
function initFlowKeyCount(): FlowKeyCount {
  const count = loadFlowKeyCount();
  setActiveFlowKeyCount(count);
  return count;
}

function saveFlowSetting(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // ignore storage errors
  }
}

function formatKeyLabel(k: string): string {
  if (k === ';') return ';';
  if (k === ' ') return 'SPC';
  return k.length === 1 ? k.toUpperCase() : k.slice(0, 3).toUpperCase();
}

// Keys of the 3D album sound like the right hand: the current piano sound.
const playAlbumKey = (midi: number, velocity: number) => backend.noteOn(midi, velocity, false, 0, 0, false);
const releaseAlbumKey = (midi: number) => backend.noteOff(midi, false, 0, false);

function extOf(path: string): string {
  const idx = path.lastIndexOf('.');
  return idx >= 0 ? path.slice(idx).toLowerCase() : '';
}

interface PlaybackEngineState {
  notes: RuntimeNote[];
  pedalEvents: RuntimePedalEvent[];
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
  pressedFlowLanes: Set<number>;
  activeHoldByLane: Map<number, RuntimeNote>;
  activeHoldByPitch: Map<number, RuntimeNote>;
  flowKeyBindings: string[];
  sustainedPitches: Set<number>;
  pedalDown: boolean;
  manualPedalDown: boolean;
  beams: BeamEffect[];
  lastBeatTicked: number;
  autoPressSeq: number;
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
  const [flowKeyCount, setFlowKeyCount] = useState<FlowKeyCount>(initFlowKeyCount);
  const flowKeyCountRef = useRef<FlowKeyCount>(flowKeyCount);
  /** Key count the loaded song's lanes were mapped with; restored when a reload fails. */
  const activeFlowKeyCountRef = useRef<FlowKeyCount>(flowKeyCount);
  const applyFlowKeyCountRef = useRef<(count: FlowKeyCount) => void>(() => {});
  /** Bindings per key count: 6 keys and 8 keys are customised and stored separately. */
  const [flowKeysByCount, setFlowKeysByCount] = useState<Record<FlowKeyCount, string[]>>(() => ({
    6: loadFlowKeys(6),
    8: loadFlowKeys(8),
  }));
  const flowKeys = flowKeysByCount[flowKeyCount];
  const persistedFlowKeysRef = useRef(flowKeysByCount);
  const updateFlowKeys = useCallback((update: (prev: string[]) => string[]) => {
    setFlowKeysByCount((prev) => {
      const count = flowKeyCountRef.current;
      return { ...prev, [count]: update(prev[count]) };
    });
  }, []);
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
  const [toast, setToast] = useState<ToastState | null>(null);
  const [result, setResult] = useState<ResultView | null>(null);
  const resultOpenRef = useRef(false);
  useEffect(() => {
    resultOpenRef.current = result !== null;
  }, [result]);

  // ---- 成就卡 (achievement cards, U2) ----
  /** Owned cards: saved meta ∪ granted this session (even if that save failed, so none shows twice). */
  const [achievements, setAchievements] = useState<Record<string, AchievementEntry>>({});
  const achievementsRef = useRef<Record<string, AchievementEntry>>({});
  /** New cards of the result currently shown; `seq` ties them to that result. */
  const [resultCards, setResultCards] = useState<{ seq: number; ids: string[] }>({ seq: 0, ids: [] });
  const resultSeqRef = useRef(0);
  /** Granted cards whose save failed: they go out with every later meta save until one works. */
  const pendingCardsRef = useRef(createPendingAchievements());
  const {
    queue: unlockQueue,
    view: unlockView,
    overview: unlockOverview,
    revision: unlockRevision,
  } = useUnlockQueue();
  const albumAchievements = useMemo(
    () => albumAchievementsWithoutPending(achievements, unlockQueue),
    [achievements, unlockQueue, unlockRevision],
  );
  /** Every way out of the result page: its cards are owned already, only their show stops. */
  const closeResult = useCallback(() => {
    resultSeqRef.current += 1;
    setResult(null);
    unlockQueue.cancel('result');
  }, [unlockQueue]);
  const [albumOpen, setAlbumOpen] = useState(false);
  const albumOpenRef = useRef(false);
  albumOpenRef.current = albumOpen;
  /** records.json could not be read: cards are neither judged nor written (E7). */
  const recordsBrokenRef = useRef(false);
  const cardsToastShownRef = useRef(false);

  const [audioSettings, setAudioSettings] = useState<AudioSettings>({
    ...audio.levels,
    accomp_mode: 'band',
  });

  // ---- 随心弹 (Freestyle) ----
  const [appMode, setAppMode] = useState<AppMode>('practice');
  const appModeRef = useRef<AppMode>('practice');
  const [fsSettings, setFsSettings] = useState<FreestyleSettings>(() => loadFreestyleSettings());
  const fsSettingsRef = useRef<FreestyleSettings>(fsSettings);
  const [fsPanel, setFsPanel] = useState<FreestylePanel | null>(null);
  const fsSettingsBtnRef = useRef<HTMLButtonElement | null>(null);
  const fsWorksBtnRef = useRef<HTMLButtonElement | null>(null);
  const fsIgnoreOutsideRefs = useMemo(() => [fsSettingsBtnRef, fsWorksBtnRef], []);
  const fsViewRef = useRef<FreestyleViewHandle | null>(null);
  /** Per on-screen key: the note it started, so a release ends that note even if settings changed. */
  const fsSoundingRef = useRef<Map<number, { pitch: number; left: boolean }>>(new Map());
  const fsLastPressRef = useRef(-Infinity);
  const [fsMetroEpoch, setFsMetroEpoch] = useState(0);
  const [recPhase, setRecPhase] = useState<RecPhase>('idle');
  const recPhaseRef = useRef<RecPhase>('idle');
  // An unlock card never opens over playing, a recording or the album.
  useEffect(() => {
    unlockQueue.setBusy(playing || recPhase !== 'idle' || albumOpen, performance.now());
  }, [albumOpen, playing, recPhase, unlockQueue]);
  const [recElapsedMs, setRecElapsedMs] = useState(0);
  const [countInBeat, setCountInBeat] = useState<number | null>(null);
  const recorderRef = useRef<TakeRecorder | null>(null);
  const recStartRef = useRef(0);
  const recBpmRef = useRef(120);
  const countInTimerRef = useRef<number | null>(null);
  const [renameRequestId, setRenameRequestId] = useState<string | null>(null);
  /** Practice layout; freestyle keeps its own (21 / 36) in `fsSettings`. */
  const layoutRef = useRef<LayoutMode>('flow');
  layoutRef.current = layout;
  // play_ms counter: time since the last flush, merged into records meta every 60 s.
  const lastKeyAtRef = useRef(-Infinity);
  const playMsPendingRef = useRef(0);
  const metaChainRef = useRef<Promise<void>>(Promise.resolve());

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
  const mapElementsRef = useRef<Map<number, HTMLDivElement>>(new Map());
  /** Chord Cluster: the pitch each physical key (event.code) started. */
  const heldClusterKeysRef = useRef<Map<string, number>>(new Map());
  const judgeTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  // v0.4.0 runs and records
  const runRef = useRef<RunCollector | null>(null);
  const runSpecRef = useRef<RunSpec | null>(null);
  const nextRunRef = useRef<RunSpec | null>(null);
  const segmentPlanRef = useRef<SegmentPlan>(EMPTY_PLAN);
  const songMetaRef = useRef<RunMeta & { total_ms: number }>({
    song_id: '',
    title: '',
    source_type: 'builtin',
    bpm: 90,
    total_ms: 0,
  });
  const songsRef = useRef<SongSummary[]>([]);
  const recordsRef = useRef<Map<string, SongRecord>>(new Map());
  const recordsLoadRef = useRef<Promise<void> | null>(null);
  const recordsToastShownRef = useRef(false);
  /** Ends the current run and opens the result page (set below; the 60fps loop calls it). */
  const finishRunRef = useRef<(pause: boolean) => void>(() => {});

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
    pressedFlowLanes: new Set<number>(),
    activeHoldByLane: new Map<number, RuntimeNote>(),
    activeHoldByPitch: new Map<number, RuntimeNote>(),
    flowKeyBindings: loadFlowKeys(loadFlowKeyCount()),
    sustainedPitches: new Set<number>(),
    pedalDown: false,
    manualPedalDown: false,
    beams: [],
    lastBeatTicked: -1,
    autoPressSeq: 0,
    autoTimers: new Set<number>(),
  });

  const showToast = useCallback(
    (msg: string, error = false, actions?: ToastAction[], durationMs = 3600) => {
      setToast({ msg, error, actions, key: Date.now(), durationMs });
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      toastTimerRef.current = window.setTimeout(() => {
        setToast(null);
      }, durationMs);
    },
    [],
  );

  /**
   * Read–change–write of records meta `global`, one at a time so two updates never race.
   * Counters are best effort: a failure is swallowed by the chain and reported to the caller.
   */
  const runMetaJob = useCallback(<T,>(work: () => Promise<T>): Promise<T> => {
    const job = metaChainRef.current.then(work);
    metaChainRef.current = job.then(
      () => {},
      () => {},
    );
    return job;
  }, []);

  /** The only way records meta is written: cards an earlier save lost ride along. */
  const saveMeta = useCallback(async (meta: RecordsMeta): Promise<RecordsMeta> => {
    const saved = await backend.saveRecordsMeta(pendingCardsRef.current.mergeInto(meta));
    pendingCardsRef.current.settle(saved);
    return saved;
  }, []);

  const updateMetaGlobal = useCallback(
    (change: (global: Record<string, number>) => void) =>
      runMetaJob(async () => {
        const meta = await backend.getRecordsMeta();
        const global = { ...meta.global };
        change(global);
        await saveMeta({ ...meta, global });
      }),
    [runMetaJob, saveMeta],
  );

  /** Says once that cards are off because the records file can't be used (E7). */
  const noteCardsUnavailable = useCallback(() => {
    if (cardsToastShownRef.current) return;
    cardsToastShownRef.current = true;
    showToast(STRINGS[localeRef.current].cards.recordsUnavailable, true);
  }, [showToast]);

  /**
   * Judges the cards against the records in memory and writes every new one into records meta
   * (after any queued counter update). Returns the new ids, album order, and whether they are still
   * waiting for a save that works; no ids when records are unusable.
   */
  const grantNewCards = useCallback(
    (opts: {
      run?: ReturnType<typeof runFactsOf>;
      songId?: string;
      backfilled?: boolean;
      library?: SongSummary[];
      cert?: AchievementCert;
    }): Promise<{ ids: string[]; unsaved: boolean }> => {
      if (recordsBrokenRef.current) return Promise.resolve({ ids: [], unsaved: false });
      return runMetaJob(async () => {
        let meta;
        try {
          meta = await backend.getRecordsMeta();
        } catch {
          recordsBrokenRef.current = true;
          noteCardsUnavailable();
          return { ids: [], unsaved: false };
        }
        const { meta: next, ids } = grantCards({
          meta,
          songs: Object.fromEntries(recordsRef.current),
          library: libraryOf(opts.library ?? songsRef.current),
          run: opts.run,
          alsoOwned: Object.keys(achievementsRef.current),
          now: Math.floor(Date.now() / 1000),
          songId: opts.songId,
          cert: opts.cert,
          backfilled: opts.backfilled,
        });
        const globalChanged = Object.keys(next.global).some((k) => next.global[k] !== meta.global[k]);
        let saved = next;
        let unsaved = false;
        if (ids.length > 0 || globalChanged || pendingCardsRef.current.size > 0) {
          try {
            saved = await saveMeta(next);
          } catch {
            // Owned for this session either way; written along with the next save that works.
            unsaved = ids.length > 0;
            pendingCardsRef.current.add(ids.map((id) => [id, next.achievements[id]] as const));
            if (!recordsToastShownRef.current) {
              recordsToastShownRef.current = true;
              showToast(STRINGS[localeRef.current].toastRecordsSaveFailed, true);
            }
          }
        }
        achievementsRef.current = {
          ...saved.achievements,
          ...next.achievements,
          ...achievementsRef.current,
        };
        setAchievements(achievementsRef.current);
        return { ids, unsaved };
      });
    },
    [noteCardsUnavailable, runMetaJob, saveMeta, showToast],
  );

  /** Adds the play time counted since the last flush to `play_ms`. */
  const flushPlayMs = useCallback(() => {
    const delta = Math.round(playMsPendingRef.current);
    if (delta <= 0) return;
    playMsPendingRef.current -= delta;
    updateMetaGlobal((g) => {
      g.play_ms = (Number(g.play_ms) || 0) + delta;
    }).catch(() => {
      playMsPendingRef.current += delta;
    });
  }, [updateMetaGlobal]);

  useEffect(() => {
    const id = window.setInterval(flushPlayMs, PLAY_MS_FLUSH_MS);
    return () => window.clearInterval(id);
  }, [flushPlayMs]);

  const showJudge = useCallback((text: string) => {
    setJudgeText(text);
    if (judgeTimerRef.current !== null) {
      window.clearTimeout(judgeTimerRef.current);
    }
    judgeTimerRef.current = window.setTimeout(() => {
      setJudgeText(null);
    }, 460);
  }, []);

  const harmonyRef = useRef<SmartHarmonyController | null>(null);
  const getHarmonyController = useCallback((): SmartHarmonyController => {
    if (!harmonyRef.current) {
      harmonyRef.current = new SmartHarmonyController({
        setTimeout: (cb, delayMs) => window.setTimeout(cb, delayMs),
        clearTimeout: (id) => window.clearTimeout(id),
        noteOn: (pitch, velocity) => backend.noteOn(pitch, velocity, false, 0, 0, false),
        noteOff: (pitch) => backend.noteOff(pitch, false, 0, false),
      });
    }
    return harmonyRef.current;
  }, []);

  const songsProgressRef = useRef<Map<string, number>>(new Map());
  const progressTrackerRef = useRef<ProgressTracker | null>(null);
  const getProgressTracker = useCallback((): ProgressTracker => {
    if (!progressTrackerRef.current) {
      progressTrackerRef.current = new ProgressTracker({
        saveProgress: (id, pct) => backend.saveProgress(id, pct),
        onError: () => showToast(STRINGS[localeRef.current].toastProgressFailed, true),
        onPersisted: (id, pct) => {
          const nextPct = Math.max(songsProgressRef.current.get(id) ?? 0, pct);
          songsProgressRef.current.set(id, nextPct);
          setSongs((prev) =>
            prev.map((s) =>
              s.id === id ? { ...s, progress_pct: Math.max(s.progress_pct, nextPct) } : s,
            ),
          );
        },
      });
    }
    return progressTrackerRef.current;
  }, [showToast]);

  const metronomeCursorRef = useRef<MetronomeCursor | null>(null);
  const getMetronomeCursor = useCallback((): MetronomeCursor => {
    if (!metronomeCursorRef.current) {
      metronomeCursorRef.current = new MetronomeCursor({
        prerollSec: PREROLL_SEC,
        onBeat: (tick) => backend.playMetronome(tick.accent),
      });
    }
    return metronomeCursorRef.current;
  }, []);

  const clearAutoTimers = useCallback(() => {
    const timers = engineRef.current.autoTimers;
    timers.forEach((id) => window.clearTimeout(id));
    timers.clear();
    harmonyRef.current?.releaseAll();
  }, []);

  /** Lane geometry for a piano pitch or a Flow lane, or null before the canvas has a size. */
  const laneGeometry = useCallback((id: number, flow: boolean) => {
    const width = canvasSizeRef.current.width;
    if (width <= 0) return null;
    return flow ? flowLaneXAndW(id, width, flowKeyCountRef.current) : laneXAndW(id, width);
  }, []);

  /** Thin fixed-brightness light on the key edge; only for a press that hit its target note. */
  const spawnHitGlow = useCallback(
    (id: number, flow: boolean) => {
      const geo = laneGeometry(id, flow);
      if (!geo) return;
      engineRef.current.beams.push({ x: geo.x, w: geo.w, color: geo.color, life: 1.0, kind: 'hit' });
    },
    [laneGeometry],
  );

  /** Pressing a key again ends the afterglow its last release left behind. */
  const clearAfterglow = useCallback((key: string) => {
    const beams = engineRef.current.beams;
    for (let i = beams.length - 1; i >= 0; i--) {
      if (beams[i].kind === 'afterglow' && beams[i].key === key) beams.splice(i, 1);
    }
  }, []);

  /** A key let go while the pedal is down keeps ringing: leave a faint glow in its lane. */
  const spawnAfterglow = useCallback(
    (id: number, flow: boolean) => {
      const eng = engineRef.current;
      if (!eng.pedalDown) return;
      const geo = laneGeometry(id, flow);
      if (!geo) return;
      const key = flow ? `l${id}` : `p${id}`;
      clearAfterglow(key);
      eng.beams.push({ x: geo.x, w: geo.w, color: geo.color, life: 1.0, kind: 'afterglow', key });
    },
    [clearAfterglow, laneGeometry],
  );

  const resetCombo = useCallback(() => {
    const eng = engineRef.current;
    if (eng.combo === 0) return;
    eng.combo = 0;
    setCombo(0);
  }, []);

  /**
   * The current run, started on first use. A run starts where playback is (or where `nextRunRef`
   * says) and lasts until the song or part ends, or a seek / restart / mode change drops it.
   */
  const ensureRun = useCallback((): RunCollector | null => {
    const eng = engineRef.current;
    if (eng.mode === 'demo' || !eng.songId) return null;
    if (runRef.current) return runRef.current;
    const meta = songMetaRef.current;
    const nowMs = Math.max(0, Math.round((eng.time - PREROLL_SEC) * 1000));
    const spec: RunSpec = nextRunRef.current ?? {
      scope: scopeForStart(nowMs),
      start_ms: nowMs,
      end_ms: meta.total_ms,
      segment: null,
      endSec: null,
    };
    nextRunRef.current = null;
    runSpecRef.current = spec;
    runRef.current = new RunCollector({
      meta,
      mode: eng.mode,
      scope: spec.scope,
      start_ms: spec.start_ms,
      end_ms: spec.end_ms,
      notes: eng.notes
        .filter((n) => isPlayerNote(n, eng.layout, eng.autoAccomp))
        .map((n) => ({ id: n.id, time_ms: n.time_ms })),
    });
    return runRef.current;
  }, []);

  /** Ends the current run without a result (E2: the next one starts afresh, nothing counted twice). */
  const dropRun = useCallback(
    (next: RunSpec | null = null) => {
      for (const n of engineRef.current.notes) n.missed = false;
      runRef.current = null;
      runSpecRef.current = null;
      nextRunRef.current = next;
      resetCombo();
    },
    [resetCombo],
  );

  /** Trigger a melody note plus optional Smart Harmony voices (soft 3rd/6th or rich + octave). */
  const playWithSmartHarmony = useCallback(
    (
      pressKey: string,
      soundPitch: number,
      velocity: number,
      harmonyPitches?: number[],
      group: 'user' | 'auto' = 'user',
    ): SmartHarmonyPressHandle => {
      const eng = engineRef.current;
      return getHarmonyController().press(pressKey, {
        soundPitch,
        velocity,
        harmonyMode: eng.harmonyMode,
        harmonyPitches,
        group,
      });
    },
    [getHarmonyController],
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
    flowElementsRef.current.forEach((el, lane) => {
      el.classList.toggle('sustained', down && eng.pressedFlowLanes.has(lane));
    });
  }, []);

  const clearKeyHighlights = useCallback(() => {
    keyElementsRef.current.forEach((el) => {
      el.classList.remove('pressed', 'target', 'sustained');
    });
    flowElementsRef.current.forEach((el) => {
      el.classList.remove('pressed', 'target', 'sustained');
    });
    prevTargetPitchesRef.current.clear();
    prevTargetFlowRef.current.clear();
  }, []);

  const clearJudge = useCallback(() => {
    if (judgeTimerRef.current !== null) {
      window.clearTimeout(judgeTimerRef.current);
      judgeTimerRef.current = null;
    }
    setJudgeText(null);
  }, []);

  const getPedalSyncEffects = useCallback(
    (): PedalSyncEffects => ({
      onBackendSetPedal: (down) => backend.setPedal(down),
      onReactPedalDown: setPedalDown,
      onRefreshSustainIndicators: refreshSustainIndicators,
    }),
    [refreshSustainIndicators],
  );

  const getResetEffects = useCallback(
    (): PlaybackResetEffects => ({
      clearAutoTimers,
      harmonyController: getHarmonyController(),
      allNotesOff: () => backend.allNotesOff(),
      onBackendSetPedal: (down) => backend.setPedal(down),
      onReactPedalDown: setPedalDown,
      onRefreshSustainIndicators: refreshSustainIndicators,
      onClearKeyHighlights: clearKeyHighlights,
      onClearJudge: clearJudge,
      onResetPedalCue: () => {
        prevPedalCueRef.current = 'idle';
        setPedalCue('idle');
      },
      onSeekBeatCursor: (targetTime) => getMetronomeCursor().seekTo(targetTime),
    }),
    [
      clearAutoTimers,
      clearJudge,
      clearKeyHighlights,
      getHarmonyController,
      getMetronomeCursor,
      refreshSustainIndicators,
    ],
  );

  const setPedal = useCallback(
    (down: boolean) => {
      applyPedalState(engineRef.current, down, getPedalSyncEffects());
    },
    [getPedalSyncEffects],
  );

  const handleManualPedal = useCallback(
    (down: boolean) => {
      const eng = engineRef.current;
      const before = eng.pedalDown;
      eng.manualPedalDown = down;
      setPedal(down);
      if (eng.pedalDown !== before && recPhaseRef.current === 'rec') {
        recorderRef.current?.pedal(eng.pedalDown, performance.now());
      }
    },
    [setPedal],
  );

  const restartSong = useCallback(
    (autoPlay = false) => {
      const eng = engineRef.current;
      const cueDown =
        autoPlay && getPedalCueAt(0, eng.totalTime, eng.bpm, eng.beatsPerBar) === 'hold';
      restartPlayback(eng, autoPlay, getResetEffects(), cueDown);
      dropRun(null);
      eng.combo = 0;
      prevTimeSecRef.current = -1;
      prevSeekValRef.current = -1;
      setCombo(0);
      setPlaying(autoPlay);
      if (timeCurRef.current) timeCurRef.current.textContent = '0:00';
      if (seekRef.current) seekRef.current.value = '0';
    },
    [dropRun, getResetEffects],
  );

  const activeSongIdRef = useRef<string | null>(null);
  const activeLayoutRef = useRef<LayoutMode>('flow');
  const activeTrackRef = useRef<number | null>(null);
  const requestedSongIdRef = useRef<string | null>(null);
  const requestedTrackRef = useRef<number | null>(null);
  const applyLoadedSongRef = useRef<(loaded: LoadedSong, req: SongLoadRequest) => void>(() => {});
  const onLoadErrorRef = useRef<(err: unknown, req: SongLoadRequest) => void>(() => {});

  applyLoadedSongRef.current = (loaded: LoadedSong, req: SongLoadRequest) => {
    const eng = engineRef.current;
    resetPlaybackState(eng, getResetEffects(), { clearAllNotesHold: true });

    // Lanes were mapped for the active key count; clamp anything missing or out of range.
    const flowCount = getActiveFlowKeyCount();
    const runtimeNotes: RuntimeNote[] = loaded.timeline.notes
      .map((n) => {
        const dur = Math.max(0.08, n.duration_ms / 1000);
        return {
          ...n,
          flow_lane: req.layout === 'flow' ? clampFlowLane(n.flow_lane, flowCount) : n.flow_lane,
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

    eng.notes = runtimeNotes;
    dropRun(null);
    closeResult();
    unlockQueue.cancel(); // cards still waiting are owned already; only their show is dropped
    segmentPlanRef.current = cutSegments({
      note_times_ms: loaded.timeline.notes
        .filter((n) => n.role === 'melody' && !n.is_drum)
        .map((n) => n.time_ms),
      total_ms: loaded.timeline.total_ms,
      beat_events: loaded.timeline.beat_events,
    });
    songMetaRef.current = {
      song_id: loaded.id,
      title: loaded.title,
      source_type: songsRef.current.find((s) => s.id === loaded.id)?.source_type ?? 'builtin',
      bpm: loaded.timeline.bpm || 90,
      total_ms: loaded.timeline.total_ms,
    };
    eng.pedalEvents = (loaded.timeline.pedal_events ?? []).map((ev) => ({
      time: PREROLL_SEC + ev.time_ms / 1000,
      down: ev.down,
      fired: false,
    }));
    eng.totalTime = totalSec;
    eng.bpm = loaded.timeline.bpm || 90;
    eng.beatsPerBar = loaded.timeline.beats_per_bar || 4;
    getMetronomeCursor().setEvents(
      loaded.timeline.beat_events,
      { bpm: eng.bpm, beatsPerBar: eng.beatsPerBar },
      PREROLL_SEC,
    );
    eng.scaleTonic = loaded.timeline.scale_tonic ?? 0;
    eng.scaleIsMinor = loaded.timeline.scale_is_minor ?? false;
    eng.songId = loaded.id;
    eng.layout = req.layout;
    eng.time = 0;
    eng.combo = 0;
    eng.lastBeatTicked = -1;
    eng.lastMelodyPitch = null;
    const existingProgress = songsProgressRef.current.get(loaded.id) ?? 0;
    getProgressTracker().seedSongProgress(loaded.id, existingProgress);
    eng.playing = req.autoPlay;
    syncPedalForPlaybackState(eng, getPedalSyncEffects(), false);

    activeSongIdRef.current = loaded.id;
    activeLayoutRef.current = req.layout;
    activeFlowKeyCountRef.current = flowCount;
    activeTrackRef.current = req.track;
    requestedSongIdRef.current = loaded.id;
    requestedTrackRef.current = req.track;
    prevTimeSecRef.current = -1;
    prevSeekValRef.current = -1;
    setLayout(req.layout);
    setSelectedTrack(req.track);
    setLoadedSong(loaded);
    setCombo(0);
    setPlaying(req.autoPlay);
    if (timeCurRef.current) timeCurRef.current.textContent = '0:00';
    if (seekRef.current) seekRef.current.value = '0';
  };

  onLoadErrorRef.current = (err: unknown) => {
    requestedSongIdRef.current = activeSongIdRef.current;
    requestedTrackRef.current = activeTrackRef.current;
    setSelectedTrack(activeTrackRef.current);
    if (activeSongIdRef.current !== null) {
      releaseAllUserKeys();
      setCapturingFlowLane(null);
      engineRef.current.layout = activeLayoutRef.current;
      setLayout(activeLayoutRef.current);
      applyFlowKeyCountRef.current(activeFlowKeyCountRef.current);
      prevTargetPitchesRef.current.clear();
      prevTargetFlowRef.current.clear();
    }
    showToast(
      STRINGS[localeRef.current].toastLoadFailed(
        err instanceof Error ? err.message : String(err),
      ),
      true,
    );
  };

  const songSwitchRef = useRef<SongSwitchCoordinator<LoadedSong> | null>(null);
  const getSongSwitchCoordinator = useCallback((): SongSwitchCoordinator<LoadedSong> => {
    if (!songSwitchRef.current) {
      songSwitchRef.current = new SongSwitchCoordinator<LoadedSong>({
        loadSong: (id, nextLayout, trackIdx) => backend.loadSong(id, nextLayout, trackIdx),
        applyLoadedSong: (loaded, req) => applyLoadedSongRef.current(loaded, req),
        onError: (err, req) => onLoadErrorRef.current(err, req),
      });
    }
    return songSwitchRef.current;
  }, []);

  const loadSongById = useCallback(
    async (
      id: string,
      nextLayout: LayoutMode,
      trackIdx: number | null,
      autoPlay = false,
    ): Promise<boolean> => {
      requestedSongIdRef.current = id;
      requestedTrackRef.current = trackIdx;
      return getSongSwitchCoordinator().load({
        id,
        layout: nextLayout,
        track: trackIdx,
        autoPlay,
      });
    },
    [getSongSwitchCoordinator],
  );

  const refreshSongList = useCallback(async (): Promise<SongSummary[]> => {
    try {
      const list = await backend.listSongs();
      const tracker = getProgressTracker();
      const nextMap = new Map<string, number>();
      const mergedList = list.map((song) => {
        const mergedPct = Math.max(
          song.progress_pct || 0,
          tracker.getConfirmedProgress(song.id),
        );
        tracker.seedSongProgress(song.id, mergedPct);
        const confirmed = tracker.getConfirmedProgress(song.id);
        nextMap.set(song.id, confirmed);
        return confirmed > song.progress_pct ? { ...song, progress_pct: confirmed } : song;
      });
      songsProgressRef.current = nextMap;
      setSongs(mergedList);
      return mergedList;
    } catch (err) {
      showToast(
        STRINGS[localeRef.current].toastListFailed(
          err instanceof Error ? err.message : String(err),
        ),
        true,
      );
      return [];
    }
  }, [getProgressTracker, showToast]);

  // Sync reactive UI toggles into engineRef for zero-overhead 60fps loop reads
  useEffect(() => {
    engineRef.current.mode = mode;
  }, [mode]);

  useEffect(() => {
    engineRef.current.layout = appMode === 'freestyle' ? fsSettings.layout : layout;
  }, [appMode, fsSettings.layout, layout]);

  useEffect(() => {
    engineRef.current.harmonyMode = harmonyMode;
  }, [harmonyMode]);

  useEffect(() => {
    engineRef.current.flowKeyBindings = flowKeys;
  }, [flowKeys]);

  // Write only the bindings that changed; the 8-key list keeps its old storage key and format.
  useEffect(() => {
    for (const count of [6, 8] as const) {
      if (flowKeysByCount[count] === persistedFlowKeysRef.current[count]) continue;
      saveFlowSetting(flowKeysStorageKey(count), JSON.stringify(flowKeysByCount[count]));
    }
    persistedFlowKeysRef.current = flowKeysByCount;
  }, [flowKeysByCount]);

  useEffect(() => {
    engineRef.current.ergoOverlap = ergoOverlap;
  }, [ergoOverlap]);

  useEffect(() => {
    const eng = engineRef.current;
    if (eng.autoAccomp === autoAccomp) return;
    eng.autoAccomp = autoAccomp;
    // The notes the player is asked for just changed: count afresh from here.
    if (runRef.current) dropRun(null);
  }, [autoAccomp, dropRun]);

  useEffect(() => {
    engineRef.current.showAccompBars = showAccompBars;
  }, [showAccompBars]);

  useEffect(() => {
    engineRef.current.forgivingWait = forgivingWait;
  }, [forgivingWait]);

  useEffect(() => {
    const eng = engineRef.current;
    eng.autoPedal = autoPedal;
    const cueDown =
      eng.playing && getPedalCueAt(eng.time, eng.totalTime, eng.bpm, eng.beatsPerBar) === 'hold';
    syncPedalForPlaybackState(eng, getPedalSyncEffects(), cueDown);
  }, [autoPedal, getPedalSyncEffects]);

  useEffect(() => {
    engineRef.current.metronome = metronome;
  }, [metronome]);

  useEffect(() => {
    engineRef.current.speed = speed;
  }, [speed]);

  useEffect(() => {
    engineRef.current.lookahead = lookahead;
  }, [lookahead]);

  const importSelection = useRef(new ImportSelectionGuard());

  // Initial load: audio settings, audio status, song list, first song
  useEffect(() => {
    backend.updateAudioSettings(audioSettings);

    recordsLoadRef.current = backend
      .getSongRecords()
      .then(async (all) => {
        for (const [id, rec] of Object.entries(all)) recordsRef.current.set(id, rec);
        // A damaged records file was set aside: say so once, quietly.
        const notice = await backend.takeRecordsNotice().catch(() => null);
        if (notice === 'unreadable') {
          // Records could not be read at all: cards stay off this session (E7).
          recordsBrokenRef.current = true;
          noteCardsUnavailable();
        } else if (notice) {
          showToast(STRINGS[localeRef.current].toastRecordsReset);
        }
      })
      .catch(() => {
        // Playing still works; the backend refuses to overwrite a file it could not read.
        // Cards are off for this session (E7): neither judged nor written.
        recordsBrokenRef.current = true;
        recordsToastShownRef.current = true;
        noteCardsUnavailable();
      });

    const listLoad = refreshSongList();
    void (async () => {
      const list = await listLoad;
      if (list.length > 0 && !requestedSongIdRef.current) {
        await loadSongById(list[0].id, engineRef.current.layout, null, false);
      }
    })();

    // C4 backfill: cards the existing records already earn, once, without flipping.
    void (async () => {
      await recordsLoadRef.current;
      const list = await listLoad;
      const { ids } = await grantNewCards({ backfilled: true, library: list }).catch(() => ({
        ids: [] as string[],
      }));
      if (ids.length > 0) showToast(STRINGS[localeRef.current].cards.backfilled(ids.length));
    })();
    return () => {
      importSelection.current.invalidate();
      songSwitchRef.current?.invalidate();
      progressTrackerRef.current?.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [pianoTiers, setPianoTiers] = useState<PianoTierView>({
    state: null,
    paused: null,
    failed: false,
  });
  const pianoTierRef = useRef<PianoTierController | null>(null);
  useEffect(() => {
    const controller = new PianoTierController(
      {
        get: backend.getPianoTiers,
        set: backend.setPianoTier,
        download: backend.downloadPianoTier,
        cancelDownload: backend.cancelPianoDownload,
        listen: backend.onPianoTiersChanged,
      },
      setPianoTiers,
    );
    pianoTierRef.current = controller;
    void controller.start();
    // Coming back from the file manager: a sound file may have just been added.
    const onFocus = () => void controller.start();
    window.addEventListener('focus', onFocus);
    return () => {
      window.removeEventListener('focus', onFocus);
      controller.dispose();
    };
  }, []);

  const handleSelectPianoTier = (id: PianoTierId) => {
    pianoTierRef.current?.select(id).catch((err: unknown) => {
      showToast(t.toastTierFailed(err instanceof Error ? err.message : String(err)), true);
    });
  };

  const handleDownloadPianoTier = (id: PianoDownloadId) => {
    pianoTierRef.current?.download(id).catch((err: unknown) => {
      showToast(t.toastTierDownloadFailed(err instanceof Error ? err.message : String(err)), true);
    });
  };

  const handleCancelPianoDownload = () => {
    pianoTierRef.current?.cancelDownload().catch((err: unknown) => {
      showToast(t.toastTierCancelFailed(err instanceof Error ? err.message : String(err)), true);
    });
  };

  const handleRetryPianoTiers = async () => {
    await pianoTierRef.current?.start();
  };

  // The footer names the piano in use, so re-read it after every switch.
  const activePiano = pianoTiers.state?.active;
  useEffect(() => {
    let stale = false;
    void backend.getAudioStatus().then((status) => {
      if (!stale) setAudioStatus(status);
    });
    return () => {
      stale = true;
    };
  }, [activePiano]);

  // File import helper (shared by button pickers and drag-and-drop)
  const handlePathsImport = useCallback(
    async (paths: string[], activePreset: TranscribePreset) => {
      // Reserve the entire batch before any await. A later manual choice wins over every file.
      const jobs = paths.map(path => {
        const ext = extOf(path);
        const supported = MIDI_EXTS.includes(ext) || AUDIO_EXTS.includes(ext);
        return { path, jobId: supported ? importSelection.current.begin() : '' };
      });
      for (const { path, jobId } of jobs) {
        const ext = extOf(path);
        if (MIDI_EXTS.includes(ext)) {
          try {
            const added = await backend.importMidiFile(path);
            const applied = await importSelection.current.finish(jobId, refreshSongList, () =>
              loadSongById(added.id, engineRef.current.layout, null, false),
            );
            if (applied) showToast(STRINGS[localeRef.current].toastImportedMidi(added.title));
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
            setTranscribing({ job_id: jobId, title: name, progress: 0.05 });
            await backend.startTranscription(path, activePreset, jobId);
          } catch (err) {
            setTranscribing(prev => prev?.job_id === jobId ? null : prev);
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
        setTranscribing(prev => prev?.job_id === payload.job_id ? payload : prev);
      });
      unlistenDone = await backend.onTranscribeDone((payload) => {
        setTranscribing(prev => prev?.job_id === payload.job_id ? null : prev);
        if (payload.ok && payload.song) {
          const song = payload.song;
          void importSelection.current.finish(payload.job_id, refreshSongList, () =>
            loadSongById(song.id, engineRef.current.layout, null, false),
          ).then(applied => {
            if (applied) showToast(STRINGS[localeRef.current].toastTranscribeDone(song.title));
          });
        } else if (importSelection.current.isLatest(payload.job_id)) {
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
    return judgeableNotes(eng.notes, eng);
  }, []);

  /** 随心弹 key press: sound (transpose, octave, touch, split voice), record, leave a trace. */
  const freestylePress = useCallback((keyPitch: number) => {
    const s = fsSettingsRef.current;
    const eng = engineRef.current;
    const now = performance.now();
    const pitch = soundingPitch(keyPitch, s);
    const velocity = touchVelocity(s.touch, {
      held: eng.pressedPitches.size,
      pitch,
      sinceLastMs: now - fsLastPressRef.current,
      rand: Math.random(),
    });
    fsLastPressRef.current = now;
    lastKeyAtRef.current = now;
    const left = s.split && keyPitch < s.splitPoint;
    const channel = left ? 1 : 0;
    const program = left ? s.leftProgram : 0;
    const prev = fsSoundingRef.current.get(keyPitch);
    if (prev) backend.noteOff(prev.pitch, prev.left, prev.left ? 1 : 0, false);
    fsSoundingRef.current.set(keyPitch, { pitch, left });
    if (left) backend.noteOn(pitch, velocity, true, 1, program, false);
    else backend.noteOn(pitch, velocity, false, 0, 0, false);
    // Count-in presses are not part of the take (recorder only exists in 'rec').
    if (recPhaseRef.current === 'rec') {
      recorderRef.current?.noteOn(pitch, velocity, channel, program, now);
    }
    fsViewRef.current?.spawn(keyPitch, velocity);
  }, []);

  const freestyleRelease = useCallback((keyPitch: number) => {
    const held = fsSoundingRef.current.get(keyPitch);
    if (!held) return;
    fsSoundingRef.current.delete(keyPitch);
    const channel = held.left ? 1 : 0;
    backend.noteOff(held.pitch, held.left, channel, false);
    if (recPhaseRef.current === 'rec') {
      recorderRef.current?.noteOff(held.pitch, channel, performance.now());
    }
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
      clearAfterglow(`p${pitch}`);

      if (appModeRef.current === 'freestyle') {
        unlockQueue.touch(performance.now());
        freestylePress(pitch);
        return;
      }

      let matchedNote: RuntimeNote | null = null;
      if (eng.mode === 'wait') {
        const waiting = getWaitingNotes();
        const match = waiting.find(
          (n) => effectivePitch(n.pitch, eng.layout) === pitch && !n.hit,
        );
        const run = waiting.length > 0 ? ensureRun() : null;
        if (match) {
          matchedNote = match;
          match.hit = true;
          eng.combo++;
          eng.playing = true;
          setPlaying(true);
          setCombo(eng.combo);
          run?.hit(match.id, eng.speed);
          run?.combo(eng.combo);
        } else if (waiting.length > 0) {
          // A wrong key stays quiet: no light, no text, no sound cue.
          resetCombo();
          run?.wrongKey(waiting.map((n) => n.id));
          if (eng.forgivingWait) {
            waiting[0].hit = true;
            run?.assist(waiting[0].id, eng.speed);
            eng.playing = true;
            setPlaying(true);
          }
        }
      } else if (eng.mode === 'follow' && eng.playing) {
        let best: RuntimeNote | null = null;
        let bestDiff = Infinity;
        for (const n of judgeableNotes(eng.notes, eng)) {
          if (effectivePitch(n.pitch, eng.layout) !== pitch) continue;
          const diff = Math.abs(n.time - eng.time);
          if (diff < bestDiff) {
            bestDiff = diff;
            best = n;
          }
        }
        const run = ensureRun();
        if (best) {
          matchedNote = best;
          best.hit = true;
          eng.combo++;
          setCombo(eng.combo);
          run?.hit(best.id, eng.speed, bestDiff * 1000);
          run?.combo(eng.combo);
          if (best.isHold) {
            best.holdState = 'holding';
            best.holdProgress = 0;
            eng.activeHoldByPitch.set(pitch, best);
          } else {
            showJudge(bestDiff < 0.12 ? 'PERFECT' : 'GOOD');
          }
        } else {
          resetCombo();
          run?.wrongKey(judgeableNotes(eng.notes, eng).map((n) => n.id));
        }
      }
      if (matchedNote) spawnHitGlow(pitch, false);

      playWithSmartHarmony(
        normalPressKey(pitch),
        matchedNote?.sound_pitch ?? pitch,
        matchedNote?.velocity ?? 108,
        matchedNote?.harmony_pitches,
        'user',
      );
    },
    [
      clearAfterglow,
      ensureRun,
      freestylePress,
      getWaitingNotes,
      playWithSmartHarmony,
      resetCombo,
      showJudge,
      spawnHitGlow,
    ],
  );

  const releaseKeyPress = useCallback(
    (
      pressKey: string,
      pressedSet: Set<number>,
      id: number,
      heldMap: Map<number, RuntimeNote>,
      el?: HTMLDivElement,
    ) => {
      pressedSet.delete(id);
      const heldNote = heldMap.get(id);
      if (heldNote) {
        heldMap.delete(id);
        if (heldNote.holdState === 'holding') {
          if ((heldNote.holdProgress ?? 0) < 0.65) {
            heldNote.holdState = 'short';
            runRef.current?.holdShort(heldNote.id);
            showJudge(STRINGS[localeRef.current].judgeHoldShort);
          } else {
            heldNote.holdState = 'completed';
            showJudge('PERFECT');
          }
        }
      }
      getHarmonyController().release(pressKey);
      el?.classList.remove('pressed');
    },
    [getHarmonyController, showJudge],
  );

  const triggerUserRelease = useCallback(
    (pitch: number) => {
      const eng = engineRef.current;
      const wasPressed = eng.pressedPitches.has(pitch);
      const freestyle = appModeRef.current === 'freestyle';
      if (freestyle) freestyleRelease(pitch);
      releaseKeyPress(
        normalPressKey(pitch),
        eng.pressedPitches,
        pitch,
        eng.activeHoldByPitch,
        keyElementsRef.current.get(pitch),
      );
      if (wasPressed && !freestyle) spawnAfterglow(pitch, false);
    },
    [freestyleRelease, releaseKeyPress, spawnAfterglow],
  );

  /** 8-key Home-Row Flow Mode press: plays 100% authentic original 88-key pitch + Smart Harmony! */
  const triggerFlowPress = useCallback(
    (lane: number) => {
      const eng = engineRef.current;
      if (eng.pressedFlowLanes.has(lane)) return;
      eng.pressedFlowLanes.add(lane);
      flowElementsRef.current.get(lane)?.classList.add('pressed');
      if (eng.pedalDown) {
        flowElementsRef.current.get(lane)?.classList.add('sustained');
      }
      clearAfterglow(`l${lane}`);

      let targetNote: RuntimeNote | null = null;
      let hitTarget = false;
      if (eng.mode === 'wait') {
        const waiting = getWaitingNotes();
        const match = waiting.find((n) => (n.flow_lane ?? 3) === lane && !n.hit);
        const run = waiting.length > 0 ? ensureRun() : null;
        if (match) {
          targetNote = match;
          hitTarget = true;
          match.hit = true;
          eng.combo++;
          eng.playing = true;
          setPlaying(true);
          setCombo(eng.combo);
          run?.hit(match.id, eng.speed);
          run?.combo(eng.combo);
        } else if (waiting.length > 0) {
          // A wrong key stays quiet: no light, no text, no sound cue.
          resetCombo();
          run?.wrongKey(waiting.map((n) => n.id));
          if (eng.forgivingWait) {
            // In forgiving flow mode, play the intended original note so the song stays harmonious!
            targetNote = waiting[0];
            waiting[0].hit = true;
            run?.assist(waiting[0].id, eng.speed);
            eng.playing = true;
            setPlaying(true);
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
        const run = ensureRun();
        if (best) {
          targetNote = best;
          hitTarget = true;
          best.hit = true;
          eng.combo++;
          setCombo(eng.combo);
          run?.hit(best.id, eng.speed, bestDiff * 1000);
          run?.combo(eng.combo);
          if (best.isHold) {
            best.holdState = 'holding';
            best.holdProgress = 0;
            eng.activeHoldByLane.set(lane, best);
          } else {
            showJudge(bestDiff < 0.13 ? 'PERFECT' : 'GOOD');
          }
        } else {
          resetCombo();
          run?.wrongKey(judgeableNotes(eng.notes, eng).map((n) => n.id));
        }
      }
      if (hitTarget) spawnHitGlow(lane, true);

      const soundPitch =
        targetNote?.sound_pitch ??
        flowFreePitch(lane, eng.scaleTonic, eng.scaleIsMinor, flowKeyCountRef.current);
      const vel = targetNote?.velocity ?? 104;
      playWithSmartHarmony(flowPressKey(lane), soundPitch, vel, targetNote?.harmony_pitches, 'user');
    },
    [
      clearAfterglow,
      ensureRun,
      getWaitingNotes,
      playWithSmartHarmony,
      resetCombo,
      showJudge,
      spawnHitGlow,
    ],
  );

  const triggerFlowRelease = useCallback(
    (lane: number) => {
      const eng = engineRef.current;
      const wasPressed = eng.pressedFlowLanes.has(lane);
      releaseKeyPress(
        flowPressKey(lane),
        eng.pressedFlowLanes,
        lane,
        eng.activeHoldByLane,
        flowElementsRef.current.get(lane),
      );
      if (wasPressed) spawnAfterglow(lane, true);
    },
    [releaseKeyPress, spawnAfterglow],
  );

  /** Lets go of everything the user holds: focus loss and layout changes get no keyup. */
  const releaseAllUserKeys = useCallback(() => {
    const eng = engineRef.current;
    heldClusterKeysRef.current.clear();
    [...eng.pressedPitches].forEach((p) => triggerUserRelease(p));
    [...eng.pressedFlowLanes].forEach((l) => triggerFlowRelease(l));
    getHarmonyController().releaseAll('user');
  }, [getHarmonyController, triggerFlowRelease, triggerUserRelease]);

  const isFlowLanePressed = useCallback((lane: number) => {
    return engineRef.current.pressedFlowLanes.has(lane);
  }, []);

  const isPitchPressed = useCallback((pitch: number) => {
    return engineRef.current.pressedPitches.has(pitch);
  }, []);

  // Keyboard event bindings
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // The album handles its own keys (Esc); nothing reaches the piano.
      if (albumOpenRef.current) return;
      // This Esc just closed the album: it must not close the result page under it as well.
      if (e.key === 'Escape' && e.defaultPrevented) return;
      if (resultOpenRef.current) {
        // The result page takes the keyboard: Esc closes it, nothing reaches the piano.
        if (e.key === 'Escape') {
          e.preventDefault();
          closeResult();
        }
        return;
      }
      if (isTextEntryTarget(e.target)) return;
      // Before the repeat check: a held key must not reach the dropdown either.
      if (isSelectTypeahead(e)) e.preventDefault();
      const clusterPitch =
        engineRef.current.layout === 'cluster' ? clusterPitchForKey(e) : null;
      if (clusterPitch !== null) e.preventDefault();
      if (e.repeat) return;

      const freestyle = appModeRef.current === 'freestyle';
      if (e.code === 'Space') {
        e.preventDefault();
        if (freestyle && fsSettingsRef.current.pedalMode === 'toggle') {
          handleManualPedal(!engineRef.current.manualPedalDown);
        } else {
          handleManualPedal(true);
        }
        return;
      }
      if (e.code === 'F5') {
        e.preventDefault();
        if (!freestyle) restartSong(true);
        return;
      }

      const k = e.key.toLowerCase();
      const eng = engineRef.current;

      // Custom keybinding capture for Flow 8-key slots
      const capLane = activeCaptureLane(capturingFlowLaneRef.current, eng.layout);
      if (capLane !== null) {
        e.preventDefault();
        if (e.key === 'Escape') {
          setCapturingFlowLane(null);
          return;
        }
        if (k.length === 1 && k !== ' ') {
          updateFlowKeys((prev) => {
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

      if (eng.layout === 'cluster') {
        // macOS sends no keyup for keys released while Cmd is down.
        if (e.key === 'Meta') releaseAllUserKeys();
        const onSelect = (e.target as HTMLElement | null)?.tagName === 'SELECT';
        if (clusterPitch !== null && !onSelect) {
          heldClusterKeysRef.current.set(e.code, clusterPitch);
          triggerUserPress(clusterPitch);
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
        const toggle =
          appModeRef.current === 'freestyle' && fsSettingsRef.current.pedalMode === 'toggle';
        if (!toggle) handleManualPedal(false);
        return;
      }
      const heldPitch = heldClusterKeysRef.current.get(e.code);
      if (heldPitch !== undefined) {
        heldClusterKeysRef.current.delete(e.code);
        triggerUserRelease(heldPitch);
        return;
      }
      if (engineRef.current.layout === 'cluster') return;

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
      handleManualPedal(false);
      releaseAllUserKeys();
    };

    // A dropdown keeps focus after a choice, which would leave the cluster keys silent.
    const onChange = (e: Event) => {
      if (engineRef.current.layout === 'cluster' && e.target instanceof HTMLSelectElement) {
        e.target.blur();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    window.addEventListener('change', onChange);
    return () => {
      window.removeEventListener('change', onChange);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [
    closeResult,
    handleManualPedal,
    releaseAllUserKeys,
    restartSong,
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

  const scheduleAutoPlayedNote = useCallback(
    (n: RuntimeNote, durationSec: number) => {
      const eng = engineRef.current;
      n.autoPlayed = true;
      const visualPitch = effectivePitch(n.pitch, eng.layout);
      const soundPitch = n.sound_pitch ?? visualPitch;
      const isAcc = n.role === 'accompaniment';
      const rawVel = n.velocity > 0 ? n.velocity : isAcc ? 72 : 96;
      const vel =
        rawVel <= 1.0 ? Math.round(rawVel * 127) : Math.min(127, Math.max(12, rawVel));

      let melodyPress: SmartHarmonyPressHandle | null = null;
      if (isAcc) {
        backend.noteOn(soundPitch, vel, true, n.channel, n.program, n.is_drum);
      } else {
        eng.autoPressSeq += 1;
        melodyPress = playWithSmartHarmony(
          `auto:${eng.autoPressSeq}`,
          soundPitch,
          vel,
          n.harmony_pitches,
          'auto',
        );
      }

      const flowLane = n.flow_lane ?? 3;
      const keyEl = !n.is_drum
        ? eng.layout === 'flow'
          ? flowElementsRef.current.get(flowLane)
          : keyElementsRef.current.get(visualPitch)
        : undefined;
      if (keyEl && !isAcc) {
        keyEl.classList.add('pressed');
      }

      const releaseMs = Math.max(95, (durationSec / eng.speed) * 1000 * 0.94);
      const timerId = window.setTimeout(() => {
        eng.autoTimers.delete(timerId);
        if (isAcc) {
          backend.noteOff(soundPitch, true, n.channel, n.is_drum);
        } else {
          melodyPress?.release();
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
    },
    [playWithSmartHarmony],
  );

  const triggerSpanningDemoNotes = useCallback(
    (spanningNotes: RuntimeNote[]) => {
      const eng = engineRef.current;
      for (const n of spanningNotes) {
        const remainingDur = Math.max(0.08, n.time + n.dur - eng.time);
        scheduleAutoPlayedNote(n, remainingDur);
      }
    },
    [scheduleAutoPlayedNote],
  );

  // 60fps Master Animation & Playback Loop
  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();

    const loop = (ts: number) => {
      const dt = Math.min(0.05, (ts - lastTs) / 1000);
      lastTs = ts;
      const eng = engineRef.current;

      if (appModeRef.current === 'freestyle') {
        // No waterfall, targets or judging in 随心弹; only the play-time counter.
        if (ts - lastKeyAtRef.current < FREESTYLE_ACTIVE_MS) playMsPendingRef.current += dt * 1000;
        rafId = window.requestAnimationFrame(loop);
        return;
      }
      if (eng.playing && eng.mode !== 'demo') playMsPendingRef.current += dt * 1000;

      if (eng.playing) {
        let blocked = false;
        const waitingNow = eng.mode === 'wait' ? getWaitingNotes() : [];
        if (waitingNow.length > 0) {
          blocked = true;
        }
        const run = ensureRun();
        if (run) {
          // Hesitation is timed on running playback only; a pause stops this loop branch.
          run.advance(dt * 1000);
          if (waitingNow.length > 0) run.markWaiting(waitingNow.map((n) => n.id));
        }

        if (!blocked) {
          const prevTime = eng.time;
          eng.time += dt * eng.speed;

          // Metronome (driven by score-time mapper beat events)
          getMetronomeCursor().advanceTo(eng.time, eng.metronome);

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
              scheduleAutoPlayedNote(n, n.dur);
            }
          }

          // A note that slid past its hit window unplayed ends the combo, silently.
          if (eng.mode === 'follow') {
            const lo = prevTime - MISS_AFTER_SEC;
            const hi = eng.time - MISS_AFTER_SEC;
            let missed = false;
            for (const n of eng.notes) {
              if (n.time > hi) break;
              if (n.time <= lo || n.hit || n.missed || n.is_drum) continue;
              if (isPlayerNote(n, eng.layout, eng.autoAccomp)) {
                // Mark it handled on the note itself, so no later frame counts it again.
                n.missed = true;
                missed = true;
                run?.missed(n.id, eng.speed);
              }
            }
            if (missed) resetCombo();
          }

          // Periodic progress saving (10% milestones and once at 100% completion)
          if (eng.songId && eng.totalTime > 0 && eng.mode !== 'demo') {
            getProgressTracker().reportPlaybackTime(eng.songId, eng.time, eng.totalTime);
          }

          const partEnd = runSpecRef.current?.endSec ?? null;
          if (run && partEnd !== null && eng.time >= partEnd) {
            finishRunRef.current(true);
          } else if (eng.time >= eng.totalTime) {
            eng.playing = false;
            setPlaying(false);
            finishRunRef.current(false);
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
      if (eng.layout === 'cluster') {
        syncKeyboardMap(
          mapElementsRef.current,
          keyElementsRef.current,
          nextChordPitches(eng.notes, eng),
          new Set(judgeableNotes(eng.notes, eng).map((n) => n.pitch)),
        );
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
  }, [
    clearAutoTimers,
    ensureRun,
    getMetronomeCursor,
    getProgressTracker,
    getWaitingNotes,
    resetCombo,
    scheduleAutoPlayedNote,
  ]);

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
    const eng = engineRef.current;
    const prevMode = eng.mode;
    setMode(nextMode);
    eng.mode = nextMode;
    if (nextMode !== prevMode) dropRun(null);
    if (nextMode === 'demo') {
      restartSong(true);
    } else if (prevMode === 'demo') {
      pausePlayback(eng, getResetEffects());
      setPlaying(false);
      syncPedalForPlaybackState(eng, getPedalSyncEffects(), false);
    }
  };

  const handleTogglePlay = () => {
    const eng = engineRef.current;
    if (eng.time >= eng.totalTime - 0.1) {
      restartSong(true);
    } else if (eng.playing) {
      pausePlayback(eng, getResetEffects());
      setPlaying(false);
    } else {
      const cueDown =
        getPedalCueAt(eng.time, eng.totalTime, eng.bpm, eng.beatsPerBar) === 'hold';
      const spanningNotes = resumePlayback(eng, getPedalSyncEffects(), cueDown);
      setPlaying(true);
      triggerSpanningDemoNotes(spanningNotes);
    }
  };

  const handleSeek = (ratio: number) => {
    const eng = engineRef.current;
    const clampedRatio = Math.max(0, Math.min(1, ratio));
    const targetTime = clampedRatio * eng.totalTime;
    const cueDown =
      eng.playing &&
      getPedalCueAt(targetTime, eng.totalTime, eng.bpm, eng.beatsPerBar) === 'hold';
    const spanningNotes = seekPlayback(eng, targetTime, getResetEffects(), cueDown);
    const startMs = Math.max(0, Math.round((eng.time - PREROLL_SEC) * 1000));
    dropRun({
      scope: scopeForStart(startMs),
      start_ms: startMs,
      end_ms: songMetaRef.current.total_ms,
      segment: null,
      endSec: null,
    });
    prevTimeSecRef.current = -1;
    prevSeekValRef.current = -1;
    if (timeCurRef.current) timeCurRef.current.textContent = fmtTime(eng.time);
    if (seekRef.current) {
      seekRef.current.value = String(
        Math.min(1000, Math.max(0, Math.round(clampedRatio * 1000))),
      );
    }
    triggerSpanningDemoNotes(spanningNotes);
  };

  finishRunRef.current = (pause: boolean) => {
    const eng = engineRef.current;
    const run = runRef.current;
    const spec = runSpecRef.current;
    runRef.current = null;
    runSpecRef.current = null;
    nextRunRef.current = null;
    if (pause) {
      pausePlayback(eng, getResetEffects());
      setPlaying(false);
    }
    if (!run || eng.mode === 'demo') return;
    const report = run.finish();
    if (!report) return; // E3: nothing to play in this run
    updateMetaGlobal((g) => {
      g.best_combo_any = Math.max(Number(g.best_combo_any) || 0, report.max_combo);
      if (report.scope === 'segment') g.segment_runs = (Number(g.segment_runs) || 0) + 1;
    }).catch(() => {});
    flushPlayMs();
    const plan = segmentPlanRef.current;
    const totalMs = songMetaRef.current.total_ms;
    void (async () => {
      await recordsLoadRef.current;
      if (engineRef.current.songId !== report.song_id) return;
      const before = recordsRef.current.get(report.song_id) ?? null;
      const now = Math.floor(Date.now() / 1000);
      const { record, outcome } = applyRun(before, report, plan, totalMs, now);
      // Keep it in memory either way, so the next run compares against this one (R2).
      recordsRef.current.set(report.song_id, record);
      const seq = ++resultSeqRef.current;
      const shownAt = performance.now();
      setResultCards({ seq, ids: [] });
      setResult({
        title: report.title,
        outcome,
        record,
        segment: spec?.segment ?? null,
        total_ms: totalMs,
      });
      try {
        const saved = await backend.saveSongRecord(report.song_id, record);
        recordsRef.current.set(report.song_id, saved);
      } catch {
        if (!recordsToastShownRef.current) {
          recordsToastShownRef.current = true;
          showToast(STRINGS[localeRef.current].toastRecordsSaveFailed, true);
        }
      }
      // This run's new cards; never one already owned (R5). They are saved (or queued for the
      // next save) before anything is shown, so leaving early only skips the show.
      const facts = runFactsOf(report, plan, outcome, new Date());
      const { ids, unsaved } = await grantNewCards({
        run: facts,
        songId: report.song_id,
        cert: { song_title: report.title, score: outcome.score, stars: outcome.stars },
      }).catch(() => ({ ids: [] as string[], unsaved: false }));
      if (ids.length === 0 || resultSeqRef.current !== seq) return;
      setResultCards({ seq, ids });
      unlockQueue.enqueue(ids, {
        source: 'result',
        now: performance.now(),
        since: shownAt,
        unsaved,
      });
    })();
  };

  /** Starts a run at score time `startMs`, with the usual preroll lead-in before it. */
  const startRunAt = (startMs: number, spec: RunSpec) => {
    const eng = engineRef.current;
    closeResult();
    const target = Math.max(0, startMs / 1000);
    const spanning = seekPlayback(eng, target, getResetEffects(), false);
    // The lead-in plays no part of the run: notes before the start are out of it.
    const startSec = PREROLL_SEC + startMs / 1000 - 0.001;
    for (const n of eng.notes) {
      if (n.time < startSec) n.hit = true;
    }
    dropRun(spec);
    prevTimeSecRef.current = -1;
    prevSeekValRef.current = -1;
    if (eng.playing) {
      triggerSpanningDemoNotes(spanning);
    } else {
      const cueDown = getPedalCueAt(eng.time, eng.totalTime, eng.bpm, eng.beatsPerBar) === 'hold';
      triggerSpanningDemoNotes(resumePlayback(eng, getPedalSyncEffects(), cueDown));
      setPlaying(true);
    }
  };

  const setSpeedNow = (next: number) => {
    engineRef.current.speed = next;
    setSpeed(next);
  };

  const handlePracticeSegment = (index: number, speedPct?: number) => {
    const seg = segmentPlanRef.current.segments[index];
    if (!seg) return;
    if (speedPct !== undefined) setSpeedNow(speedPct / 100);
    const endScoreSec =
      engineRef.current.mode === 'wait'
        ? seg.end_ms / 1000 - PART_END_EPS_SEC
        : Math.max(seg.end_ms / 1000, seg.last_note_ms / 1000 + MISS_AFTER_SEC);
    startRunAt(seg.start_ms, {
      scope: 'segment',
      start_ms: seg.start_ms,
      end_ms: seg.end_ms,
      segment: index,
      // The last part ends with the song.
      endSec: index === segmentPlanRef.current.segments.length - 1 ? null : PREROLL_SEC + endScoreSec,
    });
  };

  const handlePracticeFromCell = (cell: number) => {
    const totalMs = songMetaRef.current.total_ms;
    const startMs = Math.round((Math.max(0, Math.min(TIMELINE_CELLS - 1, cell)) / TIMELINE_CELLS) * totalMs);
    startRunAt(startMs, {
      scope: scopeForStart(startMs),
      start_ms: startMs,
      end_ms: totalMs,
      segment: null,
      endSec: null,
    });
  };

  const handleResultPlayAgain = () => {
    const seg = result?.outcome.scope === 'segment' ? result.segment : null;
    if (seg !== null) {
      handlePracticeSegment(seg);
      return;
    }
    closeResult();
    restartSong(true);
  };

  const handleResultFullTempo = () => {
    setSpeedNow(1);
    closeResult();
    restartSong(true);
  };

  const handleAudioSettingsChange = (next: AudioSettings) => {
    setAudioSettings(next);
    backend.updateAudioSettings(next);
  };

  const handleLayoutChange = (nextLayout: LayoutMode) => {
    importSelection.current.invalidate();
    releaseAllUserKeys();
    setCapturingFlowLane(null);
    setLayout(nextLayout);
    engineRef.current.layout = nextLayout;
    prevTargetPitchesRef.current.clear();
    prevTargetFlowRef.current.clear();
    const targetSongId = requestedSongIdRef.current ?? loadedSong?.id;
    if (targetSongId) {
      void loadSongById(targetSongId, nextLayout, requestedTrackRef.current, false);
    }
  };

  /** Switches between 6 and 8 Flow keys (bindings, deck, lanes and wording) and saves the choice. */
  const applyFlowKeyCount = (next: FlowKeyCount) => {
    flowKeyCountRef.current = next;
    setActiveFlowKeyCount(next);
    setFlowKeyCount(next);
    engineRef.current.flowKeyBindings = flowKeysByCount[next];
    saveFlowSetting(FLOW_COUNT_STORAGE, String(next));
  };
  applyFlowKeyCountRef.current = applyFlowKeyCount;

  const handleFlowKeyCountChange = (next: FlowKeyCount) => {
    if (next === flowKeyCountRef.current) return;
    importSelection.current.invalidate();
    releaseAllUserKeys();
    setCapturingFlowLane(null);
    flowElementsRef.current.forEach((el) => el.classList.remove('target'));
    prevTargetFlowRef.current.clear();
    applyFlowKeyCount(next);
    // Lanes depend on the key count, so the current song is mapped again.
    const targetSongId = requestedSongIdRef.current ?? loadedSong?.id;
    if (targetSongId && engineRef.current.layout === 'flow') {
      void loadSongById(targetSongId, 'flow', requestedTrackRef.current, false);
    }
  };

  const handleSelectTrack = (trackIndex: number | null) => {
    importSelection.current.invalidate();
    requestedTrackRef.current = trackIndex;
    setSelectedTrack(trackIndex);
    const targetSongId = requestedSongIdRef.current ?? loadedSong?.id;
    if (targetSongId) {
      void loadSongById(targetSongId, engineRef.current.layout, trackIndex, false);
    }
  };

  const handleSelectSong = (song: SongSummary) => {
    if (appModeRef.current === 'freestyle') {
      void leaveFreestyle().then(() => openSong(song, false));
      return;
    }
    importSelection.current.invalidate();
    requestedSongIdRef.current = song.id;
    requestedTrackRef.current = null;
    setSelectedTrack(null);
    void loadSongById(song.id, engineRef.current.layout, null, false);
  };

  const handleDeleteSong = async (song: SongSummary) => {
    try {
      await backend.deleteSong(song.id);
      getProgressTracker().forgetSong(song.id);
      songsProgressRef.current.delete(song.id);
      const list = await refreshSongList();
      if (activeSongIdRef.current === song.id && requestedSongIdRef.current === song.id && list.length > 0) {
        requestedTrackRef.current = null;
        setSelectedTrack(null);
        await loadSongById(list[0].id, layoutRef.current, null, false);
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

  // ==================== 随心弹 (Freestyle) ====================
  const tf = t.freestyle;
  const freestyle = appMode === 'freestyle';

  const setRecPhaseBoth = (next: RecPhase) => {
    recPhaseRef.current = next;
    setRecPhase(next);
  };

  const clearCountIn = () => {
    if (countInTimerRef.current !== null) {
      window.clearInterval(countInTimerRef.current);
      countInTimerRef.current = null;
    }
    setCountInBeat(null);
  };

  /** Take time starts here: on ● press, or once the count-in bar has ended. */
  const beginTake = () => {
    const s = fsSettingsRef.current;
    const now = performance.now();
    const rec = new TakeRecorder(now);
    if (engineRef.current.pedalDown) rec.pedal(true, now);
    recorderRef.current = rec;
    recStartRef.current = now;
    recBpmRef.current = s.metronome ? s.bpm : 120;
    clearCountIn();
    setRecElapsedMs(0);
    setRecPhaseBoth('rec');
    setFsMetroEpoch((e) => e + 1);
  };

  const handleRecord = () => {
    if (recPhaseRef.current !== 'idle') return;
    const s = fsSettingsRef.current;
    if (s.countIn !== 'bar') {
      beginTake();
      return;
    }
    // One bar at the metronome BPM; presses meanwhile sound but are not recorded.
    setRecPhaseBoth('countin');
    let beat = 0;
    const click = () => {
      if (beat >= 4) {
        beginTake();
        return;
      }
      void backend.playMetronome(beat === 0 ? 'strong' : 'weak');
      beat += 1;
      setCountInBeat(beat);
    };
    click();
    countInTimerRef.current = window.setInterval(click, 60000 / s.bpm);
  };

  const requestWorkRename = (id: string) => {
    if (appModeRef.current === 'freestyle') setFsPanel('works');
    else setSidebarCollapsed(false);
    setRenameRequestId(id);
  };

  const stopRecording = async (auto = false) => {
    const phase = recPhaseRef.current;
    if (phase === 'countin') {
      clearCountIn();
      setRecPhaseBoth('idle');
      return;
    }
    if (phase !== 'rec') return;
    const rec = recorderRef.current;
    recorderRef.current = null;
    setRecPhaseBoth('saving');
    const take = rec ? rec.finish(performance.now(), recBpmRef.current, 4) : null;
    if (!take) {
      setRecPhaseBoth('idle');
      showToast(tf.noTake);
      return;
    }
    try {
      const title = takeTitle(new Date(), locale);
      const saved = await backend.saveWork(title, takeToMidi(take), take);
      const list = await refreshSongList();
      updateMetaGlobal((g) => {
        g.works_saved = (Number(g.works_saved) || 0) + 1;
      }).catch(() => {});
      // C3: judged right after the counter update; shown once the player is not playing.
      const { ids: cardIds, unsaved } = await grantNewCards({ library: list }).catch(() => ({
        ids: [] as string[],
        unsaved: false,
      }));
      unlockQueue.enqueue(cardIds, { source: 'work', now: performance.now(), unsaved });
      const msg = tf.savedAs(saved.title);
      showToast(
        auto ? `${tf.autoStopped} · ${msg}` : msg,
        false,
        [
          { label: tf.rename, run: () => requestWorkRename(saved.id) },
          { label: tf.practiceIt, run: () => void practiceWork(saved) },
        ],
        SAVED_TOAST_MS,
      );
    } catch (err) {
      showToast(tf.saveFailed(err instanceof Error ? err.message : String(err)), true);
    } finally {
      setRecPhaseBoth('idle');
    }
  };
  const stopRecordingRef = useRef(stopRecording);
  stopRecordingRef.current = stopRecording;

  // Recording clock; the UI owns the 30-minute cap (the recorder only marks itself full).
  useEffect(() => {
    if (recPhase !== 'rec') return;
    const id = window.setInterval(() => {
      const elapsed = performance.now() - recStartRef.current;
      setRecElapsedMs(Math.min(elapsed, MAX_TAKE_MS));
      if (elapsed >= MAX_TAKE_MS) void stopRecordingRef.current(true);
    }, 250);
    return () => window.clearInterval(id);
  }, [recPhase]);

  // Freestyle metronome (4/4); paused during the count-in, re-aligned when a take starts.
  const countingIn = recPhase === 'countin';
  useEffect(() => {
    if (!freestyle || !fsSettings.metronome || countingIn) return;
    let beat = 0;
    const tick = () => {
      void backend.playMetronome(beat % 4 === 0 ? 'strong' : 'weak');
      beat += 1;
    };
    tick();
    const id = window.setInterval(tick, 60000 / fsSettings.bpm);
    return () => window.clearInterval(id);
  }, [freestyle, fsSettings.metronome, fsSettings.bpm, countingIn, fsMetroEpoch]);

  // Count-in never outlives the component.
  useEffect(() => () => {
    if (countInTimerRef.current !== null) window.clearInterval(countInTimerRef.current);
  }, []);

  const enterFreestyle = () => {
    const eng = engineRef.current;
    releaseAllUserKeys();
    setCapturingFlowLane(null);
    if (eng.playing) {
      pausePlayback(eng, getResetEffects());
      setPlaying(false);
    }
    dropRun(null);
    closeResult();
    eng.manualPedalDown = false;
    setPedal(false);
    keyElementsRef.current.forEach((el) => el.classList.remove('target'));
    prevTargetPitchesRef.current.clear();
    lastKeyAtRef.current = -Infinity;
    appModeRef.current = 'freestyle';
    setAppMode('freestyle');
    eng.layout = fsSettingsRef.current.layout;
  };

  const leaveFreestyle = async () => {
    if (appModeRef.current !== 'freestyle') return;
    if (recPhaseRef.current !== 'idle') await stopRecordingRef.current();
    if (appModeRef.current !== 'freestyle') return;
    releaseAllUserKeys();
    handleManualPedal(false);
    setFsPanel(null);
    fsViewRef.current?.clear();
    flushPlayMs();
    appModeRef.current = 'practice';
    setAppMode('practice');
    engineRef.current.layout = layoutRef.current;
  };

  const handleAppModeChange = (next: AppMode) => {
    if (next === appModeRef.current) return;
    if (next === 'freestyle') enterFreestyle();
    else void leaveFreestyle();
  };

  const handleFsSettingsChange = (patch: Partial<FreestyleSettings>) => {
    const prev = fsSettingsRef.current;
    const next = normalizeFreestyleSettings({ ...prev, ...patch });
    if (next.layout !== prev.layout) {
      releaseAllUserKeys();
      if (appModeRef.current === 'freestyle') engineRef.current.layout = next.layout;
    }
    if (next.pedalMode !== prev.pedalMode && engineRef.current.manualPedalDown) {
      handleManualPedal(false);
    }
    fsSettingsRef.current = next;
    setFsSettings(next);
    saveFreestyleSettings(next);
  };

  const openSong = async (song: SongSummary, autoPlay: boolean) => {
    importSelection.current.invalidate();
    requestedSongIdRef.current = song.id;
    requestedTrackRef.current = null;
    setSelectedTrack(null);
    await loadSongById(song.id, layoutRef.current, null, autoPlay);
  };

  /** 拿来练: back to practice with the take loaded (demo switches to follow). */
  const practiceWork = async (song: SongSummary) => {
    await leaveFreestyle();
    if (engineRef.current.mode === 'demo') handleModeChange('follow');
    await openSong(song, false);
  };

  /** 回放: back to practice in demo mode, playing the take. */
  const replayWork = async (song: SongSummary) => {
    await leaveFreestyle();
    const eng = engineRef.current;
    if (eng.mode !== 'demo') {
      setMode('demo');
      eng.mode = 'demo';
      dropRun(null);
    }
    await openSong(song, true);
  };

  const renameWork = async (song: SongSummary, title: string): Promise<boolean> => {
    try {
      await backend.renameSong(song.id, title);
      await refreshSongList();
      setLoadedSong((cur) => (cur && cur.id === song.id ? { ...cur, title } : cur));
      if (songMetaRef.current.song_id === song.id) songMetaRef.current.title = title;
      showToast(tf.renamed(title));
      return true;
    } catch (err) {
      showToast(tf.renameFailed(err instanceof Error ? err.message : String(err)), true);
      return false;
    }
  };

  const exportWork = async (song: SongSummary) => {
    try {
      const where = await backend.exportSongMidi(song.id, `${song.title}.mid`);
      if (where) showToast(tf.exported(where));
    } catch (err) {
      showToast(tf.exportFailed(err instanceof Error ? err.message : String(err)), true);
    }
  };

  const worksActions: WorksActions = {
    onReplay: (song) => void replayWork(song),
    onPractice: (song) => void practiceWork(song),
    onRename: renameWork,
    onExport: (song) => void exportWork(song),
    onDelete: (song) => void handleDeleteSong(song),
  };

  const works = songs.filter((song) => song.source_type === 'work');
  const deckLayout: LayoutMode = freestyle ? fsSettings.layout : layout;

  songsRef.current = songs;

  const localizedActiveSong = loadedSong
    ? localizeSong(loadedSong.title, loadedSong.subtitle, locale)
    : null;

  return (
    <div className="app">
      <TopBar
        appMode={appMode}
        onAppModeChange={handleAppModeChange}
        freestyle={{
          recPhase,
          recElapsedMs,
          onRecord: handleRecord,
          onStopRecord: () => void stopRecording(),
          panel: fsPanel,
          onTogglePanel: (panel) => setFsPanel((cur) => (cur === panel ? null : panel)),
          settingsBtnRef: fsSettingsBtnRef,
          worksBtnRef: fsWorksBtnRef,
        }}
        locale={locale}
        onToggleLocale={handleToggleLocale}
        onOpenAlbum={() => {
          releaseAllUserKeys();
          setAlbumOpen(true);
        }}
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
          updateFlowKeys(() => defaultFlowKeys(flowKeyCountRef.current));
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
          flowKeyLabels={flowKeyLabels}
          collapsed={sidebarCollapsed || freestyle}
          songs={songs}
          activeSongId={loadedSong?.id ?? null}
          onSelectSong={handleSelectSong}
          onDeleteSong={handleDeleteSong}
          onImportMidi={handleImportMidi}
          onPickAudioTranscribe={handlePickAudioTranscribe}
          preset={preset}
          onPresetChange={setPreset}
          transcribing={transcribing}
          pianoTiers={pianoTiers}
          onSelectPianoTier={handleSelectPianoTier}
          onDownloadPianoTier={handleDownloadPianoTier}
          onCancelPianoDownload={handleCancelPianoDownload}
          onRetryPianoTiers={handleRetryPianoTiers}
          worksActions={worksActions}
          renameRequestId={freestyle ? null : renameRequestId}
          onRenameRequestHandled={() => setRenameRequestId(null)}
        />

        <main className={`stage${freestyle ? ' freestyle' : ''}`}>
          <div className="practice-pane" hidden={freestyle}>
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
          </div>

          {freestyle && (
            <FreestyleView
              ref={fsViewRef}
              locale={locale}
              layout={fsSettings.layout}
              keyElementsRef={keyElementsRef}
              countInBeat={countInBeat}
            />
          )}

          <PianoDeck
            locale={locale}
            layout={deckLayout}
            freestyle={freestyle}
            ergoOverlap={ergoOverlap}
            flowKeyLabels={flowKeyLabels}
            flowKeyCount={flowKeyCount}
            onFlowKeyCountChange={handleFlowKeyCountChange}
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

          {deckLayout === 'cluster' && (
            <KeyboardMap locale={locale} mapElementsRef={mapElementsRef} />
          )}

          <PedalFooter
            locale={locale}
            pedalDown={pedalDown}
            pedalCue={pedalCue}
            autoPedal={autoPedal}
            onPedalChange={handleManualPedal}
            layout={deckLayout}
            audioStatus={audioStatus}
            freestyle={freestyle}
          />

          {freestyle && (
            <FreestyleDrawer
              locale={locale}
              panel={fsPanel}
              onClose={() => setFsPanel(null)}
              ignoreOutsideRefs={fsIgnoreOutsideRefs}
              settings={fsSettings}
              onSettingsChange={handleFsSettingsChange}
              reverb={audioSettings.reverb}
              onReverbChange={(reverb) => handleAudioSettingsChange({ ...audioSettings, reverb })}
              pianoTiers={pianoTiers}
              onSelectPianoTier={handleSelectPianoTier}
              onDownloadPianoTier={handleDownloadPianoTier}
              onCancelPianoDownload={handleCancelPianoDownload}
              onRetryPianoTiers={handleRetryPianoTiers}
              pianoOnlyPreview={!backend.isTauri()}
              works={works}
              activeSongId={loadedSong?.id ?? null}
              renameRequestId={freestyle ? renameRequestId : null}
              onRenameRequestHandled={() => setRenameRequestId(null)}
              {...worksActions}
            />
          )}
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

      {result && !freestyle && (
        <ResultCard
          locale={locale}
          view={{ ...result, title: localizedActiveSong?.title ?? result.title }}
          onPlayAgain={handleResultPlayAgain}
          onPracticeSegment={handlePracticeSegment}
          onFullTempo={handleResultFullTempo}
          onPracticeFromCell={handlePracticeFromCell}
          onClose={closeResult}
          below={
            resultCards.seq === resultSeqRef.current && resultCards.ids.length > 0 ? (
              <ResultCardsSummary
                locale={locale}
                cardIds={resultCards.ids}
                isPending={(id) => unlockQueue.isPending('result', id)}
                achievements={achievements}
                songs={Object.fromEntries(recordsRef.current)}
              />
            ) : null
          }
        />
      )}

      {albumOpen && (
        <CardAlbum
          locale={locale}
          achievements={albumAchievements}
          songs={Object.fromEntries(recordsRef.current)}
          onClose={() => setAlbumOpen(false)}
          noteOn={playAlbumKey}
          noteOff={releaseAlbumKey}
        />
      )}

      <UnlockPopup
        locale={locale}
        queue={unlockQueue}
        view={unlockView}
        overview={unlockOverview}
        achievements={achievements}
        songs={Object.fromEntries(recordsRef.current)}
        volume={audioSettings.master_volume}
      />

      {toast && (
        <div
          key={toast.key}
          className={`toast${toast.error ? ' error' : ''}${toast.actions ? ' has-actions' : ''}`}
          style={{ '--toast-ms': `${toast.durationMs}ms` } as React.CSSProperties}
          role="status"
        >
          <span className="toast-msg">{toast.msg}</span>
          {toast.actions?.map((action) => (
            <button
              key={action.label}
              type="button"
              className="toast-action"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setToast(null);
                action.run();
              }}
            >
              {action.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

export default App;
