import assert from 'node:assert/strict';
import test from 'node:test';
import type { PlayMode, RuntimeNote } from '../src/types/music.ts';
import {
  SmartHarmonyController,
  flowPressKey,
  normalPressKey,
} from '../src/utils/smartHarmony.ts';
import {
  applyPedalState,
  pausePlayback,
  resetPlaybackState,
  restartPlayback,
  resumePlayback,
  seekPlayback,
  syncPedalForPlaybackState,
  type PlaybackResetEffects,
  type PlaybackResettableState,
  type RuntimePedalEvent,
} from '../src/utils/playbackState.ts';

class FakeClock {
  nowMs = 0;
  private nextId = 1;
  private readonly timers = new Map<number, { id: number; fireAt: number; cb: () => void }>();

  setTimeout = (cb: () => void, delayMs: number): number => {
    const id = this.nextId++;
    this.timers.set(id, { id, fireAt: this.nowMs + delayMs, cb });
    return id;
  };

  clearTimeout = (id: number): void => {
    this.timers.delete(id);
  };

  getPendingCount(): number {
    return this.timers.size;
  }

  advanceBy(ms: number): void {
    const target = this.nowMs + ms;
    while (true) {
      let next: { id: number; fireAt: number; cb: () => void } | null = null;
      for (const item of this.timers.values()) {
        if (item.fireAt <= target && (!next || item.fireAt < next.fireAt || (item.fireAt === next.fireAt && item.id < next.id))) {
          next = item;
        }
      }
      if (!next) break;
      this.timers.delete(next.id);
      this.nowMs = next.fireAt;
      next.cb();
    }
    this.nowMs = target;
  }
}

class FakeAudioBackend {
  pedalDown = false;
  calls: string[] = [];
  delayedHarmonyNoteOns = 0;

  noteOn = (pitch: number, velocity: number): void => {
    this.calls.push(`noteOn:${pitch}:${velocity}`);
  };

  noteOff = (pitch: number): void => {
    this.calls.push(`noteOff:${pitch}`);
  };

  allNotesOff = (): void => {
    // Mirrors src-tauri/src/audio.rs Msg::AllOff and webAudio.ts allNotesOff()
    this.pedalDown = false;
    this.calls.push('allNotesOff');
  };

  setPedal = (down: boolean): void => {
    this.pedalDown = down;
    this.calls.push(`setPedal:${down}`);
  };
}

function makeNote(
  id: number,
  time: number,
  dur: number,
  role: 'melody' | 'accompaniment' = 'melody',
  overrides?: Partial<RuntimeNote>,
): RuntimeNote {
  return {
    id,
    time_ms: Math.round(time * 1000),
    duration_ms: Math.round(dur * 1000),
    beat: time * 2,
    pitch: 60 + (id % 12),
    original_pitch: 60 + (id % 12),
    velocity: 100,
    role,
    is_black: false,
    time,
    dur,
    isHold: role === 'melody' && dur >= 0.55,
    hit: false,
    autoPlayed: false,
    holdState: 'idle',
    holdProgress: 0,
    ...overrides,
  };
}

function createFixture(options?: {
  mode?: PlayMode;
  autoPedal?: boolean;
  playing?: boolean;
  notes?: RuntimeNote[];
  pedalEvents?: RuntimePedalEvent[];
  totalTime?: number;
}) {
  const clock = new FakeClock();
  const backend = new FakeAudioBackend();
  const autoTimers = new Set<number>();
  const harmonyController = new SmartHarmonyController<number>({
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    noteOn: backend.noteOn,
    noteOff: backend.noteOff,
  });

  const uiLog = {
    pedalDown: false,
    sustainRefreshes: [] as boolean[],
    highlightsCleared: 0,
    judgeCleared: 0,
    pedalCueResets: 0,
  };

  const state: PlaybackResettableState = {
    notes: options?.notes ?? [],
    pedalEvents: options?.pedalEvents ?? [],
    time: 0,
    totalTime: options?.totalTime ?? 10,
    bpm: 120,
    beatsPerBar: 4,
    mode: options?.mode ?? 'demo',
    autoPedal: options?.autoPedal ?? false,
    playing: options?.playing ?? false,
    pedalDown: false,
    manualPedalDown: false,
    sustainedPitches: new Set<number>(),
    pressedPitches: new Set<number>(),
    pressedFlowLanes: new Set<number>(),
    activeHoldByLane: new Map<number, RuntimeNote>(),
    activeHoldByPitch: new Map<number, RuntimeNote>(),
    lastBeatTicked: -1,
    beams: [],
  };

  const effects: PlaybackResetEffects<number> = {
    clearAutoTimers: () => {
      autoTimers.forEach((id) => clock.clearTimeout(id));
      autoTimers.clear();
      harmonyController.releaseAll();
    },
    harmonyController,
    allNotesOff: backend.allNotesOff,
    onBackendSetPedal: backend.setPedal,
    onReactPedalDown: (down) => {
      uiLog.pedalDown = down;
    },
    onRefreshSustainIndicators: (down) => {
      uiLog.sustainRefreshes.push(down);
    },
    onClearKeyHighlights: () => {
      uiLog.highlightsCleared += 1;
    },
    onClearJudge: () => {
      uiLog.judgeCleared += 1;
    },
    onResetPedalCue: () => {
      uiLog.pedalCueResets += 1;
    },
  };

  return { clock, backend, autoTimers, harmonyController, state, effects, uiLog };
}

test('seek across CC64 pedal intervals (down at 1s, up at 4s) in demo and auto-pedal modes', () => {
  for (const modeCfg of [
    { mode: 'demo' as const, autoPedal: false },
    { mode: 'follow' as const, autoPedal: true },
  ]) {
    const pedalEvents: RuntimePedalEvent[] = [
      { time: 1.0, down: true, fired: false },
      { time: 4.0, down: false, fired: false },
    ];
    const { state, effects, backend, uiLog } = createFixture({
      ...modeCfg,
      playing: true,
      pedalEvents,
    });

    // Seek to 2s -> between 1s down and 4s up -> sustain active
    seekPlayback(state, 2.0, effects);
    assert.equal(state.time, 2.0);
    assert.equal(state.pedalDown, true);
    assert.equal(backend.pedalDown, true);
    assert.equal(uiLog.pedalDown, true);
    assert.deepEqual(
      pedalEvents.map((e) => e.fired),
      [true, false],
    );

    // Seek to 5s -> past 4s up -> no sustain
    seekPlayback(state, 5.0, effects);
    assert.equal(state.time, 5.0);
    assert.equal(state.pedalDown, false);
    assert.equal(backend.pedalDown, false);
    assert.equal(uiLog.pedalDown, false);
    assert.deepEqual(
      pedalEvents.map((e) => e.fired),
      [true, true],
    );

    // Seek backwards to 2s -> sustain re-enabled and 4s up event re-armed
    seekPlayback(state, 2.0, effects);
    assert.equal(state.pedalDown, true);
    assert.equal(backend.pedalDown, true);
    assert.equal(uiLog.pedalDown, true);
    assert.deepEqual(
      pedalEvents.map((e) => e.fired),
      [true, false],
    );

    // Seek before 1s -> pedal up and both events re-armed
    seekPlayback(state, 0.5, effects);
    assert.equal(state.pedalDown, false);
    assert.equal(backend.pedalDown, false);
    assert.deepEqual(
      pedalEvents.map((e) => e.fired),
      [false, false],
    );
  }
});

test('manual pedal mode ignores score CC64 on seek and follows manual input', () => {
  const pedalEvents: RuntimePedalEvent[] = [
    { time: 1.0, down: true, fired: false },
    { time: 4.0, down: false, fired: false },
  ];
  const { state, effects, backend } = createFixture({
    mode: 'follow',
    autoPedal: false,
    playing: true,
    pedalEvents,
  });

  // Manual pedal not pressed -> seeking to 2s keeps pedal up
  seekPlayback(state, 2.0, effects);
  assert.equal(state.pedalDown, false);
  assert.equal(backend.pedalDown, false);

  // User presses manual pedal, pauses, keeps holding manual pedal, then resumes
  state.manualPedalDown = true;
  applyPedalState(state, true, effects);
  assert.equal(backend.pedalDown, true);

  pausePlayback(state, effects);
  assert.equal(backend.pedalDown, false);
  assert.equal(state.pedalDown, false);

  resumePlayback(state, effects);
  assert.equal(state.pedalDown, true);
  assert.equal(backend.pedalDown, true);
});

test('pause while pedal is down resyncs state with AllOff so resume/re-press is never skipped', () => {
  const pedalEvents: RuntimePedalEvent[] = [
    { time: 1.0, down: true, fired: true },
    { time: 4.0, down: false, fired: false },
  ];
  const { state, effects, backend, uiLog } = createFixture({
    mode: 'demo',
    playing: true,
    pedalEvents,
  });
  state.time = 2.0;
  applyPedalState(state, true, effects);
  backend.calls.length = 0;

  // Pause triggers AllOff -> backend pedal resets to false AND frontend pedalDown resets to false
  pausePlayback(state, effects);
  assert.equal(state.playing, false);
  assert.equal(backend.pedalDown, false);
  assert.equal(state.pedalDown, false);
  assert.equal(uiLog.pedalDown, false);

  // Resume at t=2s -> must send setPedal(true) instead of skipping due to stale state.pedalDown === true
  resumePlayback(state, effects);
  assert.equal(state.playing, true);
  assert.equal(state.pedalDown, true);
  assert.equal(backend.pedalDown, true);
  assert.equal(uiLog.pedalDown, true);
  assert.ok(backend.calls.includes('setPedal:true'));

  // Same guarantee in manual mode: pause resets state.pedalDown, so pressing pedal again sends setPedal(true)
  state.mode = 'follow';
  state.autoPedal = false;
  state.manualPedalDown = false;
  applyPedalState(state, true, effects);
  pausePlayback(state, effects);
  assert.equal(state.pedalDown, false);
  backend.calls.length = 0;
  const sent = applyPedalState(state, true, effects);
  assert.equal(sent, true);
  assert.equal(backend.pedalDown, true);
  assert.deepEqual(backend.calls, ['setPedal:true']);
});

test('same-timestamp CC64 re-pedaling (lift then press) resolves to final state at target time', () => {
  const { state, effects, backend } = createFixture({
    mode: 'demo',
    playing: true,
    pedalEvents: [
      { time: 1.0, down: true, fired: false },
      { time: 3.0, down: false, fired: false },
      { time: 3.0, down: true, fired: false },
    ],
  });

  seekPlayback(state, 3.0, effects);
  assert.equal(state.pedalDown, true);
  assert.equal(backend.pedalDown, true);
});

test('notes spanning seek point: demo mode returns backfill notes; practice mode marks clean non-stuck state', () => {
  const makeSongNotes = (): RuntimeNote[] => [
    makeNote(1, 0.2, 0.6, 'melody'), // finished before 2.0s
    makeNote(2, 1.0, 4.0, 'melody', { holdState: 'holding', holdProgress: 0.3 }), // spans 2.0s
    makeNote(3, 1.0, 3.5, 'accompaniment'), // spans 2.0s
    makeNote(4, 1.5, 0.52, 'drum' as 'melody', { is_drum: true }), // drum spanning 2.0s (ignored)
    makeNote(5, 6.0, 1.0, 'melody'), // future after 2.0s
  ];

  // Demo mode while playing -> spanning non-drum notes returned for remaining duration backfill
  const demo = createFixture({ mode: 'demo', playing: true, notes: makeSongNotes() });
  const demoSpanning = seekPlayback(demo.state, 2.0, demo.effects);
  assert.deepEqual(
    demoSpanning.map((n) => n.id),
    [2, 3],
  );
  assert.equal(demo.state.notes[0].autoPlayed, true);
  assert.equal(demo.state.notes[1].autoPlayed, false);
  assert.equal(demo.state.notes[1].holdState, 'idle');
  assert.equal(demo.state.notes[1].holdProgress, 0);
  assert.equal(demo.state.notes[4].hit, false);
  assert.equal(demo.state.notes[4].autoPlayed, false);

  // Demo mode while paused -> does NOT trigger notes during seek drag; resume returns them
  const demoPaused = createFixture({ mode: 'demo', playing: false, notes: makeSongNotes() });
  const duringPausedSeek = seekPlayback(demoPaused.state, 2.0, demoPaused.effects);
  assert.deepEqual(duringPausedSeek, []);
  const onResume = resumePlayback(demoPaused.state, demoPaused.effects);
  assert.deepEqual(
    onResume.map((n) => n.id),
    [2, 3],
  );

  // Practice modes (wait & follow) -> spanning notes are NOT backfilled and leave no hold judgement
  for (const practiceMode of ['wait', 'follow'] as const) {
    const practice = createFixture({
      mode: practiceMode,
      playing: true,
      notes: makeSongNotes(),
    });
    practice.state.activeHoldByPitch.set(62, practice.state.notes[1]);
    const spanning = seekPlayback(practice.state, 2.0, practice.effects);
    assert.deepEqual(spanning, []);
    assert.equal(practice.state.activeHoldByPitch.size, 0);
    assert.equal(practice.state.notes[1].hit, true);
    assert.equal(practice.state.notes[1].autoPlayed, true);
    assert.equal(practice.state.notes[1].holdState, 'idle');
    assert.equal(practice.state.notes[1].holdProgress, 0);
    assert.equal(practice.state.notes[2].hit, true);
    assert.equal(practice.state.notes[2].autoPlayed, true);
    assert.equal(practice.state.notes[4].hit, false);
    assert.equal(practice.state.notes[4].autoPlayed, false);
  }
});

test('seek back to 0 / replay and song switch mid-hold clear hold state, pending harmony, key highlights, and beat cache', () => {
  const longNote = makeNote(1, 2.0, 2.5, 'melody', { holdState: 'holding', holdProgress: 0.45 });
  const { clock, backend, autoTimers, harmonyController, state, effects, uiLog } = createFixture({
    mode: 'follow',
    autoPedal: true,
    playing: true,
    notes: [longNote],
    pedalEvents: [{ time: 1.0, down: true, fired: true }],
  });

  // Simulate mid-hold: active key press with pending smart harmony timers, active hold, pedal down, beat cache, timer
  state.time = 2.6;
  state.lastBeatTicked = 5;
  state.beams.push({ x: 1, w: 2, color: '#fff', life: 1 });
  state.pressedPitches.add(60);
  state.pressedFlowLanes.add(0);
  state.sustainedPitches.add(60);
  state.activeHoldByPitch.set(60, longNote);
  state.activeHoldByLane.set(0, longNote);
  applyPedalState(state, true, effects);
  harmonyController.press(normalPressKey(60), {
    soundPitch: 60,
    velocity: 108,
    harmonyMode: 'rich',
    harmonyPitches: [64, 67],
  });
  harmonyController.press(flowPressKey(0), {
    soundPitch: 62,
    velocity: 104,
    harmonyMode: 'rich',
    harmonyPitches: [65, 69],
  });
  const orphanTimer = clock.setTimeout(() => {
    throw new Error('autoTimer should have been cancelled');
  }, 50);
  autoTimers.add(orphanTimer);
  assert.equal(clock.getPendingCount(), 5); // 4 harmony timers + 1 autoTimer

  backend.calls.length = 0;

  // 1) Seek back to 0
  seekPlayback(state, 0, effects);
  clock.advanceBy(100);

  assert.equal(state.time, 0);
  assert.equal(clock.getPendingCount(), 0);
  assert.equal(harmonyController.getPendingTimerCount(), 0);
  assert.equal(harmonyController.getActivePressCount(), 0);
  assert.equal(state.activeHoldByPitch.size, 0);
  assert.equal(state.activeHoldByLane.size, 0);
  assert.equal(longNote.holdState, 'idle');
  assert.equal(longNote.holdProgress, 0);
  assert.equal(longNote.hit, false);
  assert.equal(state.pressedPitches.size, 0);
  assert.equal(state.pressedFlowLanes.size, 0);
  assert.equal(state.sustainedPitches.size, 0);
  assert.equal(state.pedalDown, false);
  assert.equal(backend.pedalDown, false);
  assert.equal(state.lastBeatTicked, -1);
  assert.equal(state.beams.length, 0);
  assert.equal(uiLog.highlightsCleared, 1);
  assert.equal(uiLog.judgeCleared, 1);
  assert.equal(uiLog.pedalCueResets, 1);
  // Only started pitches (60 and 62) got noteOff, NO delayed 64/67/65/69 noteOn ever arrived!
  assert.deepEqual(backend.calls, ['noteOff:60', 'noteOff:62', 'allNotesOff']);

  // 2) Replay (restartPlayback) after another mid-hold + song switch (resetPlaybackState + syncPedalForPlaybackState)
  const secondNote = makeNote(2, 1.0, 2.0, 'melody', { holdState: 'holding', holdProgress: 0.7 });
  state.notes = [secondNote];
  state.activeHoldByPitch.set(60, secondNote);
  state.lastBeatTicked = 3;
  state.pressedPitches.add(60);
  harmonyController.press(normalPressKey(60), {
    soundPitch: 60,
    velocity: 108,
    harmonyMode: 'rich',
    harmonyPitches: [64, 67],
  });
  restartPlayback(state, true, effects);
  clock.advanceBy(100);
  assert.equal(secondNote.holdState, 'idle');
  assert.equal(secondNote.holdProgress, 0);
  assert.equal(state.activeHoldByPitch.size, 0);
  assert.equal(state.lastBeatTicked, -1);
  assert.equal(clock.getPendingCount(), 0);

  // 3) Song switch mid-hold: resetPlaybackState + new song state + syncPedalForPlaybackState
  state.activeHoldByLane.set(1, secondNote);
  secondNote.holdState = 'holding';
  state.pressedFlowLanes.add(1);
  harmonyController.press(flowPressKey(1), {
    soundPitch: 62,
    velocity: 104,
    harmonyMode: 'soft',
    harmonyPitches: [65],
  });
  resetPlaybackState(state, effects, { clearAllNotesHold: true });
  state.notes = [makeNote(99, 1.6, 0.5, 'melody')];
  state.pedalEvents = [];
  state.time = 0;
  syncPedalForPlaybackState(state, effects, false);
  clock.advanceBy(100);

  assert.equal(state.activeHoldByLane.size, 0);
  assert.equal(state.pressedFlowLanes.size, 0);
  assert.equal(clock.getPendingCount(), 0);
  assert.equal(state.pedalDown, false);
  assert.equal(backend.pedalDown, false);
});

test('pausing a sounding demo restores only the remaining long voices on each resume', () => {
  const notes = [
    makeNote(1, 1, 4, 'melody'),
    makeNote(2, 1, 3, 'accompaniment'),
    makeNote(3, 1, 4, 'accompaniment', { is_drum: true }),
    makeNote(4, 1, 1.02, 'melody'),
  ];
  const { state, effects } = createFixture({ mode: 'demo', playing: true, notes });
  state.time = 2;
  for (let i = 0; i < 2; i++) {
    notes.forEach(n => { n.autoPlayed = true; });
    pausePlayback(state, effects);
    assert.deepEqual(resumePlayback(state, effects).map(n => n.id), [1, 2]);
  }
});

test('seek and restart clear the follow-mode missed flag so a replay is judged fresh', () => {
  const early = makeNote(1, 1.0, 0.5, 'melody');
  const late = makeNote(2, 5.0, 0.5, 'melody');
  early.missed = true;
  late.missed = true;
  const { state, effects } = createFixture({ mode: 'follow', playing: true, notes: [early, late] });

  state.time = 6;
  seekPlayback(state, 2, effects);
  assert.equal(early.missed, false);
  assert.equal(late.missed, false);
  assert.equal(late.hit, false);

  early.missed = true;
  late.missed = true;
  restartPlayback(state, true, effects);
  assert.equal(early.missed, false);
  assert.equal(late.missed, false);
  assert.equal(early.hit, false);
});
