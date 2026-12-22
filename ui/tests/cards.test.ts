import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  CARD_DEFS,
  backfillGlobal,
  evaluateCards,
  isLongEnough,
  localHourOf,
  maxCombo,
  newlyUnlocked,
  parseNodeCount,
} from '../src/utils/cards.ts';
import type { CardContext, CardTier, RunFacts } from '../src/types/cards.ts';
import type {
  AchievementEntry,
  RunSummaryEntry,
  SegmentRecord,
  SongRecord,
} from '../src/types/records.ts';

// ---------- PLAN-next §2.8 table, copied verbatim ----------

type Row = [no: number, tier: CardTier, zh: string, en: string, howZh: string, howEn: string];

const TABLE: Row[] = [
  [1, 'bronze', '初响', 'FIRST NOTE', '弹完第一首曲子', 'Finish your first song'],
  [2, 'bronze', '第一颗星', 'FIRST STAR', '第一次拿到星', 'Earn your first star'],
  [3, 'bronze', '自己的歌', 'MY OWN SONG', '弹完一首自己扒的曲子', 'Finish a song you transcribed'],
  [4, 'bronze', '一段全对', 'CLEAN BAR', '第一次点亮一段', 'Light up a part for the first time'],
  [5, 'bronze', '再来一次', 'ONCE MORE', '同一首弹完第二遍', 'Finish the same song twice'],
  [6, 'bronze', '十连', 'TEN IN A ROW', '连续弹对 10 个音', 'Hit 10 notes in a row'],
  [7, 'bronze', '三首', 'THREE SONGS', '弹完 3 首不同的曲子', 'Finish 3 different songs'],
  [8, 'bronze', '夜曲', 'NOCTURNE', '晚上十点后弹完一首', 'Finish a song after 10 pm'],
  [9, 'bronze', '晨曲', 'AUBADE', '早上八点前弹完一首', 'Finish a song before 8 am'],
  [10, 'bronze', '慢下来', 'SLOW DOWN', '用等待模式或慢速练完一次', 'Finish a run in wait mode or slowed down'],
  [11, 'bronze', '新纪录', 'NEW RECORD', '第一次刷新自己的最高分', 'Beat your own best score'],
  [12, 'bronze', '第一首原创', 'FIRST WORK', '录下并存好第一首作品', 'Save your first Freestyle take'],
  [13, 'bronze', '拆开练', 'TAKE IT APART', '用「只练这一段」练完一次', 'Finish a single-part practice'],
  [14, 'bronze', '稳住节奏', 'IN TIME', '原速跟弹，一整段每个音都在拍上', 'At full speed, hit every note of a part on time'],
  [15, 'silver', '满星', 'FULL STARS', '一首曲子拿到三颗星', 'Earn three stars on a song'],
  [16, 'silver', '全段点亮', 'ALL LIT', '一首曲子每一段都点亮', 'Light up every part of a song'],
  [17, 'silver', '百连', 'HUNDRED RUN', '连续弹对 100 个音', 'Hit 100 notes in a row'],
  [18, 'silver', '十首', 'TEN SONGS', '弹完 10 首不同的曲子', 'Finish 10 different songs'],
  [19, 'silver', '进步十分', 'PLUS TEN', '一首曲子的最高分比第一次高 10 分', "Raise a song's best by 10 over your first try"],
  [20, 'silver', '五首自扒', 'FIVE TRANSCRIBED', '弹完 5 首自己扒的曲子', 'Finish 5 songs you transcribed'],
  [21, 'silver', '二十遍', 'TWENTY TIMES', '同一首弹完 20 遍', 'Finish the same song 20 times'],
  [22, 'silver', '一小时', 'ONE HOUR', '累计弹满 1 小时', 'Play for an hour in total'],
  [23, 'silver', '三首满星', 'THREE FULL', '3 首曲子拿到三颗星', 'Three stars on 3 songs'],
  [24, 'silver', '三连稳', 'STEADY THREE', '同一首有 3 次拿到两星以上', 'Two stars or more on the same song 3 times'],
  [25, 'silver', '三首原创', 'THREE WORKS', '存好 3 首作品', 'Save 3 Freestyle takes'],
  [26, 'gold', '零失误', 'FLAWLESS', '原速整首每个音都弹到', 'At full speed, hit every note of a song'],
  [27, 'gold', '十首满星', 'TEN FULL', '10 首曲子拿到三颗星', 'Three stars on 10 songs'],
  [28, 'gold', '三百连', 'THREE HUNDRED', '连续弹对 300 个音', 'Hit 300 notes in a row'],
  [29, 'gold', '十首自扒', 'TEN TRANSCRIBED', '弹完 10 首自己扒的曲子', 'Finish 10 songs you transcribed'],
  [30, 'gold', '十小时', 'TEN HOURS', '累计弹满 10 小时', 'Play for ten hours in total'],
  [31, 'gold', '十曲全亮', 'TEN ALL LIT', '10 首曲子每一段都点亮', 'Light up every part of 10 songs'],
  [32, 'gold', '十首原创', 'TEN WORKS', '存好 10 首作品', 'Save 10 Freestyle takes'],
  [33, 'gold', '百遍', 'HUNDRED PLAYS', '一共弹完 100 遍', 'Finish songs 100 times in total'],
  [34, 'prism', '心曲', 'HEART SONG', '一首自己扒的或原创的曲子满星且原速零失误', 'Three stars and a flawless full-speed run on a song of your own'],
  [35, 'prism', '千连', 'THOUSAND RUN', '各首最长连击加起来到 1000', 'Your best streaks add up to 1000'],
  [36, 'prism', '全册', 'COMPLETE', '集齐 36 张', 'Collect all 36'],
];

const MOTIFS = [
  'note', 'star', 'quill', 'bar', 'loop', 'chain10', 'three', 'moon', 'sun', 'tempo', 'arrow', 'seed',
  'split', 'metro', 'stars3', 'lamps', 'chain100', 'ten', 'rise', 'quills', 'rings', 'hour', 'stars3x',
  'steps', 'sprout', 'zero', 'crown', 'chain300', 'book', 'clock', 'grid', 'tree', 'hundred', 'heart',
  'infinity', 'seal',
];

// ---------- fixtures ----------

const LONG = 'v1:4:30';
const SHORT = 'v1:4:29';
const BAD = 'garbage';

function song(overrides: Partial<SongRecord> = {}): SongRecord {
  return {
    play_count: 0,
    best_score: 0,
    best_stars: 0,
    best_full_speed_stars: 0,
    best_combo: 0,
    first_played_at: 0,
    last_played_at: 0,
    segment_fingerprint: LONG,
    segments: [],
    recent_runs: [],
    title_snapshot: 'Song',
    source_type: 'builtin',
    first_star_at: null,
    first_three_stars_at: null,
    all_lit_at: null,
    first_combo_100_at: null,
    first_zero_miss_at: null,
    ...overrides,
  };
}

function entry(overrides: Partial<RunSummaryEntry> = {}): RunSummaryEntry {
  return { at: 0, score: 0, stars: 0, slow: false, speed_pct: 100, ...overrides };
}

function segment(lit: boolean): SegmentRecord {
  return { lit, first_lit_at: lit ? 1 : null, best_score: 0, recent_scores: [], attempts: 1 };
}

function run(overrides: Partial<RunFacts> = {}): RunFacts {
  return {
    scope: 'full',
    mode: 'follow',
    slow: false,
    finished_at_local_hour: 12,
    in_time_segment: false,
    ...overrides,
  };
}

interface Opts {
  global?: Record<string, number>;
  achievements?: Record<string, AchievementEntry>;
  library?: CardContext['library'];
  run?: RunFacts;
  localHour?: (s: number) => number;
}

function ctx(songs: SongRecord[] = [], opts: Opts = {}): CardContext {
  const map: Record<string, SongRecord> = {};
  songs.forEach((s, i) => {
    map[`s${i}`] = s;
  });
  const out: CardContext = {
    songs: map,
    meta: { global: opts.global ?? {}, achievements: opts.achievements ?? {} },
    library: opts.library ?? [],
  };
  if (opts.run) out.run = opts.run;
  if (opts.localHour) out.localHour = opts.localHour;
  return out;
}

function many(n: number, overrides: Partial<SongRecord>): SongRecord[] {
  return Array.from({ length: n }, () => song(overrides));
}

const id = (no: number) => `card_${String(no).padStart(2, '0')}`;

function has(c: CardContext, no: number): boolean {
  return evaluateCards(c).includes(id(no));
}

/** Runs a "just enough" and a "just short" case for one card. */
function edge(no: number, enough: CardContext, short: CardContext): void {
  assert.equal(has(enough, no), true, `card ${no} should unlock (just enough)`);
  assert.equal(has(short, no), false, `card ${no} should stay locked (just short)`);
}

/** localHour injection: treat `at` as the hour itself. */
const hourIsAt = (s: number) => s;

// ---------- definitions ----------

describe('CARD_DEFS', () => {
  it('matches the card contract and text table', () => {
    assert.equal(CARD_DEFS.length, 37);
    for (const [no, tier, zh, en, howZh, howEn] of TABLE) {
      const card = CARD_DEFS.find(candidate => candidate.id === id(no))!;
      assert.equal(card.id, id(no));
      assert.equal(card.displayNo, no === 36 ? null : no);
      assert.equal(card.order, no === 36 ? 37 : no);
      assert.equal(card.artNo, no === 36 ? 36 : no);
      assert.equal(card.tier, tier, `tier of ${no}`);
      assert.deepEqual(card.name, { zh, en }, `name of ${no}`);
      assert.deepEqual(card.how, { zh: howZh, en: howEn }, `how of ${no}`);
    }
    const orbit = CARD_DEFS.find(card => card.id === 'card_37')!;
    assert.equal(orbit.displayNo, 36);
    assert.equal(orbit.order, 36);
    assert.equal(orbit.artNo, 36);
    assert.equal(orbit.artImage, '/badges/orbit-face.jpg');
    assert.equal(orbit.badge, 'orbit');
    assert.deepEqual(orbit.name, { zh: '星轨', en: 'STAR ORBIT' });
  });

  it('keeps motif order and tier counts 14/11/8/4 in the definitions', () => {
    assert.deepEqual(CARD_DEFS.map(c => c.motif), [...MOTIFS.slice(0, 35), 'orbit', 'seal']);
    const count = (t: CardTier) => CARD_DEFS.filter(c => c.tier === t).length;
    assert.deepEqual([count('bronze'), count('silver'), count('gold'), count('prism')], [14, 11, 8, 4]);
  });

  it('has no empty text', () => {
    for (const c of CARD_DEFS) {
      assert.ok(c.name.zh.trim() && c.name.en.trim() && c.how.zh.trim() && c.how.en.trim(), c.id);
    }
  });
});

// ---------- helpers ----------

describe('helpers', () => {
  it('parseNodeCount reads v1:<N>:<nodes> and rejects anything else', () => {
    assert.equal(parseNodeCount('v1:4:30'), 30);
    assert.equal(parseNodeCount('v1:4:29'), 29);
    assert.equal(parseNodeCount('v1:0:0'), 0);
    assert.equal(parseNodeCount('v2:4:30'), null);
    assert.equal(parseNodeCount('v1:4'), null);
    assert.equal(parseNodeCount('v1:4:x'), null);
    assert.equal(parseNodeCount(''), null);
    assert.equal(parseNodeCount(BAD), null);
  });

  it('isLongEnough: 30 yes, 29 no, unparseable yes', () => {
    assert.equal(isLongEnough(song({ segment_fingerprint: LONG })), true);
    assert.equal(isLongEnough(song({ segment_fingerprint: SHORT })), false);
    assert.equal(isLongEnough(song({ segment_fingerprint: BAD })), true);
    assert.equal(isLongEnough(song({ segment_fingerprint: undefined as unknown as string })), true);
  });

  it('maxCombo takes the larger of global and per-song', () => {
    assert.equal(maxCombo(ctx()), 0);
    assert.equal(maxCombo(ctx([song({ best_combo: 7 })], { global: { best_combo_any: 5 } })), 7);
    assert.equal(maxCombo(ctx([song({ best_combo: 7 })], { global: { best_combo_any: 12 } })), 12);
  });

  it('localHourOf uses the system time zone', () => {
    const s = 1_700_000_000;
    assert.equal(localHourOf(s), new Date(s * 1000).getHours());
  });
});

// ---------- every card: just enough / just short ----------

describe('evaluateCards per card', () => {
  it('1 初响', () => {
    edge(1, ctx([song({ play_count: 1 })]), ctx([song({ play_count: 0 })]));
  });

  it('2 第一颗星', () => {
    edge(2, ctx([song({ best_stars: 1 })]), ctx([song({ best_stars: 0 })]));
  });

  it('3 自己的歌', () => {
    edge(
      3,
      ctx([song({ source_type: 'transcribed', play_count: 1 })]),
      ctx([song({ source_type: 'transcribed', play_count: 0 }), song({ source_type: 'midi', play_count: 5 })]),
    );
  });

  it('4 一段全对', () => {
    edge(
      4,
      ctx([song({ segments: [segment(false), segment(true)] })]),
      ctx([song({ segments: [segment(false), segment(false)] })]),
    );
  });

  it('5 再来一次', () => {
    edge(
      5,
      ctx([song({ play_count: 2 })]),
      ctx([song({ play_count: 1 }), song({ play_count: 1 })]),
    );
  });

  it('6 十连 (global or per-song)', () => {
    edge(6, ctx([song({ best_combo: 10 })]), ctx([song({ best_combo: 9 })], { global: { best_combo_any: 9 } }));
    assert.equal(has(ctx([], { global: { best_combo_any: 10 } }), 6), true);
  });

  it('7 三首', () => {
    edge(
      7,
      ctx(many(3, { play_count: 1 })),
      ctx([...many(2, { play_count: 1 }), song({ play_count: 0 })]),
    );
  });

  it('8 夜曲: this run (full only) at 22..3', () => {
    for (const h of [22, 23, 0, 3]) {
      assert.equal(has(ctx([], { run: run({ finished_at_local_hour: h }) }), 8), true, `hour ${h}`);
    }
    for (const h of [21, 4, 5, 12]) {
      assert.equal(has(ctx([], { run: run({ finished_at_local_hour: h }) }), 8), false, `hour ${h}`);
    }
    assert.equal(has(ctx([], { run: run({ scope: 'segment', finished_at_local_hour: 23 }) }), 8), false);
    assert.equal(has(ctx([], { run: run({ scope: 'from_position', finished_at_local_hour: 23 }) }), 8), false);
  });

  it('8 夜曲: backfill from recent_runs with injected localHour', () => {
    const at = (h: number) => ctx([song({ recent_runs: [entry({ at: h })] })], { localHour: hourIsAt });
    edge(8, at(22), at(21));
    edge(8, at(3), at(4));
  });

  it('9 晨曲: this run (full only) at 5..7', () => {
    for (const h of [5, 6, 7]) {
      assert.equal(has(ctx([], { run: run({ finished_at_local_hour: h }) }), 9), true, `hour ${h}`);
    }
    for (const h of [3, 4, 8, 22]) {
      assert.equal(has(ctx([], { run: run({ finished_at_local_hour: h }) }), 9), false, `hour ${h}`);
    }
    assert.equal(has(ctx([], { run: run({ scope: 'segment', finished_at_local_hour: 6 }) }), 9), false);
  });

  it('9 晨曲: backfill from recent_runs with injected localHour', () => {
    const at = (h: number) => ctx([song({ recent_runs: [entry({ at: h })] })], { localHour: hourIsAt });
    edge(9, at(5), at(4));
    edge(9, at(7), at(8));
  });

  it('8/9: run hour comes from RunFacts, not from localHour', () => {
    const c = ctx([], { run: run({ finished_at_local_hour: 22 }), localHour: () => 12 });
    assert.equal(has(c, 8), true);
    const c2 = ctx([], { run: run({ finished_at_local_hour: 12 }), localHour: () => 22 });
    assert.equal(has(c2, 8), false);
  });

  it('8/9: default localHour is the system time zone', () => {
    const s = 1_700_000_000;
    const h = new Date(s * 1000).getHours();
    const c = ctx([song({ recent_runs: [entry({ at: s })] })]);
    assert.equal(has(c, 8), h >= 22 || h < 4);
    assert.equal(has(c, 9), h >= 5 && h < 8);
  });

  it('10 慢下来: run slow (any scope), recent slow, or slow-pass stars', () => {
    assert.equal(has(ctx([], { run: run({ scope: 'segment', slow: true }) }), 10), true);
    assert.equal(has(ctx([song({ recent_runs: [entry({ slow: true })] })]), 10), true);
    edge(
      10,
      ctx([song({ best_stars: 2, best_full_speed_stars: 1 })]),
      ctx([song({ best_stars: 2, best_full_speed_stars: 2, recent_runs: [entry()] })], { run: run() }),
    );
  });

  it('11 新纪录 with first_score', () => {
    edge(
      11,
      ctx([song({ first_score: 70, best_score: 71 })]),
      ctx([song({ first_score: 70, best_score: 70 })]),
    );
  });

  it('11 新纪录 falls back to recent_runs when first_score is empty', () => {
    const runs = (...scores: number[]) => scores.map(score => entry({ score }));
    edge(
      11,
      ctx([song({ first_score: null, best_score: 81, recent_runs: runs(80, 70, 81) })]),
      ctx([song({ first_score: null, best_score: 80, recent_runs: runs(80, 70, 80) })]),
    );
    // old record without the field at all
    assert.equal(has(ctx([song({ best_score: 90, recent_runs: runs(60, 61) })]), 11), true);
    assert.equal(has(ctx([song({ best_score: 90, recent_runs: runs(90) })]), 11), false);
    assert.equal(has(ctx([song({ best_score: 90 })]), 11), false);
  });

  it('12 第一首原创', () => {
    edge(12, ctx([], { global: { works_saved: 1 } }), ctx([], { global: { works_saved: 0 } }));
  });

  it('13 拆开练', () => {
    edge(13, ctx([], { global: { segment_runs: 1 } }), ctx([], { global: { segment_runs: 0 } }));
  });

  it('14 稳住节奏 only looks at this run', () => {
    edge(
      14,
      ctx([], { run: run({ in_time_segment: true }) }),
      ctx([song({ play_count: 9, best_stars: 3, first_zero_miss_at: 1 })], { run: run({ in_time_segment: false }) }),
    );
    assert.equal(has(ctx([song({ first_zero_miss_at: 1 })]), 14), false);
  });

  it('15 满星 ★', () => {
    edge(15, ctx([song({ best_stars: 3 })]), ctx([song({ best_stars: 2 })]));
    edge(
      15,
      ctx([song({ best_stars: 3, segment_fingerprint: BAD })]),
      ctx([song({ best_stars: 3, segment_fingerprint: SHORT })]),
    );
  });

  it('16 全段点亮 ★', () => {
    edge(16, ctx([song({ all_lit_at: 1 })]), ctx([song({ all_lit_at: null })]));
    edge(
      16,
      ctx([song({ all_lit_at: 1, segment_fingerprint: BAD })]),
      ctx([song({ all_lit_at: 1, segment_fingerprint: SHORT })]),
    );
  });

  it('17 百连', () => {
    edge(17, ctx([], { global: { best_combo_any: 100 } }), ctx([song({ best_combo: 99 })], { global: { best_combo_any: 99 } }));
  });

  it('18 十首', () => {
    edge(
      18,
      ctx(many(10, { play_count: 1 })),
      ctx([...many(9, { play_count: 5 }), song({ play_count: 0 })]),
    );
  });

  it('19 进步十分 with first_score', () => {
    edge(
      19,
      ctx([song({ first_score: 60, best_score: 70 })]),
      ctx([song({ first_score: 60, best_score: 69 })]),
    );
  });

  it('19 进步十分 falls back to the earliest recent run when first_score is empty', () => {
    edge(
      19,
      ctx([song({ first_score: null, best_score: 70, recent_runs: [entry({ score: 60 }), entry({ score: 70 })] })]),
      ctx([song({ first_score: null, best_score: 70, recent_runs: [entry({ score: 61 }), entry({ score: 70 })] })]),
    );
    assert.equal(has(ctx([song({ best_score: 70, recent_runs: [entry({ score: 60 })] })]), 19), true);
    assert.equal(has(ctx([song({ first_score: null, best_score: 70 })]), 19), false);
  });

  it('20 五首自扒', () => {
    edge(
      20,
      ctx(many(5, { source_type: 'transcribed', play_count: 1 })),
      ctx([
        ...many(4, { source_type: 'transcribed', play_count: 1 }),
        song({ source_type: 'transcribed', play_count: 0 }),
        song({ source_type: 'work', play_count: 1 }),
      ]),
    );
  });

  it('21 二十遍', () => {
    edge(21, ctx([song({ play_count: 20 })]), ctx([song({ play_count: 19 }), song({ play_count: 19 })]));
  });

  it('22 一小时', () => {
    edge(22, ctx([], { global: { play_ms: 3_600_000 } }), ctx([], { global: { play_ms: 3_599_999 } }));
  });

  it('23 三首满星 ★', () => {
    edge(
      23,
      ctx([...many(2, { best_stars: 3 }), song({ best_stars: 3, segment_fingerprint: BAD })]),
      ctx([...many(2, { best_stars: 3 }), song({ best_stars: 3, segment_fingerprint: SHORT })]),
    );
  });

  it('24 三连稳 (same song, not necessarily consecutive)', () => {
    const r = (...stars: number[]) => stars.map(s => entry({ stars: s }));
    edge(
      24,
      ctx([song({ recent_runs: r(2, 0, 3, 1, 2) })]),
      ctx([song({ recent_runs: r(2, 1, 3) }), song({ recent_runs: r(2) })]),
    );
  });

  it('25 三首原创', () => {
    edge(25, ctx([], { global: { works_saved: 3 } }), ctx([], { global: { works_saved: 2 } }));
  });

  it('26 零失误 ★', () => {
    edge(26, ctx([song({ first_zero_miss_at: 1 })]), ctx([song({ first_zero_miss_at: null })]));
    edge(
      26,
      ctx([song({ first_zero_miss_at: 1, segment_fingerprint: BAD })]),
      ctx([song({ first_zero_miss_at: 1, segment_fingerprint: SHORT })]),
    );
  });

  it('27 十首满星 ★', () => {
    edge(
      27,
      ctx(many(10, { best_stars: 3 })),
      ctx([...many(9, { best_stars: 3 }), song({ best_stars: 3, segment_fingerprint: SHORT })]),
    );
  });

  it('28 三百连', () => {
    edge(28, ctx([song({ best_combo: 300 })]), ctx([song({ best_combo: 299 })]));
  });

  it('29 十首自扒', () => {
    edge(
      29,
      ctx(many(10, { source_type: 'transcribed', play_count: 1 })),
      ctx(many(9, { source_type: 'transcribed', play_count: 3 })),
    );
  });

  it('30 十小时', () => {
    edge(30, ctx([], { global: { play_ms: 36_000_000 } }), ctx([], { global: { play_ms: 35_999_999 } }));
  });

  it('31 十曲全亮 ★', () => {
    edge(
      31,
      ctx([...many(9, { all_lit_at: 1 }), song({ all_lit_at: 1, segment_fingerprint: BAD })]),
      ctx([...many(9, { all_lit_at: 1 }), song({ all_lit_at: 1, segment_fingerprint: SHORT })]),
    );
  });

  it('32 十首原创', () => {
    edge(32, ctx([], { global: { works_saved: 10 } }), ctx([], { global: { works_saved: 9 } }));
  });

  it('33 百遍 (sum over songs)', () => {
    edge(
      33,
      ctx([song({ play_count: 60 }), song({ play_count: 40 })]),
      ctx([song({ play_count: 60 }), song({ play_count: 39 })]),
    );
  });

  it('34 心曲 ★', () => {
    const heart: Partial<SongRecord> = { source_type: 'transcribed', best_stars: 3, first_zero_miss_at: 1 };
    edge(34, ctx([song(heart)]), ctx([song({ ...heart, best_stars: 2 })]));
    edge(34, ctx([song({ ...heart, source_type: 'work' })]), ctx([song({ ...heart, source_type: 'midi' })]));
    edge(34, ctx([song({ ...heart, segment_fingerprint: BAD })]), ctx([song({ ...heart, segment_fingerprint: SHORT })]));
    assert.equal(has(ctx([song({ ...heart, source_type: 'builtin' })]), 34), false);
    assert.equal(has(ctx([song({ ...heart, first_zero_miss_at: null })]), 34), false);
    // stars and zero-miss must be on the same song
    assert.equal(
      has(ctx([
        song({ source_type: 'work', best_stars: 3 }),
        song({ source_type: 'work', first_zero_miss_at: 1 }),
      ]), 34),
      false,
    );
  });

  it('35 千连 (sum of per-song best combos, global ignored)', () => {
    edge(
      35,
      ctx([song({ best_combo: 600 }), song({ best_combo: 400 })]),
      ctx([song({ best_combo: 600 }), song({ best_combo: 399 })], { global: { best_combo_any: 5000 } }),
    );
  });

  it('37 星轨 requires ten long songs with full-speed zero misses', () => {
    const flawless = many(10, { first_zero_miss_at: 1 });
    assert.equal(has(ctx(flawless), 37), true);
    assert.equal(has(ctx([...many(9, { first_zero_miss_at: 1 }), song({ first_zero_miss_at: null })]), 37), false);
    assert.equal(has(ctx([...many(9, { first_zero_miss_at: 1 }), song({ first_zero_miss_at: 1, segment_fingerprint: SHORT })]), 37), false);
    // Ten plays of one song are still one song.
    assert.equal(has(ctx([song({ first_zero_miss_at: 1, play_count: 10 })]), 37), false);
  });
});

// ---------- 36 全册 ----------

function owned(nos: number[]): Record<string, AchievementEntry> {
  const out: Record<string, AchievementEntry> = {};
  for (const no of nos) out[id(no)] = { unlocked_at: 1 };
  return out;
}

const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

describe('36 全册', () => {
  it('stays locked with 1–35 but no 星轨', () => {
    assert.equal(has(ctx([], { achievements: owned(range(1, 35)) }), 36), false);
  });

  it('10th flawless song grants 星轨 and 全册 together; an old 全册 is not granted again', () => {
    const songs = many(10, { first_zero_miss_at: 1 });
    const fresh = ctx(songs, { achievements: owned(range(1, 35)) });
    assert.deepEqual(newlyUnlocked(fresh, new Set(Object.keys(fresh.meta.achievements))), ['card_37', 'card_36']);
    const old = ctx(songs, { achievements: owned(range(1, 36)) });
    assert.deepEqual(newlyUnlocked(old, new Set(Object.keys(old.meta.achievements))), ['card_37']);
  });

  it('unlocks when 1–35 and 星轨 are all owned', () => {
    const achievements = owned(range(1, 35));
    achievements.card_37 = { unlocked_at: 1 };
    assert.equal(has(ctx([], { achievements }), 36), true);
  });

  it('counts this evaluation: owned 1–34 ∪ now satisfying 35', () => {
    const achievements = owned(range(1, 34));
    achievements.card_37 = { unlocked_at: 1 };
    const c = ctx([song({ best_combo: 1000 })], { achievements });
    assert.equal(has(c, 35), true);
    assert.equal(has(c, 36), true);
    assert.equal(has(ctx([song({ best_combo: 999 })], { achievements }), 36), false);
  });

  it('is not fooled by card_36 itself or unknown keys', () => {
    const ach = owned([...range(2, 35), 36]);
    ach.card_99 = { unlocked_at: 1 };
    ach.junk = { unlocked_at: 1 };
    assert.equal(has(ctx([], { achievements: ach }), 36), false);
  });
});

// ---------- whole-function behaviour ----------

describe('evaluateCards overall', () => {
  it('empty context returns []', () => {
    assert.deepEqual(evaluateCards(ctx()), []);
  });

  it('returns sorted ids and is deterministic', () => {
    const c = ctx(
      [song({ play_count: 3, best_stars: 3, best_full_speed_stars: 3, best_combo: 120, first_zero_miss_at: 1, all_lit_at: 1 })],
      { global: { works_saved: 3, play_ms: 4_000_000 }, run: run({ finished_at_local_hour: 23, in_time_segment: true }) },
    );
    const a = evaluateCards(c);
    assert.deepEqual(a, [...a].sort());
    assert.deepEqual(evaluateCards(c), a);
    assert.deepEqual(a, [
      'card_01', 'card_02', 'card_05', 'card_06', 'card_08', 'card_12', 'card_14',
      'card_15', 'card_16', 'card_17', 'card_22', 'card_25', 'card_26',
    ]);
  });

  it('does not throw on old records with missing fields', () => {
    const broken = {
      play_count: 1,
      best_score: 50,
      best_stars: 1,
      best_combo: 3,
    } as unknown as SongRecord;
    const c: CardContext = {
      songs: { old: broken },
      meta: { global: {}, achievements: {} },
      library: [],
    };
    assert.doesNotThrow(() => evaluateCards(c));
    assert.deepEqual(evaluateCards(c), ['card_01', 'card_02']);
  });

  it('does not mutate the context', () => {
    const c = ctx([song({ play_count: 2, recent_runs: [entry({ score: 1 }), entry({ score: 9 })] })], {
      global: { works_saved: 1 },
      achievements: owned([1]),
      run: run(),
    });
    const before = structuredClone(c);
    evaluateCards(c);
    assert.deepEqual(c, before);
  });
});

describe('newlyUnlocked', () => {
  it('drops owned ids and keeps order', () => {
    const c = ctx([song({ play_count: 2, best_stars: 1, best_full_speed_stars: 1 })]);
    assert.deepEqual(evaluateCards(c), ['card_01', 'card_02', 'card_05']);
    assert.deepEqual(newlyUnlocked(c, new Set(['card_02'])), ['card_01', 'card_05']);
    assert.deepEqual(newlyUnlocked(c, new Set(['card_01', 'card_02', 'card_05'])), []);
    assert.deepEqual(newlyUnlocked(c, new Set()), ['card_01', 'card_02', 'card_05']);
  });
});

describe('backfillGlobal', () => {
  it('raises works_saved / best_combo_any from library and songs', () => {
    const meta = { global: { works_saved: 1, best_combo_any: 10, play_ms: 5 }, achievements: {} };
    const out = backfillGlobal(
      meta,
      { a: song({ best_combo: 80 }), b: song({ best_combo: 30 }) },
      [{ id: 'w1', source_type: 'work' }, { id: 'w2', source_type: 'work' }, { id: 't', source_type: 'transcribed' }],
    );
    assert.deepEqual(out.global, { works_saved: 2, best_combo_any: 80, play_ms: 5 });
  });

  it('never lowers and keeps other keys and achievements', () => {
    const meta = {
      global: { works_saved: 4, best_combo_any: 500, keep: 9 },
      achievements: { card_01: { unlocked_at: 1 } },
    };
    const out = backfillGlobal(meta, { a: song({ best_combo: 80 }) }, [{ id: 'w', source_type: 'work' }]);
    assert.deepEqual(out, {
      global: { works_saved: 4, best_combo_any: 500, keep: 9 },
      achievements: { card_01: { unlocked_at: 1 } },
    });
  });

  it('fills missing keys from zero with no songs / library', () => {
    const out = backfillGlobal({ global: {}, achievements: {} }, {}, []);
    assert.deepEqual(out.global, { works_saved: 0, best_combo_any: 0 });
  });

  it('does not mutate its inputs', () => {
    const meta = { global: { works_saved: 0, best_combo_any: 0 }, achievements: { card_02: { unlocked_at: 3 } } };
    const songs = { a: song({ best_combo: 42 }) };
    const library: CardContext['library'] = [{ id: 'w', source_type: 'work' }];
    const snap = structuredClone({ meta, songs, library });
    const out = backfillGlobal(meta, songs, library);
    assert.deepEqual({ meta, songs, library }, snap);
    assert.notEqual(out, meta);
    assert.notEqual(out.global, meta.global);
  });
});
