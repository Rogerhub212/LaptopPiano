import assert from 'node:assert/strict';
import test from 'node:test';
import { albumStats, cardDef } from '../src/components/cards/cardFlow.ts';
import { albumCardList } from '../src/components/cards/certView.ts';
import {
  albumAchievementsWithoutPending,
  createUnlockQueue,
  KEY_GUARD_MS,
  TIER_TIMING,
  UNLOCK_DELAY_MS,
} from '../src/components/cards/unlockQueue.ts';
import type { AchievementEntry } from '../src/types/records.ts';
import { CARD_DEFS } from '../src/utils/cards.ts';

const ofTier = (tier: string) => CARD_DEFS.filter((d) => d.tier === tier).map((d) => d.id);
const [bronzeA, bronzeB, bronzeC] = ofTier('bronze');
const [silver, silverB] = ofTier('silver');
const [gold, goldB] = ofTier('gold');
const T0 = 10_000;

function opened(ids: string[], reduced = false) {
  const q = createUnlockQueue({ reduced: () => reduced });
  q.enqueue(ids, { source: 'result', now: T0 });
  q.tick(T0 + UNLOCK_DELAY_MS);
  q.shown(q.view!.key, T0 + UNLOCK_DELAY_MS);
  return { q, at: T0 + UNLOCK_DELAY_MS };
}

test('cards open 1.2 s after the result page, counted from when it appeared', () => {
  const q = createUnlockQueue();
  q.enqueue([gold], { source: 'result', now: T0 + 500, since: T0 });
  assert.equal(q.wakeAt, T0 + UNLOCK_DELAY_MS);
  q.tick(T0 + UNLOCK_DELAY_MS - 1);
  assert.equal(q.view, null);
  q.tick(T0 + UNLOCK_DELAY_MS);
  assert.equal(q.view?.id, gold);
  assert.equal(q.view?.phase, 'show');
});

test('one at a time by tier then album order, duplicates once', () => {
  const ids = ['card_36', 'card_37', gold, bronzeB, silver, 'card_35', bronzeA, bronzeA, 'nope'];
  const { q } = opened(ids);
  const seen: string[] = [];
  let now = T0 + UNLOCK_DELAY_MS;
  while (q.view) {
    seen.push(q.view.id);
    assert.equal(q.view.waiting, 7 - seen.length);
    now += KEY_GUARD_MS;
    assert.equal(q.press(now, { key: true }), 'settled');
    assert.equal(q.press(now, { key: true }), 'leaving');
    now = q.wakeAt!;
    q.tick(now);
    if (q.view) q.shown(q.view.key, now);
  }
  assert.deepEqual(seen, [bronzeA, bronzeB, silver, gold, 'card_35', 'card_37', 'card_36']);
});

test('keys are ignored for 350 ms and while repeating; clicks are not', () => {
  const { q, at } = opened([gold, goldB]);
  assert.equal(q.press(at + KEY_GUARD_MS - 1, { key: true }), 'ignored');
  assert.equal(q.press(at + 1000, { key: true, repeat: true }), 'ignored');
  assert.equal(q.view?.phase, 'show');
  assert.equal(q.press(at + 10, { key: false }), 'settled');
  assert.equal(q.press(at + 20, { key: false }), 'leaving');
  assert.equal(q.press(at + 30, { key: false }), 'ignored');
  const next = q.wakeAt!;
  assert.equal(next, at + 20 + TIER_TIMING.gold.leave);
  q.tick(next);
  assert.equal(q.view?.id, goldB);
  assert.equal(q.press(next + 900, { key: true }), 'ignored', 'not painted yet, however long it takes');
  q.shown(q.view!.key - 1, next + 900);
  assert.equal(q.press(next + 1300, { key: true }), 'ignored', 'the card before does not count');
  q.shown(q.view!.key, next + 1300);
  q.shown(q.view!.key, next + 1600);
  assert.equal(q.press(next + 1300 + KEY_GUARD_MS - 1, { key: true }), 'ignored', 'each card has its own guard');
  assert.equal(q.press(next + 1300 + KEY_GUARD_MS, { key: true }), 'settled');
});

test('gold, bronze, and silver settle by themselves and wait until clicked or pressed', () => {
  const g = opened([gold]);
  g.q.tick(g.at + TIER_TIMING.gold.settle);
  assert.equal(g.q.view?.phase, 'settled');
  assert.equal(g.q.wakeAt, null);

  for (const id of [bronzeA, silver]) {
    assert.equal(TIER_TIMING[cardDef(id)!.tier].autoLeave, null);
    const c = opened([id]);
    c.q.tick(c.at + TIER_TIMING[cardDef(id)!.tier].settle);
    assert.equal(c.q.view?.phase, 'settled');
    assert.equal(c.q.wakeAt, null);
    c.q.tick(c.at + 60_000);
    assert.equal(c.q.view?.id, id);
    assert.equal(c.q.view?.phase, 'settled');
  }
});

test('a prism show starts when its scene is ready, and can be left while loading', () => {
  const { q, at } = opened(['card_37']);
  assert.equal(q.wakeAt, null);
  q.started(q.view!.key + 1, at + 700);
  assert.equal(q.wakeAt, null, 'a stale scene does not start it');
  q.started(q.view!.key, at + 800);
  q.started(q.view!.key, at + 900);
  assert.equal(q.wakeAt, at + 800 + TIER_TIMING.prism.settle);

  const stuck = opened(['card_37']);
  assert.equal(stuck.q.press(stuck.at + 400, { key: true }), 'settled');
  assert.equal(stuck.q.press(stuck.at + 500, { key: true }), 'leaving');
  stuck.q.tick(stuck.q.wakeAt!);
  assert.equal(stuck.q.view, null);
});

test('a scene that fails goes to its settled card and is collected the usual way', () => {
  const { q, at } = opened(['card_36', gold]);
  q.press(at + 400, { key: true });
  q.press(at + 400, { key: true });
  q.tick(q.wakeAt!);
  assert.equal(q.view?.id, 'card_36');
  q.shown(q.view!.key, at + 2000);
  q.settle(q.view!.key - 1, at + 3000);
  assert.equal(q.view?.phase, 'show');
  q.settle(q.view!.key, at + 3000);
  assert.equal(q.view?.phase, 'settled');
  assert.equal(q.has('result'), true);
  assert.equal(q.press(at + 3100, { key: true }), 'leaving');
  q.tick(q.wakeAt!);
  assert.equal(q.has('result'), false);
});

test('reduced motion: every tier is settled from the first frame', () => {
  for (const id of [bronzeA, silver, gold, 'card_37', 'card_36']) {
    const { q, at } = opened([id], true);
    assert.equal(q.view?.phase, 'settled', id);
    assert.equal(q.press(at + KEY_GUARD_MS, { key: true }), 'leaving', id);
  }
});

test('nothing opens while playing; playing drops the card on screen, not the ones waiting', () => {
  const q = createUnlockQueue();
  q.setBusy(true, T0);
  q.enqueue([gold, goldB], { source: 'work', now: T0 });
  q.tick(T0 + 60_000);
  assert.equal(q.view, null);
  assert.equal(q.wakeAt, null);
  q.setBusy(false, T0 + 60_000);
  assert.equal(q.wakeAt, T0 + 60_000 + UNLOCK_DELAY_MS);
  q.tick(q.wakeAt!);
  assert.equal(q.view?.id, gold);
  q.setBusy(true, T0 + 70_000);
  assert.equal(q.view, null);
  q.setBusy(false, T0 + 80_000);
  q.tick(q.wakeAt!);
  assert.equal(q.view?.id, goldB);
});

test('freestyle playing pushes the opening back', () => {
  const q = createUnlockQueue();
  q.enqueue([bronzeA], { source: 'work', now: T0 });
  q.touch(T0 + 1000);
  assert.equal(q.wakeAt, T0 + 1000 + UNLOCK_DELAY_MS);
});

test('closing the result drops its cards only; switching songs drops all', () => {
  const q = createUnlockQueue();
  q.enqueue([bronzeA], { source: 'result', now: T0 });
  q.enqueue([gold], { source: 'work', now: T0 });
  q.tick(T0 + UNLOCK_DELAY_MS);
  assert.equal(q.view?.id, bronzeA);
  q.cancel('result');
  assert.equal(q.view, null);
  q.tick(q.wakeAt!);
  assert.equal(q.view?.id, gold);
  q.cancel();
  assert.equal(q.view, null);
  assert.equal(q.wakeAt, null);
});

test('the view says when a card is not on disk yet', () => {
  const q = createUnlockQueue();
  q.enqueue([gold], { source: 'result', now: T0, unsaved: true });
  q.tick(T0 + UNLOCK_DELAY_MS);
  assert.equal(q.view?.unsaved, true);
  assert.equal(q.view?.tier, cardDef(gold)?.tier);
});

test('after exit, next card waits for its notBefore and latest touch without stalling wakeAt', () => {
  const q = createUnlockQueue();
  q.enqueue([bronzeA], { source: 'result', now: T0 });
  const tOpen = T0 + UNLOCK_DELAY_MS;
  q.tick(tOpen);
  assert.equal(q.view?.id, bronzeA);
  q.shown(q.view!.key, tOpen);

  // Enqueue a second card whose notBefore is later than bronzeA's exit time.
  const tWork = tOpen + 500;
  q.enqueue([gold], { source: 'work', now: tWork });
  const tDismiss = tOpen + 3750;
  const tExitDone = tDismiss + TIER_TIMING.bronze.leave;
  assert.ok(tWork + UNLOCK_DELAY_MS < tExitDone);

  // Touch freestyle while bronzeA is active; its wait extends past tExitDone.
  const tTouch = tExitDone - 200;
  q.touch(tTouch);
  const tDueAfterTouch = tTouch + UNLOCK_DELAY_MS;

  q.tick(tOpen + TIER_TIMING.bronze.settle);
  assert.equal(q.press(tDismiss, { key: true }), 'leaving');
  assert.equal(q.view?.phase, 'leaving');
  q.tick(tExitDone);
  assert.equal(q.view, null);
  assert.equal(q.wakeAt, tDueAfterTouch);

  q.tick(tDueAfterTouch - 1);
  assert.equal(q.view, null);
  q.tick(tDueAfterTouch);
  assert.equal(q.view?.id, gold);

  // Also verify notBefore alone delays the next card after a quick press-dismiss.
  const q2 = createUnlockQueue();
  q2.enqueue([gold], { source: 'result', now: T0 });
  q2.tick(tOpen);
  q2.shown(q2.view!.key, tOpen);
  q2.press(tOpen + KEY_GUARD_MS, { key: true });
  q2.press(tOpen + KEY_GUARD_MS, { key: true });
  const leaveDone = q2.wakeAt!;
  const laterEnqueue = leaveDone - 100;
  q2.enqueue([goldB], { source: 'work', now: laterEnqueue });
  q2.tick(leaveDone);
  assert.equal(q2.view, null);
  assert.equal(q2.wakeAt, laterEnqueue + UNLOCK_DELAY_MS);
  q2.tick(q2.wakeAt!);
  assert.equal(q2.view?.id, goldB);
});

test('earlier card is not blocked by a later card notBefore and opens immediately when due', () => {
  const q = createUnlockQueue();
  q.enqueue([bronzeA], { source: 'result', now: T0 });
  q.enqueue([gold], { source: 'work', now: T0 + 3_500 });
  assert.equal(q.wakeAt, T0 + UNLOCK_DELAY_MS);
  q.tick(T0 + UNLOCK_DELAY_MS);
  assert.equal(q.view?.id, bronzeA);
  q.shown(q.view!.key, T0 + UNLOCK_DELAY_MS);

  q.tick(T0 + UNLOCK_DELAY_MS + TIER_TIMING.bronze.settle);
  assert.equal(q.press(T0 + UNLOCK_DELAY_MS + 3_750, { key: true }), 'leaving');
  const exitDone = q.wakeAt!;
  q.tick(exitDone);
  assert.equal(q.view?.id, gold);
});

test('corner cards advance one by one with accurate counters and zero counters on gold/prism', () => {
  const { q, at } = opened([bronzeA, silver, gold]);
  let now = at;

  assert.deepEqual(
    [q.view?.id, q.view?.cornerIndex, q.view?.cornerTotal, q.view?.cornerRemaining],
    [bronzeA, 1, 2, 2],
  );
  q.tick(now + TIER_TIMING.bronze.settle);
  assert.equal(q.view?.phase, 'settled');
  now += TIER_TIMING.bronze.settle;
  assert.equal(q.press(now, { key: true }), 'leaving');
  now = q.wakeAt!;
  q.tick(now);
  q.shown(q.view!.key, now);

  assert.deepEqual(
    [q.view?.id, q.view?.cornerIndex, q.view?.cornerTotal, q.view?.cornerRemaining],
    [silver, 2, 2, 1],
  );
  assert.equal(q.press(now + 10, { key: false }), 'settled');
  assert.equal(q.press(now + 20, { key: false }), 'leaving');
  now = q.wakeAt!;
  q.tick(now);

  assert.deepEqual(
    [q.view?.id, q.view?.cornerIndex, q.view?.cornerTotal, q.view?.cornerRemaining],
    [gold, 0, 0, 0],
  );
});

test('expandAll is unavailable for a single corner card, on the last corner card, or on gold/prism', () => {
  const single = opened([bronzeA, gold]);
  assert.equal(single.q.view?.cornerRemaining, 1);
  assert.equal(single.q.expandAll(single.at + 100), false);
  assert.equal(single.q.overview, null);

  const pair = opened([bronzeA, bronzeB]);
  assert.equal(pair.q.view?.cornerRemaining, 2);
  assert.equal(pair.q.press(pair.at + 10, { key: false }), 'settled');
  assert.equal(pair.q.press(pair.at + 20, { key: false }), 'leaving');
  assert.equal(pair.q.expandAll(pair.at + 30), false, 'cannot expand while leaving');
  pair.q.tick(pair.q.wakeAt!);
  assert.equal(pair.q.view?.id, bronzeB);
  assert.equal(pair.q.view?.cornerRemaining, 1);
  assert.equal(pair.q.expandAll(pair.at + 1000), false, 'cannot expand on the last corner card');

  const goldOnly = opened([gold, goldB]);
  assert.equal(goldOnly.q.expandAll(goldOnly.at + 100), false);
});

test('expandAll gathers seen + remaining corner cards, preserves pending gold/prism, and continues to gold/prism', () => {
  const { q, at } = opened([bronzeA, bronzeB, silver, gold, 'card_37']);
  let now = at;

  assert.equal(q.isPending('result', gold), true);
  assert.equal(q.isPending('result', 'card_37'), true);

  assert.equal(q.press(now + 10, { key: false }), 'settled');
  assert.equal(q.press(now + 20, { key: false }), 'leaving');
  now = q.wakeAt!;
  q.tick(now);
  assert.equal(q.view?.id, bronzeB);
  assert.equal(q.view?.cornerIndex, 2);
  assert.equal(q.view?.cornerTotal, 3);
  assert.equal(q.view?.cornerRemaining, 2);

  assert.equal(q.expandAll(now + 50), true);
  assert.equal(q.view, null);
  assert.equal(q.wakeAt, null);
  assert.deepEqual(q.overview?.ids, [bronzeA, bronzeB, silver]);
  assert.equal(q.overview?.unrevealedGold, 1);
  assert.equal(q.overview?.unrevealedPrism, 1);
  assert.equal(q.isPending('result', gold), true);
  assert.equal(q.isPending('result', 'card_37'), true);

  q.closeOverview(now + 500);
  assert.equal(q.overview, null);
  assert.equal(q.view?.id, gold);
  assert.equal(q.isPending('result', bronzeA), false);
  assert.equal(q.isPending('result', bronzeB), false);
  assert.equal(q.isPending('result', silver), false);
  assert.equal(q.isPending('result', gold), true, 'gold stays pending until its popup finishes');
  assert.equal(q.isPending('result', 'card_37'), true);

  assert.equal(q.press(now + 510, { key: false }), 'settled');
  assert.equal(q.press(now + 520, { key: false }), 'leaving');
  assert.equal(q.isPending('result', gold), true, 'still leaving');
  now = q.wakeAt!;
  q.tick(now);
  assert.equal(q.isPending('result', gold), false);
  assert.equal(q.view?.id, 'card_37');
  assert.equal(q.isPending('result', 'card_37'), true);
});

test('mid-queue cancel(result) clears result corner/overview state without dropping work cards', () => {
  const q = createUnlockQueue();
  q.enqueue([bronzeA, bronzeB, bronzeC, gold], { source: 'result', now: T0 });
  q.enqueue([silver], { source: 'work', now: T0 + 100 });
  const tOpen = T0 + UNLOCK_DELAY_MS;
  q.tick(tOpen);
  assert.equal(q.view?.id, bronzeA);
  assert.equal(q.press(tOpen + 10, { key: false }), 'settled');
  assert.equal(q.press(tOpen + 20, { key: false }), 'leaving');
  const t2 = q.wakeAt!;
  q.tick(t2);
  assert.equal(q.view?.id, bronzeB);

  assert.equal(q.expandAll(t2 + 50), true);
  assert.ok(q.overview);
  q.cancel('result');
  assert.equal(q.overview, null);
  assert.equal(q.view, null);
  assert.equal(q.has('result'), false);
  assert.equal(q.has('work'), true);
  q.tick(q.wakeAt!);
  assert.equal(q.view?.id, silver);
  assert.equal(q.view?.cornerIndex, 1);
  assert.equal(q.view?.cornerTotal, 1);
});

test('consecutive runs do not leak seenCorner or overview cards across runs', () => {
  const q = createUnlockQueue();
  q.enqueue([bronzeA, bronzeB], { source: 'result', now: T0 });
  let now = T0 + UNLOCK_DELAY_MS;
  q.tick(now);
  assert.equal(q.press(now + 10, { key: false }), 'settled');
  assert.equal(q.press(now + 20, { key: false }), 'leaving');
  now = q.wakeAt!;
  q.tick(now);
  assert.equal(q.view?.id, bronzeB);

  q.cancel('result');
  assert.equal(q.view, null);

  const tRun2 = now + 2000;
  q.enqueue([silver, silverB], { source: 'result', now: tRun2 });
  q.tick(tRun2 + UNLOCK_DELAY_MS);
  assert.deepEqual([q.view?.id, q.view?.cornerIndex, q.view?.cornerTotal], [silver, 1, 2]);
  assert.equal(q.expandAll(tRun2 + UNLOCK_DELAY_MS + 50), true);
  assert.deepEqual(q.overview?.ids, [silver, silverB]);
});

test('closeOverview respects notBefore and touch delays via nextStart even for same-source cards', () => {
  const q = createUnlockQueue();
  q.enqueue([bronzeA, bronzeB], { source: 'result', now: T0 });
  const tOpen = T0 + UNLOCK_DELAY_MS;
  q.tick(tOpen);
  assert.equal(q.expandAll(tOpen + 50), true);
  assert.ok(q.overview);

  // A new gold card from the same source arrives while the overview modal is open.
  const tNewCard = tOpen + 200;
  q.enqueue([gold], { source: 'result', now: tNewCard });
  const tClose = tOpen + 500;
  q.closeOverview(tClose);

  assert.equal(q.overview, null);
  assert.equal(q.view, null, 'new same-source card must still wait for its notBefore');
  assert.equal(q.wakeAt, tNewCard + UNLOCK_DELAY_MS);
  q.tick(tNewCard + UNLOCK_DELAY_MS - 1);
  assert.equal(q.view, null);
  q.tick(tNewCard + UNLOCK_DELAY_MS);
  assert.equal(q.view?.id, gold);

  // Freestyle touch during overview also delays the next card via nextStart().
  const q2 = createUnlockQueue();
  q2.enqueue([bronzeA, bronzeB, gold], { source: 'result', now: T0 });
  q2.tick(tOpen);
  assert.equal(q2.expandAll(tOpen + 50), true);
  const tTouch = tOpen + 400;
  q2.touch(tTouch);
  q2.closeOverview(tOpen + 500);
  assert.equal(q2.view, null);
  assert.equal(q2.wakeAt, tTouch + UNLOCK_DELAY_MS);
  q2.tick(tTouch + UNLOCK_DELAY_MS);
  assert.equal(q2.view?.id, gold);
});

test('albumAchievementsWithoutPending hides queued/active gold and prism cards for both sources until collected', () => {
  const q = createUnlockQueue();
  q.setBusy(true, T0);
  const sourceAchievements: Record<string, AchievementEntry> = {
    [bronzeA]: { unlocked_at: 100 },
    [silver]: { unlocked_at: 101 },
    [gold]: { unlocked_at: 102, cert: { score: 95, stars: 3 } },
    [goldB]: { unlocked_at: 103 },
    card_36: { unlocked_at: 104 },
    card_37: { unlocked_at: 105 },
  };
  const snapshot = structuredClone(sourceAchievements);

  q.enqueue([gold, bronzeA], { source: 'result', now: T0 });
  q.enqueue(['card_36', 'card_37', silver], { source: 'work', now: T0 + 10 });

  const whileBusy = albumAchievementsWithoutPending(sourceAchievements, q);
  assert.deepEqual(Object.keys(whileBusy).sort(), [bronzeA, goldB, silver].sort());
  assert.deepEqual(sourceAchievements, snapshot, 'original achievements object is not mutated');

  const stats = albumStats(Object.keys(whileBusy));
  assert.equal(stats.owned, 3);
  assert.equal(stats.complete, false);
  assert.equal(stats.byTier.gold.owned, 1);
  assert.equal(stats.byTier.prism.owned, 0);
  const albumCards = albumCardList(whileBusy, 'zh');
  assert.equal(albumCards.find((c) => c.displayNo === cardDef(gold)!.displayNo)?.owned, false);
  assert.equal(albumCards.find((c) => c.displayNo === cardDef('card_37')!.displayNo)?.owned, false);

  q.setBusy(false, T0 + 100);
  let now = T0 + 100 + UNLOCK_DELAY_MS;
  q.tick(now);
  assert.equal(q.view?.id, bronzeA);
  assert.equal(q.press(now + 10, { key: false }), 'settled');
  assert.equal(q.press(now + 20, { key: false }), 'leaving');
  now = q.wakeAt!;
  q.tick(now);
  assert.equal(q.view?.id, silver);
  assert.equal(q.press(now + 10, { key: false }), 'settled');
  assert.equal(q.press(now + 20, { key: false }), 'leaving');
  now = q.wakeAt!;
  q.tick(now);

  assert.equal(q.view?.id, gold);
  assert.equal(
    albumAchievementsWithoutPending(sourceAchievements, q)[gold],
    undefined,
    'gold remains hidden while showing',
  );
  assert.equal(q.press(now + 10, { key: false }), 'settled');
  assert.equal(q.press(now + 20, { key: false }), 'leaving');
  assert.equal(
    albumAchievementsWithoutPending(sourceAchievements, q)[gold],
    undefined,
    'gold remains hidden while leaving',
  );
  now = q.wakeAt!;
  q.tick(now);
  assert.ok(albumAchievementsWithoutPending(sourceAchievements, q)[gold], 'gold appears once collected');

  assert.equal(q.view?.id, 'card_37');
  assert.equal(q.press(now + 10, { key: false }), 'settled');
  assert.equal(q.press(now + 20, { key: false }), 'leaving');
  now = q.wakeAt!;
  q.tick(now);
  assert.ok(albumAchievementsWithoutPending(sourceAchievements, q).card_37, 'prism appears once collected');

  assert.equal(q.view?.id, 'card_36');
  assert.equal(q.press(now + 10, { key: false }), 'settled');
  assert.equal(q.press(now + 20, { key: false }), 'leaving');
  q.tick(q.wakeAt!);
  assert.equal(q.view, null);
  assert.deepEqual(albumAchievementsWithoutPending(sourceAchievements, q), sourceAchievements);
});

test('albumAchievementsWithoutPending reveals cards on cancel and leaves bronze/silver untouched', () => {
  const q = createUnlockQueue();
  q.setBusy(true, T0);
  const sourceAchievements: Record<string, AchievementEntry> = {
    [bronzeA]: { unlocked_at: 100 },
    [silver]: { unlocked_at: 101 },
    [gold]: { unlocked_at: 102 },
    card_37: { unlocked_at: 103 },
  };
  q.enqueue([bronzeA, gold], { source: 'result', now: T0 });
  q.enqueue([silver, 'card_37'], { source: 'work', now: T0 + 10 });

  const pending = albumAchievementsWithoutPending(sourceAchievements, q);
  assert.deepEqual(Object.keys(pending).sort(), [bronzeA, silver].sort());

  q.cancel('result');
  const afterResultCancel = albumAchievementsWithoutPending(sourceAchievements, q);
  assert.deepEqual(Object.keys(afterResultCancel).sort(), [bronzeA, gold, silver].sort());

  q.cancel();
  const afterCancelAll = albumAchievementsWithoutPending(sourceAchievements, q);
  assert.deepEqual(Object.keys(afterCancelAll).sort(), [bronzeA, gold, silver, 'card_37'].sort());
});
