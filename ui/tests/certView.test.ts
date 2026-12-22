import assert from 'node:assert/strict';
import { test } from 'node:test';
import { albumCardList, certView, unlockDate } from '../src/components/cards/certView.ts';
import type { SongRecord } from '../src/types/records.ts';
import { CARD_DEFS } from '../src/utils/cards.ts';

const at = Math.floor(new Date(2026, 11, 22, 12).getTime() / 1000);
const def = (id: string) => CARD_DEFS.find((d) => d.id === id)!;
const song = (over: Partial<SongRecord>) =>
  ({ title_snapshot: 'Now', best_score: 9999, best_stars: 3, best_combo: 0, ...over }) as SongRecord;

test('a run fact snapshot fills every row', () => {
  const view = certView(
    def('card_34'),
    { unlocked_at: at, song_id: 's', cert: { song_title: 'Then', score: 4321, stars: 2 } },
    { s: song({}) },
    'zh',
  );
  assert.deepEqual(view, {
    locale: 'zh',
    name: def('card_34').name.zh,
    no: '034',
    date: '2026.12.22',
    song: 'Then',
    score: '★★☆  ·  4321',
  });
});

test('an old card shows its date and song only, never the best score of today', () => {
  const view = certView(def('card_34'), { unlocked_at: at, song_id: 's' }, { s: song({}) }, 'en');
  assert.equal(view.song, 'Now');
  assert.equal('score' in view, false);
  const bare = certView(def('card_34'), { unlocked_at: 0 }, {}, 'en');
  assert.deepEqual(Object.keys(bare).sort(), ['locale', 'name', 'no']);
});

test('the full album card has no number; its neighbour 星轨 has 036', () => {
  assert.equal('no' in certView(def('card_36'), { unlocked_at: at }, {}, 'zh'), false);
  assert.equal(certView(def('card_37'), { unlocked_at: at }, {}, 'zh').no, '036');
});

test('the 千连 line appears only when the records add up', () => {
  const entry = { unlocked_at: at };
  const songs = { a: song({ best_combo: 600 }), b: song({ best_combo: 400 }) };
  assert.equal(certView(def('card_35'), entry, songs, 'zh').score, '累计 1000');
  assert.equal('score' in certView(def('card_35'), entry, { a: songs.a }, 'zh'), false);
  assert.equal('score' in certView(def('card_37'), entry, songs, 'zh'), false);
});

test('the 3D album gets the 36 numbered cards in order', () => {
  const list = albumCardList({ card_37: { unlocked_at: at } }, 'zh');
  assert.deepEqual(list.map((c) => c.displayNo), Array.from({ length: 36 }, (_, i) => i + 1));
  assert.equal(list[35].owned, true);
  assert.equal(list[35].date, unlockDate({ unlocked_at: at }));
  assert.equal(list[0].owned, false);
});
