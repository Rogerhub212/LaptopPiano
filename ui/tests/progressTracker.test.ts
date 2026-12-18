import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ProgressTracker,
  computePlaybackProgressPct,
  normalizeProgressPct,
  progressMilestoneBucket,
} from '../src/utils/progressTracker.ts';

interface Deferred {
  promise: Promise<void>;
  resolve: () => void;
  reject: (err: unknown) => void;
}

function createDeferred(): Deferred {
  let resolve!: () => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

test('holding 99% for 120 frames saves at most once at 99% and once at 100%', async () => {
  const calls: Array<{ id: string; pct: number }> = [];
  const persisted: number[] = [];

  const tracker = new ProgressTracker({
    saveProgress: async (id, pct) => {
      calls.push({ id, pct });
    },
    onPersisted: (_id, pct) => {
      persisted.push(pct);
    },
  });

  // Case A: 90% already saved earlier -> 120 frames at 99% trigger ZERO writes, then 100% writes once
  tracker.seedSongProgress('song-a', 0);
  tracker.reportProgress('song-a', 90);
  await tracker.waitForIdle('song-a');
  assert.deepEqual(calls, [{ id: 'song-a', pct: 90 }]);

  for (let frame = 0; frame < 120; frame++) {
    tracker.reportPlaybackTime('song-a', 9.95, 10);
  }
  await tracker.waitForIdle('song-a');
  assert.equal(calls.length, 1);

  tracker.reportPlaybackTime('song-a', 10, 10);
  tracker.reportPlaybackTime('song-a', 10.2, 10);
  await tracker.waitForIdle('song-a');
  assert.deepEqual(calls, [
    { id: 'song-a', pct: 90 },
    { id: 'song-a', pct: 100 },
  ]);
  assert.deepEqual(persisted, [90, 100]);

  // Case B: jumping straight to 99% and holding 120 frames saves at most once at 99%, then once at 100%
  const callsB: number[] = [];
  const trackerB = new ProgressTracker({
    saveProgress: async (_id, pct) => {
      callsB.push(pct);
    },
  });
  for (let frame = 0; frame < 120; frame++) {
    trackerB.reportProgress('song-b', 99);
  }
  await trackerB.waitForIdle('song-b');
  assert.deepEqual(callsB, [99]);

  trackerB.reportProgress('song-b', 100);
  trackerB.reportProgress('song-b', 100);
  await trackerB.waitForIdle('song-b');
  assert.deepEqual(callsB, [99, 100]);
});

test('replaying a song with existing 80% progress up to 10% preserves 80% with zero downgrading writes', async () => {
  const diskStore = new Map<string, number>([['canon', 80]]);
  const calls: Array<{ id: string; pct: number }> = [];

  const tracker = new ProgressTracker({
    saveProgress: async (id, pct) => {
      calls.push({ id, pct });
      diskStore.set(id, Math.max(diskStore.get(id) ?? 0, pct));
    },
  });

  // Simulate reload initializing from persisted summary
  tracker.seedSongProgress('canon', diskStore.get('canon') ?? 0);

  for (const pct of [0, 3, 9, 10, 25, 50, 80, 85]) {
    tracker.reportProgress('canon', pct);
  }
  await tracker.waitForIdle('canon');

  assert.deepEqual(calls, []);
  assert.equal(diskStore.get('canon'), 80);
  assert.equal(tracker.getConfirmedProgress('canon'), 80);

  // Crossing 90% and completing 100% updates above 80%
  tracker.reportProgress('canon', 92);
  await tracker.waitForIdle('canon');
  tracker.reportProgress('canon', 100);
  await tracker.waitForIdle('canon');

  assert.deepEqual(calls, [
    { id: 'canon', pct: 92 },
    { id: 'canon', pct: 100 },
  ]);
  assert.equal(diskStore.get('canon'), 100);
});

test('crossing 10% buckets (9% -> 12% -> 18% -> 25% -> 100%) saves once per boundary', async () => {
  const calls: number[] = [];
  const tracker = new ProgressTracker({
    saveProgress: async (_id, pct) => {
      calls.push(pct);
    },
  });

  for (const pct of [9, 12, 18, 25, 100]) {
    tracker.reportProgress('elise', pct);
    await tracker.waitForIdle('elise');
  }

  assert.deepEqual(calls, [12, 25, 100]);
  assert.equal(tracker.getConfirmedProgress('elise'), 100);
});

test('deduplicates in-flight requests per song and coalesces higher targets sequentially', async () => {
  const deferredQueue: Array<{ id: string; pct: number; deferred: Deferred }> = [];
  let activeCalls = 0;
  let maxConcurrent = 0;

  const tracker = new ProgressTracker({
    saveProgress: async (id, pct) => {
      activeCalls += 1;
      maxConcurrent = Math.max(maxConcurrent, activeCalls);
      const deferred = createDeferred();
      deferredQueue.push({ id, pct, deferred });
      try {
        await deferred.promise;
      } finally {
        activeCalls -= 1;
      }
    },
  });

  // Trigger first milestone 12% (in-flight)
  assert.equal(tracker.reportProgress('s1', 12), true);
  assert.equal(deferredQueue.length, 1);
  assert.equal(deferredQueue[0].pct, 12);

  // While 12% is in-flight, 15% (same bucket) is ignored, 24% -> 35% -> 100% coalesce into one queued save
  assert.equal(tracker.reportProgress('s1', 15), false);
  assert.equal(tracker.reportProgress('s1', 24), true);
  assert.equal(tracker.reportProgress('s1', 35), true);
  assert.equal(tracker.reportProgress('s1', 36), false);
  assert.equal(tracker.reportProgress('s1', 100), true);
  assert.equal(deferredQueue.length, 1);

  // Another song s2 can still start independently
  assert.equal(tracker.reportProgress('s2', 10), true);
  assert.equal(deferredQueue.length, 2);
  assert.equal(deferredQueue[1].id, 's2');

  // Resolve s1's 12% -> automatically flushes coalesced 100% for s1
  deferredQueue[0].deferred.resolve();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(deferredQueue.length, 3);
  assert.deepEqual(
    deferredQueue.map((d) => ({ id: d.id, pct: d.pct })),
    [
      { id: 's1', pct: 12 },
      { id: 's2', pct: 10 },
      { id: 's1', pct: 100 },
    ],
  );

  deferredQueue[1].deferred.resolve();
  deferredQueue[2].deferred.resolve();
  await tracker.waitForIdle();

  assert.equal(tracker.getConfirmedProgress('s1'), 100);
  assert.equal(tracker.getConfirmedProgress('s2'), 10);
  assert.equal(maxConcurrent, 2); // at most 1 per song (s1 and s2)
});

test('failure coalesces 60 frames and retries completion after playback stops', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const attempts: number[] = [];
  const errors: number[] = [];
  const tracker = new ProgressTracker({
    saveProgress: async (_, pct) => {
      attempts.push(pct);
      if (attempts.length < 3) throw new Error('disk');
    },
    onError: (_, pct) => errors.push(pct),
  });
  for (let i = 0; i < 60; i++) {
    tracker.reportProgress('song', 12);
    await tracker.waitForIdle();
    t.mock.timers.tick(16);
  }
  assert.deepEqual(attempts, [12]);
  tracker.reportProgress('song', 100);
  t.mock.timers.tick(40);
  await tracker.waitForIdle();
  assert.equal(tracker.getConfirmedProgress('song'), 0);
  t.mock.timers.tick(2000);
  await tracker.waitForIdle();
  assert.deepEqual(attempts, [12, 100, 100]);
  assert.deepEqual(errors, [12]);
  assert.equal(tracker.getConfirmedProgress('song'), 100);
});

test('persistent failure has bounded retries and deleting a song cancels pending work', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const attempts: string[] = [];
  const tracker = new ProgressTracker({
    saveProgress: async id => { attempts.push(id); throw new Error('disk'); },
  });
  tracker.reportProgress('gone', 40);
  tracker.reportProgress('keep', 80);
  await tracker.waitForIdle();
  tracker.forgetSong('gone');
  for (const ms of [1000, 2000, 4000, 5000]) {
    t.mock.timers.tick(ms);
    await tracker.waitForIdle();
  }
  tracker.reportProgress('keep', 90);
  assert.deepEqual(attempts, ['gone', 'keep', 'keep', 'keep', 'keep']);
});

test('in-flight failure retries higher queued target and non-finite inputs are ignored', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const first = createDeferred();
  let callIdx = 0;
  const recorded: number[] = [];

  const tracker = new ProgressTracker({
    saveProgress: async (_id, pct) => {
      callIdx += 1;
      recorded.push(pct);
      if (callIdx === 1) {
        await first.promise;
      }
    },
  });

  tracker.reportProgress('song', 12);
  tracker.reportProgress('song', 45);
  first.reject(new Error('transient io error'));
  await tracker.waitForIdle('song');

  t.mock.timers.tick(1000);
  await tracker.waitForIdle();
  assert.deepEqual(recorded, [12, 45]);
  assert.equal(tracker.getConfirmedProgress('song'), 45);

  // Non-finite and clamping helpers
  assert.equal(normalizeProgressPct(Number.NaN), null);
  assert.equal(normalizeProgressPct(Number.POSITIVE_INFINITY), null);
  assert.equal(normalizeProgressPct(-5), 0);
  assert.equal(normalizeProgressPct(130), 100);
  assert.equal(computePlaybackProgressPct(9.99, 10), 99);
  assert.equal(computePlaybackProgressPct(10, 10), 100);
  assert.equal(progressMilestoneBucket(99), 90);
  assert.equal(progressMilestoneBucket(100), 100);
  assert.equal(tracker.reportProgress('song', Number.NaN), false);
});
