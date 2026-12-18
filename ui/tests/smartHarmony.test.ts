import assert from 'node:assert/strict';
import test from 'node:test';
import {
  SmartHarmonyController,
  flowPressKey,
  normalPressKey,
} from '../src/utils/smartHarmony.ts';

interface ScheduledTimer {
  id: number;
  fireAtMs: number;
  callback: () => void;
  cancelled: boolean;
}

type BackendEvent =
  | { type: 'noteOn'; timeMs: number; pitch: number; velocity: number }
  | { type: 'noteOff'; timeMs: number; pitch: number };

class FakeClock {
  nowMs = 0;
  private nextTimerId = 1;
  private readonly timers = new Map<number, ScheduledTimer>();
  private readonly ignoreClearTimeout: boolean;

  constructor(options?: { ignoreClearTimeout?: boolean }) {
    this.ignoreClearTimeout = options?.ignoreClearTimeout ?? false;
  }

  setTimeout = (callback: () => void, delayMs: number): number => {
    const id = this.nextTimerId++;
    this.timers.set(id, {
      id,
      fireAtMs: this.nowMs + delayMs,
      callback,
      cancelled: false,
    });
    return id;
  };

  clearTimeout = (id: number): void => {
    const timer = this.timers.get(id);
    if (!timer) return;
    if (this.ignoreClearTimeout) {
      timer.cancelled = true;
      return;
    }
    this.timers.delete(id);
  };

  getPendingCount(): number {
    return this.timers.size;
  }

  advanceBy(ms: number): void {
    const targetMs = this.nowMs + ms;
    while (true) {
      let earliest: ScheduledTimer | null = null;
      for (const timer of this.timers.values()) {
        if (timer.fireAtMs <= targetMs) {
          if (
            !earliest ||
            timer.fireAtMs < earliest.fireAtMs ||
            (timer.fireAtMs === earliest.fireAtMs && timer.id < earliest.id)
          ) {
            earliest = timer;
          }
        }
      }
      if (!earliest) break;
      this.timers.delete(earliest.id);
      this.nowMs = earliest.fireAtMs;
      earliest.callback();
    }
    this.nowMs = targetMs;
  }
}

function createHarness(options?: { ignoreClearTimeout?: boolean }) {
  const clock = new FakeClock(options);
  const events: BackendEvent[] = [];
  const controller = new SmartHarmonyController<number>({
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    noteOn: (pitch, velocity) => {
      events.push({ type: 'noteOn', timeMs: clock.nowMs, pitch, velocity });
    },
    noteOff: (pitch) => {
      events.push({ type: 'noteOff', timeMs: clock.nowMs, pitch });
    },
  });
  return { clock, events, controller };
}

function noteOns(events: BackendEvent[]) {
  return events.filter((e): e is Extract<BackendEvent, { type: 'noteOn' }> => e.type === 'noteOn');
}

function noteOffs(events: BackendEvent[]) {
  return events.filter(
    (e): e is Extract<BackendEvent, { type: 'noteOff' }> => e.type === 'noteOff',
  );
}

function assertEveryNoteOnMatchedByNoteOff(events: BackendEvent[]): void {
  const activeCounts = new Map<number, number>();
  for (const ev of events) {
    if (ev.type === 'noteOn') {
      activeCounts.set(ev.pitch, (activeCounts.get(ev.pitch) ?? 0) + 1);
    } else {
      const current = activeCounts.get(ev.pitch) ?? 0;
      assert.ok(current > 0, `Unexpected noteOff for unstarted pitch ${ev.pitch} at ${ev.timeMs}ms`);
      activeCounts.set(ev.pitch, current - 1);
    }
  }
  for (const [pitch, count] of activeCounts) {
    assert.equal(count, 0, `Pitch ${pitch} still has ${count} unclosed noteOn(s)`);
  }
}

test('rich harmony: release at 10ms emits NO harmony noteOn and matches noteOff', () => {
  const { clock, events, controller } = createHarness();
  const key = normalPressKey(60);

  controller.press(key, {
    soundPitch: 60,
    velocity: 108,
    harmonyMode: 'rich',
    harmonyPitches: [64, 67],
  });

  clock.advanceBy(10);
  assert.equal(controller.release(key), true);
  clock.advanceBy(100);

  assert.deepEqual(noteOns(events), [{ type: 'noteOn', timeMs: 0, pitch: 60, velocity: 108 }]);
  assert.deepEqual(noteOffs(events), [{ type: 'noteOff', timeMs: 10, pitch: 60 }]);
  assertEveryNoteOnMatchedByNoteOff(events);
  assert.equal(clock.getPendingCount(), 0);
  assert.equal(controller.getPendingTimerCount(), 0);
  assert.equal(controller.getActivePressCount(), 0);
});

test('soft (light) harmony: release at 10ms emits NO harmony noteOn', () => {
  const { clock, events, controller } = createHarness();
  const key = normalPressKey(62);

  controller.press(key, {
    soundPitch: 62,
    velocity: 100,
    harmonyMode: 'soft',
    harmonyPitches: [65, 69],
  });

  clock.advanceBy(10);
  controller.release(key);
  clock.advanceBy(100);

  assert.deepEqual(noteOns(events), [{ type: 'noteOn', timeMs: 0, pitch: 62, velocity: 100 }]);
  assert.deepEqual(noteOffs(events), [{ type: 'noteOff', timeMs: 10, pitch: 62 }]);
  assertEveryNoteOnMatchedByNoteOff(events);
  assert.equal(clock.getPendingCount(), 0);
  assert.equal(controller.getPendingTimerCount(), 0);
});

test('rich harmony: release at 20ms emits ONLY first harmony voice and matching noteOffs', () => {
  const { clock, events, controller } = createHarness();
  const key = normalPressKey(60);

  controller.press(key, {
    soundPitch: 60,
    velocity: 108,
    harmonyMode: 'rich',
    harmonyPitches: [64, 67],
  });

  clock.advanceBy(20);
  controller.release(key);
  clock.advanceBy(100);

  assert.deepEqual(noteOns(events), [
    { type: 'noteOn', timeMs: 0, pitch: 60, velocity: 108 },
    { type: 'noteOn', timeMs: 14, pitch: 64, velocity: 41 },
  ]);
  assert.deepEqual(noteOffs(events), [
    { type: 'noteOff', timeMs: 20, pitch: 60 },
    { type: 'noteOff', timeMs: 20, pitch: 64 },
  ]);
  assertEveryNoteOnMatchedByNoteOff(events);
  assert.equal(clock.getPendingCount(), 0);
  assert.equal(controller.getPendingTimerCount(), 0);
});

test('soft (light) harmony: release at 20ms and 35ms emits only first harmony voice', () => {
  const { clock, events, controller } = createHarness();
  const key = normalPressKey(60);

  controller.press(key, {
    soundPitch: 60,
    velocity: 108,
    harmonyMode: 'soft',
    harmonyPitches: [64, 67],
  });
  clock.advanceBy(20);
  controller.release(key);
  clock.advanceBy(50);

  controller.press(key, {
    soundPitch: 60,
    velocity: 108,
    harmonyMode: 'soft',
    harmonyPitches: [64, 67],
  });
  clock.advanceBy(35);
  controller.release(key);
  clock.advanceBy(50);

  assert.deepEqual(noteOns(events), [
    { type: 'noteOn', timeMs: 0, pitch: 60, velocity: 108 },
    { type: 'noteOn', timeMs: 14, pitch: 64, velocity: 48 },
    { type: 'noteOn', timeMs: 70, pitch: 60, velocity: 108 },
    { type: 'noteOn', timeMs: 84, pitch: 64, velocity: 48 },
  ]);
  assert.deepEqual(noteOffs(events), [
    { type: 'noteOff', timeMs: 20, pitch: 60 },
    { type: 'noteOff', timeMs: 20, pitch: 64 },
    { type: 'noteOff', timeMs: 105, pitch: 60 },
    { type: 'noteOff', timeMs: 105, pitch: 64 },
  ]);
  assertEveryNoteOnMatchedByNoteOff(events);
  assert.equal(clock.getPendingCount(), 0);
  assert.equal(controller.getPendingTimerCount(), 0);
});

test('rich harmony: release at 35ms emits BOTH harmony voices and matching noteOffs', () => {
  const { clock, events, controller } = createHarness();
  const key = normalPressKey(60);

  controller.press(key, {
    soundPitch: 60,
    velocity: 108,
    harmonyMode: 'rich',
    harmonyPitches: [64, 67],
  });

  clock.advanceBy(35);
  controller.release(key);
  clock.advanceBy(100);

  assert.deepEqual(noteOns(events), [
    { type: 'noteOn', timeMs: 0, pitch: 60, velocity: 108 },
    { type: 'noteOn', timeMs: 14, pitch: 64, velocity: 41 },
    { type: 'noteOn', timeMs: 26, pitch: 67, velocity: 49 },
  ]);
  assert.deepEqual(noteOffs(events), [
    { type: 'noteOff', timeMs: 35, pitch: 60 },
    { type: 'noteOff', timeMs: 35, pitch: 64 },
    { type: 'noteOff', timeMs: 35, pitch: 67 },
  ]);
  assertEveryNoteOnMatchedByNoteOff(events);
  assert.equal(clock.getPendingCount(), 0);
  assert.equal(controller.getPendingTimerCount(), 0);
});

test('same-key rapid re-press after release isolates new press from stale timers', () => {
  const { clock, events, controller } = createHarness();
  const key = normalPressKey(60);

  const firstHandle = controller.press(key, {
    soundPitch: 60,
    velocity: 108,
    harmonyMode: 'rich',
    harmonyPitches: [64, 67],
  });

  clock.advanceBy(10);
  controller.release(key);

  clock.advanceBy(2); // t = 12ms
  controller.press(key, {
    soundPitch: 60,
    velocity: 108,
    harmonyMode: 'rich',
    harmonyPitches: [64, 67],
  });

  // At t = 25ms (past press #1's 14ms, before press #2's 12+14=26ms):
  // press #2's harmony must NOT have fired yet.
  clock.advanceBy(13);
  assert.deepEqual(noteOns(events), [
    { type: 'noteOn', timeMs: 0, pitch: 60, velocity: 108 },
    { type: 'noteOn', timeMs: 12, pitch: 60, velocity: 108 },
  ]);

  // At t = 50ms: press #2's voices fired at 26ms and 38ms.
  clock.advanceBy(25);
  // Stale handle.release() from press #1 must NOT release press #2.
  assert.equal(firstHandle.release(), false);
  assert.equal(controller.hasActivePress(key), true);

  controller.release(key);
  clock.advanceBy(50);

  assert.deepEqual(noteOns(events), [
    { type: 'noteOn', timeMs: 0, pitch: 60, velocity: 108 },
    { type: 'noteOn', timeMs: 12, pitch: 60, velocity: 108 },
    { type: 'noteOn', timeMs: 26, pitch: 64, velocity: 41 },
    { type: 'noteOn', timeMs: 38, pitch: 67, velocity: 49 },
  ]);
  assert.deepEqual(noteOffs(events), [
    { type: 'noteOff', timeMs: 10, pitch: 60 },
    { type: 'noteOff', timeMs: 50, pitch: 60 },
    { type: 'noteOff', timeMs: 50, pitch: 64 },
    { type: 'noteOff', timeMs: 50, pitch: 67 },
  ]);
  assertEveryNoteOnMatchedByNoteOff(events);
  assert.equal(clock.getPendingCount(), 0);
  assert.equal(controller.getPendingTimerCount(), 0);
});

test('same-key re-press without prior release cleanly stops old press and cancels its timers', () => {
  const { clock, events, controller } = createHarness();
  const key = normalPressKey(60);

  controller.press(key, {
    soundPitch: 60,
    velocity: 108,
    harmonyMode: 'rich',
    harmonyPitches: [64, 67],
  });

  clock.advanceBy(10);
  // Re-press while still active: must emit noteOff(60) for press #1 first and cancel 14/26ms timers.
  controller.press(key, {
    soundPitch: 60,
    velocity: 108,
    harmonyMode: 'rich',
    harmonyPitches: [65, 69],
  });

  clock.advanceBy(18); // t = 28ms: only press #2's h1 (10+14=24ms) should have fired.
  controller.release(key);
  clock.advanceBy(50);

  assert.deepEqual(events, [
    { type: 'noteOn', timeMs: 0, pitch: 60, velocity: 108 },
    { type: 'noteOff', timeMs: 10, pitch: 60 },
    { type: 'noteOn', timeMs: 10, pitch: 60, velocity: 108 },
    { type: 'noteOn', timeMs: 24, pitch: 65, velocity: 41 },
    { type: 'noteOff', timeMs: 28, pitch: 60 },
    { type: 'noteOff', timeMs: 28, pitch: 65 },
  ]);
  assertEveryNoteOnMatchedByNoteOff(events);
  assert.equal(clock.getPendingCount(), 0);
  assert.equal(controller.getPendingTimerCount(), 0);
});

test('press token check blocks stale timer callbacks even if scheduler fails to cancel them', () => {
  const { clock, events, controller } = createHarness({ ignoreClearTimeout: true });
  const key = flowPressKey(2);

  controller.press(key, {
    soundPitch: 64,
    velocity: 104,
    harmonyMode: 'rich',
    harmonyPitches: [67, 71],
  });

  clock.advanceBy(10);
  controller.release(key);

  clock.advanceBy(2); // t = 12ms: rapid re-press on the same Flow8 lane
  controller.press(key, {
    soundPitch: 64,
    velocity: 104,
    harmonyMode: 'rich',
    harmonyPitches: [68, 72],
  });

  // Advance past press #1's stale timers (14ms, 26ms) and press #2's h1 (26ms), releasing at 30ms.
  clock.advanceBy(18); // t = 30ms
  controller.release(key);
  clock.advanceBy(50); // t = 80ms: press #2's h2 (38ms) fires after release and must be ignored too!

  assert.deepEqual(noteOns(events), [
    { type: 'noteOn', timeMs: 0, pitch: 64, velocity: 104 },
    { type: 'noteOn', timeMs: 12, pitch: 64, velocity: 104 },
    { type: 'noteOn', timeMs: 26, pitch: 68, velocity: 40 },
  ]);
  assert.deepEqual(noteOffs(events), [
    { type: 'noteOff', timeMs: 10, pitch: 64 },
    { type: 'noteOff', timeMs: 30, pitch: 64 },
    { type: 'noteOff', timeMs: 30, pitch: 68 },
  ]);
  assertEveryNoteOnMatchedByNoteOff(events);
  assert.equal(clock.getPendingCount(), 0);
  assert.equal(controller.getPendingTimerCount(), 0);
});

test('Flow8 key path follows identical 10ms / 20ms / 35ms harmony cancellation lifecycle', () => {
  const { clock, events, controller } = createHarness();
  const lane0 = flowPressKey(0);
  const lane4 = flowPressKey(4);
  const lane5 = flowPressKey(5);

  // 10ms release on lane 0
  controller.press(lane0, {
    soundPitch: 60,
    velocity: 104,
    harmonyMode: 'rich',
    harmonyPitches: [64, 67],
  });
  clock.advanceBy(10);
  controller.release(lane0);

  // 20ms release on lane 4
  controller.press(lane4, {
    soundPitch: 67,
    velocity: 104,
    harmonyMode: 'rich',
    harmonyPitches: [71, 74],
  });
  clock.advanceBy(20);
  controller.release(lane4);

  // 35ms release on lane 5
  controller.press(lane5, {
    soundPitch: 69,
    velocity: 104,
    harmonyMode: 'rich',
    harmonyPitches: [72, 76],
  });
  clock.advanceBy(35);
  controller.release(lane5);
  clock.advanceBy(50);

  assert.deepEqual(noteOns(events), [
    { type: 'noteOn', timeMs: 0, pitch: 60, velocity: 104 },
    { type: 'noteOn', timeMs: 10, pitch: 67, velocity: 104 },
    { type: 'noteOn', timeMs: 24, pitch: 71, velocity: 40 },
    { type: 'noteOn', timeMs: 30, pitch: 69, velocity: 104 },
    { type: 'noteOn', timeMs: 44, pitch: 72, velocity: 40 },
    { type: 'noteOn', timeMs: 56, pitch: 76, velocity: 47 },
  ]);
  assert.deepEqual(noteOffs(events), [
    { type: 'noteOff', timeMs: 10, pitch: 60 },
    { type: 'noteOff', timeMs: 30, pitch: 67 },
    { type: 'noteOff', timeMs: 30, pitch: 71 },
    { type: 'noteOff', timeMs: 65, pitch: 69 },
    { type: 'noteOff', timeMs: 65, pitch: 72 },
    { type: 'noteOff', timeMs: 65, pitch: 76 },
  ]);
  assertEveryNoteOnMatchedByNoteOff(events);
  assert.equal(clock.getPendingCount(), 0);
  assert.equal(controller.getPendingTimerCount(), 0);
});

test('window blur / releaseAll clears all pending timers and releases only started notes', () => {
  const { clock, events, controller } = createHarness();

  // Normal key held 18ms at blur -> main + h1 started, h2 pending
  controller.press(normalPressKey(60), {
    soundPitch: 60,
    velocity: 108,
    harmonyMode: 'rich',
    harmonyPitches: [64, 67],
    group: 'user',
  });

  clock.advanceBy(10); // t = 10ms

  // Flow8 key held 8ms at blur -> only main started, both harmonies pending
  controller.press(flowPressKey(1), {
    soundPitch: 62,
    velocity: 104,
    harmonyMode: 'rich',
    harmonyPitches: [65, 69],
    group: 'user',
  });

  clock.advanceBy(8); // t = 18ms
  const released = controller.releaseAll('user');
  assert.equal(released, 2);

  clock.advanceBy(100);

  assert.deepEqual(noteOns(events), [
    { type: 'noteOn', timeMs: 0, pitch: 60, velocity: 108 },
    { type: 'noteOn', timeMs: 10, pitch: 62, velocity: 104 },
    { type: 'noteOn', timeMs: 14, pitch: 64, velocity: 41 },
  ]);
  assert.deepEqual(noteOffs(events), [
    { type: 'noteOff', timeMs: 18, pitch: 60 },
    { type: 'noteOff', timeMs: 18, pitch: 64 },
    { type: 'noteOff', timeMs: 18, pitch: 62 },
  ]);
  assertEveryNoteOnMatchedByNoteOff(events);
  assert.equal(clock.getPendingCount(), 0);
  assert.equal(controller.getPendingTimerCount(), 0);
  assert.equal(controller.getActivePressCount(), 0);
});

test('releaseAll without group releases both user and auto presses cleanly', () => {
  const { clock, events, controller } = createHarness();

  controller.press(normalPressKey(60), {
    soundPitch: 60,
    velocity: 108,
    harmonyMode: 'rich',
    harmonyPitches: [64, 67],
    group: 'user',
  });
  controller.press('auto:1', {
    soundPitch: 72,
    velocity: 96,
    harmonyMode: 'rich',
    harmonyPitches: [76, 79],
    group: 'auto',
  });

  clock.advanceBy(16); // both h1 voices have started; both h2 voices still pending
  assert.equal(controller.releaseAll('user'), 1);
  assert.equal(controller.getActivePressCount(), 1);
  assert.equal(clock.getPendingCount(), 1);

  assert.equal(controller.releaseAll(), 1);
  clock.advanceBy(50);

  assert.deepEqual(noteOns(events), [
    { type: 'noteOn', timeMs: 0, pitch: 60, velocity: 108 },
    { type: 'noteOn', timeMs: 0, pitch: 72, velocity: 96 },
    { type: 'noteOn', timeMs: 14, pitch: 64, velocity: 41 },
    { type: 'noteOn', timeMs: 14, pitch: 76, velocity: 36 },
  ]);
  assert.deepEqual(noteOffs(events), [
    { type: 'noteOff', timeMs: 16, pitch: 60 },
    { type: 'noteOff', timeMs: 16, pitch: 64 },
    { type: 'noteOff', timeMs: 16, pitch: 72 },
    { type: 'noteOff', timeMs: 16, pitch: 76 },
  ]);
  assertEveryNoteOnMatchedByNoteOff(events);
  assert.equal(clock.getPendingCount(), 0);
  assert.equal(controller.getPendingTimerCount(), 0);
});

test('harmony off and unpressed release leave zero timers and emit no stray noteOff', () => {
  const { clock, events, controller } = createHarness();

  assert.equal(controller.release(normalPressKey(61)), false);

  controller.press(normalPressKey(60), {
    soundPitch: 60,
    velocity: 0.8,
    harmonyMode: 'off',
    harmonyPitches: [64, 67],
  });
  assert.equal(clock.getPendingCount(), 0);

  clock.advanceBy(5);
  assert.equal(controller.release(normalPressKey(60)), true);
  assert.equal(controller.release(normalPressKey(60)), false);

  assert.deepEqual(events, [
    { type: 'noteOn', timeMs: 0, pitch: 60, velocity: 102 },
    { type: 'noteOff', timeMs: 5, pitch: 60 },
  ]);
  assert.equal(clock.getPendingCount(), 0);
  assert.equal(controller.getPendingTimerCount(), 0);
});

test('shared melody and harmony pitch releases only after its last owner in either order', () => {
  for (const first of ['A', 'B']) {
    const { clock, events, controller } = createHarness();
    controller.press('A', { soundPitch: 60, velocity: 90, harmonyMode: 'soft', harmonyPitches: [64] });
    clock.advanceBy(80);
    controller.press('B', { soundPitch: 64, velocity: 90, harmonyMode: 'off' });
    const offs = () => noteOffs(events).filter(e => e.pitch === 64).length;
    controller.release(first);
    assert.equal(offs(), 0);
    controller.releaseAll();
    assert.equal(offs(), 1);
    assert.equal(controller.getActivePressCount(), 0);
  }
});
