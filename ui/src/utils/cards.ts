import type { CardContext, CardDef, CardTier } from '../types/cards.ts';
import type { RecordsMeta, RunSummaryEntry, SegmentRecord, SongRecord } from '../types/records.ts';

// ---------- definitions (PLAN-next §2.8, text copied verbatim) ----------

type CardText = [zh: string, en: string, howZh: string, howEn: string];

const TEXTS: CardText[] = [
  ['初响', 'FIRST NOTE', '弹完第一首曲子', 'Finish your first song'],
  ['第一颗星', 'FIRST STAR', '第一次拿到星', 'Earn your first star'],
  ['自己的歌', 'MY OWN SONG', '弹完一首自己扒的曲子', 'Finish a song you transcribed'],
  ['一段全对', 'CLEAN BAR', '第一次点亮一段', 'Light up a part for the first time'],
  ['再来一次', 'ONCE MORE', '同一首弹完第二遍', 'Finish the same song twice'],
  ['十连', 'TEN IN A ROW', '连续弹对 10 个音', 'Hit 10 notes in a row'],
  ['三首', 'THREE SONGS', '弹完 3 首不同的曲子', 'Finish 3 different songs'],
  ['夜曲', 'NOCTURNE', '晚上十点后弹完一首', 'Finish a song after 10 pm'],
  ['晨曲', 'AUBADE', '早上八点前弹完一首', 'Finish a song before 8 am'],
  ['慢下来', 'SLOW DOWN', '用等待模式或慢速练完一次', 'Finish a run in wait mode or slowed down'],
  ['新纪录', 'NEW RECORD', '第一次刷新自己的最高分', 'Beat your own best score'],
  ['第一首原创', 'FIRST WORK', '录下并存好第一首作品', 'Save your first Freestyle take'],
  ['拆开练', 'TAKE IT APART', '用「只练这一段」练完一次', 'Finish a single-part practice'],
  ['稳住节奏', 'IN TIME', '原速跟弹，一整段每个音都在拍上', 'At full speed, hit every note of a part on time'],
  ['满星', 'FULL STARS', '一首曲子拿到三颗星', 'Earn three stars on a song'],
  ['全段点亮', 'ALL LIT', '一首曲子每一段都点亮', 'Light up every part of a song'],
  ['百连', 'HUNDRED RUN', '连续弹对 100 个音', 'Hit 100 notes in a row'],
  ['十首', 'TEN SONGS', '弹完 10 首不同的曲子', 'Finish 10 different songs'],
  ['进步十分', 'PLUS TEN', '一首曲子的最高分比第一次高 10 分', "Raise a song's best by 10 over your first try"],
  ['五首自扒', 'FIVE TRANSCRIBED', '弹完 5 首自己扒的曲子', 'Finish 5 songs you transcribed'],
  ['二十遍', 'TWENTY TIMES', '同一首弹完 20 遍', 'Finish the same song 20 times'],
  ['一小时', 'ONE HOUR', '累计弹满 1 小时', 'Play for an hour in total'],
  ['三首满星', 'THREE FULL', '3 首曲子拿到三颗星', 'Three stars on 3 songs'],
  ['三连稳', 'STEADY THREE', '同一首有 3 次拿到两星以上', 'Two stars or more on the same song 3 times'],
  ['三首原创', 'THREE WORKS', '存好 3 首作品', 'Save 3 Freestyle takes'],
  ['零失误', 'FLAWLESS', '原速整首每个音都弹到', 'At full speed, hit every note of a song'],
  ['十首满星', 'TEN FULL', '10 首曲子拿到三颗星', 'Three stars on 10 songs'],
  ['三百连', 'THREE HUNDRED', '连续弹对 300 个音', 'Hit 300 notes in a row'],
  ['十首自扒', 'TEN TRANSCRIBED', '弹完 10 首自己扒的曲子', 'Finish 10 songs you transcribed'],
  ['十小时', 'TEN HOURS', '累计弹满 10 小时', 'Play for ten hours in total'],
  ['十曲全亮', 'TEN ALL LIT', '10 首曲子每一段都点亮', 'Light up every part of 10 songs'],
  ['十首原创', 'TEN WORKS', '存好 10 首作品', 'Save 10 Freestyle takes'],
  ['百遍', 'HUNDRED PLAYS', '一共弹完 100 遍', 'Finish songs 100 times in total'],
  ['心曲', 'HEART SONG', '一首自己扒的或原创的曲子满星且原速零失误', 'Three stars and a flawless full-speed run on a song of your own'],
  ['千连', 'THOUSAND RUN', '各首最长连击加起来到 1000', 'Your best streaks add up to 1000'],
  ['全册', 'COMPLETE', '集齐 36 张', 'Collect all 36'],
];

const MOTIFS = [
  'note', 'star', 'quill', 'bar', 'loop', 'chain10', 'three', 'moon', 'sun', 'tempo', 'arrow', 'seed',
  'split', 'metro', 'stars3', 'lamps', 'chain100', 'ten', 'rise', 'quills', 'rings', 'hour', 'stars3x',
  'steps', 'sprout', 'zero', 'crown', 'chain300', 'book', 'clock', 'grid', 'tree', 'hundred', 'heart',
  'infinity', 'seal',
];

function tierOf(no: number): CardTier {
  if (no <= 14) return 'bronze';
  if (no <= 25) return 'silver';
  if (no <= 33) return 'gold';
  return 'prism';
}

function cardId(no: number): string {
  return `card_${String(no).padStart(2, '0')}`;
}

const CARD_DEFS_BASE: CardDef[] = TEXTS.map(([zh, en, howZh, howEn], index) => {
  const number = index + 1;
  return {
    id: cardId(number),
    displayNo: number === 36 ? null : number,
    order: number === 36 ? 37 : number,
    artNo: number,
    ...(number === 34 ? { badge: 'heart' as const } : {}),
    ...(number === 35 ? { badge: 'run' as const } : {}),
    tier: tierOf(number),
    motif: MOTIFS[index],
    name: { zh, en },
    how: { zh: howZh, en: howEn },
  };
});

const ORBIT_CARD: CardDef = {
  id: 'card_37',
  displayNo: 36,
  order: 36,
  artNo: 36,
  artImage: '/badges/orbit-face.jpg',
  badge: 'orbit',
  tier: 'prism',
  motif: 'orbit',
  name: { zh: '星轨', en: 'STAR ORBIT' },
  how: {
    zh: '10 首不同的曲子原速零失误',
    en: 'Flawless full-speed runs on 10 different songs',
  },
};

export const CARD_DEFS: CardDef[] = [...CARD_DEFS_BASE.slice(0, 35), ORBIT_CARD, CARD_DEFS_BASE[35]];

const COMPLETE_ID = 'card_36';

// ---------- helpers (exported for tests) ----------

/** `v1:<N>:<nodeCount>` → nodeCount; anything else → null. */
export function parseNodeCount(fingerprint: string): number | null {
  if (typeof fingerprint !== 'string') return null;
  const match = /^v1:\d+:(\d+)$/.exec(fingerprint);
  return match ? Number(match[1]) : null;
}

/** ★ "long enough": ≥ 30 nodes; an unparseable fingerprint counts as long (lenient). */
export function isLongEnough(record: SongRecord): boolean {
  const count = parseNodeCount(record.segment_fingerprint);
  return count === null || count >= 30;
}

/** Longest combo = max(meta.global.best_combo_any, every song's best_combo). */
export function maxCombo(ctx: CardContext): number {
  let best = num(ctx.meta.global.best_combo_any);
  for (const song of Object.values(ctx.songs)) {
    best = Math.max(best, num(song.best_combo));
  }
  return best;
}

/** Local hour 0..23 of a unix-seconds timestamp, in the system time zone. */
export function localHourOf(unixSeconds: number): number {
  return new Date(unixSeconds * 1000).getHours();
}

// ---------- tolerant field access (old records may miss fields) ----------

function num(value: number | null | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function runsOf(song: SongRecord): RunSummaryEntry[] {
  return Array.isArray(song.recent_runs) ? song.recent_runs : [];
}

function segmentsOf(song: SongRecord): SegmentRecord[] {
  return Array.isArray(song.segments) ? song.segments : [];
}

function isSet(value: number | null | undefined): boolean {
  return value !== null && value !== undefined;
}

// ---------- per-card predicates ----------

const isNight = (hour: number) => hour >= 22 || hour < 4;
const isMorning = (hour: number) => hour >= 5 && hour < 8;

/**
 * 夜曲 / 晨曲. Two sources, either is enough:
 * 1. this run: only a `full` run, hour = `run.finished_at_local_hour` (never re-derived);
 * 2. backfill: every song's `recent_runs[].at` (full runs only by contract),
 *    hour = `ctx.localHour(at)` if injected, else `localHourOf(at)` (system time zone).
 */
function finishedAt(ctx: CardContext, inWindow: (hour: number) => boolean): boolean {
  if (ctx.run && ctx.run.scope === 'full' && inWindow(ctx.run.finished_at_local_hour)) return true;
  const hourOf = ctx.localHour ?? localHourOf;
  return Object.values(ctx.songs).some(song => runsOf(song).some(entry => inWindow(hourOf(entry.at))));
}

function hasSlow(ctx: CardContext): boolean {
  if (ctx.run?.slow === true) return true;
  // A record missing best_full_speed_stars says nothing about speed; do not infer a slow pass from it.
  return Object.values(ctx.songs).some(song =>
    runsOf(song).some(entry => entry.slow)
    || (typeof song.best_full_speed_stars === 'number' && num(song.best_stars) > song.best_full_speed_stars),
  );
}

/** 新纪录. first_score empty → some recent run beat every run before it. */
function beatOwnBest(song: SongRecord): boolean {
  if (isSet(song.first_score)) return num(song.best_score) > num(song.first_score);
  let previous: number | null = null;
  for (const entry of runsOf(song)) {
    if (previous !== null && entry.score > previous) return true;
    previous = previous === null ? entry.score : Math.max(previous, entry.score);
  }
  return false;
}

/** 进步十分. first_score empty → earliest recent run. */
function plusTen(song: SongRecord): boolean {
  const first = isSet(song.first_score) ? song.first_score : runsOf(song)[0]?.score;
  if (first === null || first === undefined) return false;
  return num(song.best_score) - first >= 10;
}

interface Facts {
  songs: SongRecord[];
  long: SongRecord[];
  played: number;
  transcribed: number;
  works: number;
  combo: number;
  playMs: number;
  segmentRuns: number;
  longThreeStars: number;
  longAllLit: number;
  totalPlays: number;
  comboSum: number;
}

function collect(ctx: CardContext): Facts {
  const songs = Object.values(ctx.songs);
  const long = songs.filter(isLongEnough);
  const global = ctx.meta.global;
  const libraryWorks = ctx.library.filter(item => item.source_type === 'work').length;
  return {
    songs,
    long,
    played: songs.filter(song => num(song.play_count) >= 1).length,
    transcribed: songs.filter(song => song.source_type === 'transcribed' && num(song.play_count) >= 1).length,
    // works_saved, lifted by the current library the same way backfillGlobal does.
    works: Math.max(num(global.works_saved), libraryWorks),
    combo: maxCombo(ctx),
    playMs: num(global.play_ms),
    segmentRuns: num(global.segment_runs),
    longThreeStars: long.filter(song => num(song.best_stars) >= 3).length,
    longAllLit: long.filter(song => isSet(song.all_lit_at)).length,
    totalPlays: songs.reduce((sum, song) => sum + num(song.play_count), 0),
    comboSum: songs.reduce((sum, song) => sum + num(song.best_combo), 0),
  };
}

function satisfies(id: string, ctx: CardContext, f: Facts): boolean {
  switch (id) {
    case 'card_01': return f.played >= 1;
    case 'card_02': return f.songs.some(song => num(song.best_stars) >= 1);
    case 'card_03': return f.transcribed >= 1;
    case 'card_04': return f.songs.some(song => segmentsOf(song).some(segment => segment.lit));
    case 'card_05': return f.songs.some(song => num(song.play_count) >= 2);
    case 'card_06': return f.combo >= 10;
    case 'card_07': return f.played >= 3;
    case 'card_08': return finishedAt(ctx, isNight);
    case 'card_09': return finishedAt(ctx, isMorning);
    case 'card_10': return hasSlow(ctx);
    case 'card_11': return f.songs.some(beatOwnBest);
    case 'card_12': return f.works >= 1;
    case 'card_13': return f.segmentRuns >= 1;
    case 'card_14': return ctx.run?.in_time_segment === true;
    case 'card_15': return f.longThreeStars >= 1;
    case 'card_16': return f.longAllLit >= 1;
    case 'card_17': return f.combo >= 100;
    case 'card_18': return f.played >= 10;
    case 'card_19': return f.songs.some(plusTen);
    case 'card_20': return f.transcribed >= 5;
    case 'card_21': return f.songs.some(song => num(song.play_count) >= 20);
    case 'card_22': return f.playMs >= 3_600_000;
    case 'card_23': return f.longThreeStars >= 3;
    case 'card_24': return f.songs.some(song => runsOf(song).filter(entry => entry.stars >= 2).length >= 3);
    case 'card_25': return f.works >= 3;
    case 'card_26': return f.long.some(song => isSet(song.first_zero_miss_at));
    case 'card_27': return f.longThreeStars >= 10;
    case 'card_28': return f.combo >= 300;
    case 'card_29': return f.transcribed >= 10;
    case 'card_30': return f.playMs >= 36_000_000;
    case 'card_31': return f.longAllLit >= 10;
    case 'card_32': return f.works >= 10;
    case 'card_33': return f.totalPlays >= 100;
    case 'card_34':
      return f.long.some(song =>
        (song.source_type === 'transcribed' || song.source_type === 'work')
        && num(song.best_stars) >= 3
        && isSet(song.first_zero_miss_at),
      );
    case 'card_35': return f.comboSum >= 1000;
    case 'card_37': return f.long.filter(song => isSet(song.first_zero_miss_at)).length >= 10;
    default: return false;
  }
}

// ---------- public API ----------

/** Card ids satisfied right now, in album order. 36 looks at owned ∪ satisfied-now for 1–35. */
export function evaluateCards(ctx: CardContext): string[] {
  const facts = collect(ctx);
  const met = CARD_DEFS
    .filter(card => card.id !== COMPLETE_ID && satisfies(card.id, ctx, facts))
    .map(card => card.id);
  const have = new Set([...Object.keys(ctx.meta.achievements), ...met]);
  const complete = CARD_DEFS
    .filter(card => card.displayNo !== null)
    .every(card => have.has(card.id));
  return complete ? [...met, COMPLETE_ID] : met;
}

export function newlyUnlocked(ctx: CardContext, owned: Set<string>): string[] {
  return evaluateCards(ctx).filter(id => !owned.has(id));
}

/** §2.6 backfill: works_saved / best_combo_any only go up; other keys untouched; inputs not mutated. */
export function backfillGlobal(
  meta: RecordsMeta,
  songs: Record<string, SongRecord>,
  library: CardContext['library'],
): RecordsMeta {
  const global = { ...meta.global };
  const libraryWorks = library.filter(item => item.source_type === 'work').length;
  global.works_saved = Math.max(num(global.works_saved), libraryWorks);
  let combo = num(global.best_combo_any);
  for (const song of Object.values(songs)) {
    combo = Math.max(combo, num(song.best_combo));
  }
  global.best_combo_any = combo;
  return { ...meta, global };
}
