import assert from 'node:assert/strict';
import test from 'node:test';
import type { LayoutMode } from '../src/types/music.ts';
import {
  ImportSelectionGuard,
  MonotonicRequestGuard,
  SongSwitchCoordinator,
  type SongLoadRequest,
} from '../src/utils/songSwitchGuard.ts';

interface FakeSong {
  id: string;
  title: string;
  layout: LayoutMode;
  notes: number[];
  soundBank: string;
}

interface DeferredSong {
  promise: Promise<FakeSong>;
  resolve: (song: FakeSong) => void;
  reject: (err: unknown) => void;
}

function createDeferredSong(): DeferredSong {
  let resolve!: (song: FakeSong) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<FakeSong>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function createSwitchHarness() {
  const pending = new Map<string, DeferredSong>();
  const state = {
    title: null as string | null,
    songId: null as string | null,
    layout: 'flow' as LayoutMode,
    notes: [] as number[],
    soundBank: null as string | null,
    allNotesOffCalls: 0,
    clearTimersCalls: 0,
    toastError: null as string | null,
    appliedHistory: [] as string[],
  };

  const coordinator = new SongSwitchCoordinator<FakeSong>({
    loadSong: (id, layout, track) => {
      const key = `${id}:${layout}:${track ?? 'all'}`;
      const deferred = createDeferredSong();
      pending.set(key, deferred);
      return deferred.promise;
    },
    applyLoadedSong: (song: FakeSong, req: SongLoadRequest) => {
      state.clearTimersCalls += 1;
      state.allNotesOffCalls += 1;
      state.songId = song.id;
      state.title = song.title;
      state.layout = req.layout;
      state.notes = song.notes;
      state.soundBank = song.soundBank;
      state.appliedHistory.push(`${song.id}:${req.layout}`);
    },
    onError: (err: unknown) => {
      state.toastError = err instanceof Error ? err.message : String(err);
    },
  });

  return { pending, state, coordinator };
}

test('select A then B where B finishes before A: B wins and stale A never calls AllOff or overwrites B', async () => {
  const { pending, state, coordinator } = createSwitchHarness();

  const reqA = coordinator.load({ id: 'songA', layout: 'flow', track: null, autoPlay: false });
  const reqB = coordinator.load({ id: 'songB', layout: 'flow', track: null, autoPlay: false });

  const defA = pending.get('songA:flow:all')!;
  const defB = pending.get('songB:flow:all')!;

  // B resolves first
  defB.resolve({
    id: 'songB',
    title: 'Song B',
    layout: 'flow',
    notes: [72, 74, 76],
    soundBank: 'grand-b',
  });
  assert.equal(await reqB, true);
  assert.equal(state.allNotesOffCalls, 1);
  assert.equal(state.clearTimersCalls, 1);

  // Stale A resolves second -> must be ignored completely
  defA.resolve({
    id: 'songA',
    title: 'Song A',
    layout: 'flow',
    notes: [60, 62, 64],
    soundBank: 'grand-a',
  });
  assert.equal(await reqA, false);

  assert.equal(state.songId, 'songB');
  assert.equal(state.title, 'Song B');
  assert.deepEqual(state.notes, [72, 74, 76]);
  assert.equal(state.soundBank, 'grand-b');
  assert.equal(state.allNotesOffCalls, 1);
  assert.equal(state.clearTimersCalls, 1);
  assert.deepEqual(state.appliedHistory, ['songB:flow']);
});

test('rapid layout switching Flow8 -> White21 -> Chromatic36 out-of-order always ends on final layout', async () => {
  const { pending, state, coordinator } = createSwitchHarness();

  const pFlow = coordinator.load({ id: 'canon', layout: 'flow', track: 0, autoPlay: false });
  const p21 = coordinator.load({ id: 'canon', layout: '21', track: 0, autoPlay: false });
  const p36 = coordinator.load({ id: 'canon', layout: '36', track: 0, autoPlay: false });

  // Case 1: 36 resolves first, then flow, then 21
  pending.get('canon:36:0')!.resolve({
    id: 'canon',
    title: 'Canon (Chromatic36)',
    layout: '36',
    notes: [61, 66, 68],
    soundBank: 'canon-36',
  });
  assert.equal(await p36, true);

  pending.get('canon:flow:0')!.resolve({
    id: 'canon',
    title: 'Canon (Flow8)',
    layout: 'flow',
    notes: [60, 64, 67],
    soundBank: 'canon-flow',
  });
  assert.equal(await pFlow, false);

  pending.get('canon:21:0')!.resolve({
    id: 'canon',
    title: 'Canon (White21)',
    layout: '21',
    notes: [60, 65, 67],
    soundBank: 'canon-21',
  });
  assert.equal(await p21, false);

  assert.equal(state.layout, '36');
  assert.equal(state.title, 'Canon (Chromatic36)');
  assert.deepEqual(state.notes, [61, 66, 68]);
  assert.equal(state.soundBank, 'canon-36');
  assert.equal(state.allNotesOffCalls, 1);

  // Case 2: 21 resolves first, then 36, then stale flow
  const h2 = createSwitchHarness();
  const rFlow = h2.coordinator.load({ id: 'canon', layout: 'flow', track: null, autoPlay: false });
  const r21 = h2.coordinator.load({ id: 'canon', layout: '21', track: null, autoPlay: false });
  const r36 = h2.coordinator.load({ id: 'canon', layout: '36', track: null, autoPlay: false });

  h2.pending.get('canon:21:all')!.resolve({
    id: 'canon',
    title: 'Canon (White21)',
    layout: '21',
    notes: [60, 65],
    soundBank: 'canon-21',
  });
  assert.equal(await r21, false); // already superseded by r36!

  h2.pending.get('canon:36:all')!.resolve({
    id: 'canon',
    title: 'Canon (Chromatic36)',
    layout: '36',
    notes: [61, 66],
    soundBank: 'canon-36',
  });
  assert.equal(await r36, true);

  h2.pending.get('canon:flow:all')!.resolve({
    id: 'canon',
    title: 'Canon (Flow8)',
    layout: 'flow',
    notes: [60, 64],
    soundBank: 'canon-flow',
  });
  assert.equal(await rFlow, false);

  assert.equal(h2.state.layout, '36');
  assert.deepEqual(h2.state.notes, [61, 66]);
  assert.equal(h2.state.allNotesOffCalls, 1);
});

test('stale request A rejecting after B succeeds does NOT overwrite B state or error toast', async () => {
  const { pending, state, coordinator } = createSwitchHarness();

  const reqA = coordinator.load({ id: 'songA', layout: 'flow', track: null, autoPlay: false });
  const reqB = coordinator.load({ id: 'songB', layout: '36', track: null, autoPlay: false });

  pending.get('songB:36:all')!.resolve({
    id: 'songB',
    title: 'Song B',
    layout: '36',
    notes: [61, 63],
    soundBank: 'grand-b',
  });
  assert.equal(await reqB, true);

  // Stale A rejects last
  pending.get('songA:flow:all')!.reject(new Error('disk read timeout for A'));
  assert.equal(await reqA, false);

  assert.equal(state.songId, 'songB');
  assert.equal(state.title, 'Song B');
  assert.equal(state.toastError, null);

  // Meanwhile, a latest request failing DOES surface the error toast
  const reqC = coordinator.load({ id: 'songC', layout: 'flow', track: null, autoPlay: false });
  pending.get('songC:flow:all')!.reject(new Error('corrupt midi C'));
  assert.equal(await reqC, false);
  assert.equal(state.toastError, 'corrupt midi C');
  assert.equal(state.songId, 'songB');
});

test('invalidate ignores in-flight responses on unmount and MonotonicRequestGuard tracks tokens strictly', async () => {
  const guard = new MonotonicRequestGuard();
  const s1 = guard.nextRequest();
  const s2 = guard.nextRequest();
  assert.equal(guard.isLatest(s1), false);
  assert.equal(guard.isLatest(s2), true);
  guard.invalidate();
  assert.equal(guard.isLatest(s2), false);

  const { pending, state, coordinator } = createSwitchHarness();
  const req = coordinator.load({ id: 'songA', layout: 'flow', track: null, autoPlay: false });
  coordinator.invalidate();
  pending.get('songA:flow:all')!.resolve({
    id: 'songA',
    title: 'Song A',
    layout: 'flow',
    notes: [60],
    soundBank: 'grand-a',
  });
  assert.equal(await req, false);
  assert.equal(state.songId, null);
  assert.equal(state.allNotesOffCalls, 0);
});

test('manual selection during import or refresh prevents stale auto-load but keeps the library fresh', async () => {
  const guard = new ImportSelectionGuard();
  let refreshes = 0;
  let loads = 0;
  const select = async () => { loads++; return true; };
  const first = guard.begin();
  guard.invalidate();
  assert.equal(await guard.finish(first, async () => refreshes++, select), false);
  const second = guard.begin();
  const pending = guard.finish(second, async () => refreshes++, select);
  guard.invalidate();
  assert.equal(await pending, false);
  assert.equal(refreshes, 2);
  assert.equal(loads, 0);
});

test('out-of-order transcription jobs only select the newest once', async () => {
  const guard = new ImportSelectionGuard();
  const a = guard.begin();
  const b = guard.begin();
  const selected: string[] = [];
  const finish = (id: string) => guard.finish(id, async () => {}, async () => {
    selected.push(id);
    return true;
  });
  assert.equal(await finish(b), true);
  assert.equal(await finish(a), false);
  assert.equal(await finish(b), false);
  assert.deepEqual(selected, [b]);
});
