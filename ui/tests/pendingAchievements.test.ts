import assert from 'node:assert/strict';
import test from 'node:test';
import { createPendingAchievements } from '../src/components/cards/pendingAchievements.ts';
import type { RecordsMeta } from '../src/types/records.ts';

const meta = (achievements: RecordsMeta['achievements'] = {}): RecordsMeta => ({
  global: { play_ms: 10 },
  achievements,
});

test('pending achievements merge without mutating or overwriting saved entries', () => {
  const pending = createPendingAchievements();
  pending.add({ card_01: { unlocked_at: 1, cert: { score: 90 } } });
  const original = meta({ card_01: { unlocked_at: 8 }, card_02: { unlocked_at: 2 } });
  const merged = pending.mergeInto(original);

  assert.equal(pending.size, 1);
  assert.deepEqual(merged.achievements, {
    card_01: { unlocked_at: 8 },
    card_02: { unlocked_at: 2 },
  });
  assert.deepEqual(original.achievements, { card_01: { unlocked_at: 8 }, card_02: { unlocked_at: 2 } });
});

test('pending achievements settle only keys present in saved results', () => {
  const pending = createPendingAchievements();
  pending.add(new Map([
    ['card_01', { unlocked_at: 1 }],
    ['card_02', { unlocked_at: 2 }],
  ]));
  pending.settle(meta({ card_01: { unlocked_at: 1 } }));
  assert.equal(pending.size, 1);
  assert.deepEqual(pending.mergeInto(meta()).achievements, { card_02: { unlocked_at: 2 } });
  pending.settle(meta({ card_02: { unlocked_at: 2 } }));
  assert.equal(pending.size, 0);
});

test('pending achievements accepts tuple iterables and keeps entries independent', () => {
  const pending = createPendingAchievements();
  const entry = { unlocked_at: 1, cert: { song_title: 'Song' } };
  pending.add([['card_03', entry]]);
  entry.cert.song_title = 'Changed';
  assert.deepEqual(pending.mergeInto(meta()).achievements.card_03, {
    unlocked_at: 1,
    cert: { song_title: 'Song' },
  });
});

test('a failed save is written by the next save, once, with its time and cert', () => {
  const pending = createPendingAchievements();
  pending.add({ card_01: { unlocked_at: 1, cert: { score: 90 } } }); // this save failed
  pending.add({ card_01: { unlocked_at: 5 }, card_02: { unlocked_at: 5 } }); // granted again later
  const saved = pending.mergeInto(meta());
  assert.deepEqual(saved.achievements, {
    card_01: { unlocked_at: 1, cert: { score: 90 } },
    card_02: { unlocked_at: 5 },
  });
  pending.settle(saved);
  assert.equal(pending.size, 0);
  assert.deepEqual(pending.mergeInto(saved), saved);
});
