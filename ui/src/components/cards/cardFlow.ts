/**
 * U2 glue between the card contract (utils/cards.ts) and the app: run facts, granting, album stats.
 * Pure and deterministic; App.tsx owns the I/O. PLAN-next §2.6–§2.8.
 */
import type { CardContext, CardDef, CardTier, RunFacts } from '../../types/cards.ts';
import type { SongSummary } from '../../types/music.ts';
import type {
  AchievementEntry,
  RecordsMeta,
  RunOutcome,
  RunReport,
  SegmentPlan,
  SongRecord,
} from '../../types/records.ts';
import { CARD_DEFS, backfillGlobal, newlyUnlocked } from '../../utils/cards.ts';

/** 稳住节奏: max |offset| for an "on time" note. */
export const IN_TIME_MS = 150;

export const TIERS: CardTier[] = ['bronze', 'silver', 'gold', 'prism'];

const DEF_BY_ID = new Map(CARD_DEFS.map((def) => [def.id, def]));

export function cardDef(id: string): CardDef | undefined {
  return DEF_BY_ID.get(id);
}

/**
 * RunFacts.in_time_segment: follow mode at min_speed ≥ 1, and some segment fully covered by this run
 * had every note in it hit by the player (not assisted) with |offset| ≤ 150 ms.
 */
export function inTimeSegment(report: RunReport, plan: SegmentPlan, outcome: RunOutcome): boolean {
  if (report.mode !== 'follow' || !(report.min_speed >= 1)) return false;
  for (const seg of outcome.segments) {
    if (!seg.covered) continue;
    const span = plan.segments[seg.index];
    if (!span) continue;
    const notes = report.notes.filter((n) => n.time_ms >= span.start_ms && n.time_ms < span.end_ms);
    if (notes.length === 0) continue;
    const allOnTime = notes.every(
      (n) =>
        n.hit &&
        !n.assisted &&
        typeof n.offset_ms === 'number' &&
        Math.abs(n.offset_ms) <= IN_TIME_MS,
    );
    if (allOnTime) return true;
  }
  return false;
}

export function runFactsOf(
  report: RunReport,
  plan: SegmentPlan,
  outcome: RunOutcome,
  finishedAt: Date,
): RunFacts {
  return {
    scope: report.scope,
    mode: report.mode,
    slow: outcome.slow,
    finished_at_local_hour: finishedAt.getHours(),
    in_time_segment: inTimeSegment(report, plan, outcome),
  };
}

export function libraryOf(songs: Pick<SongSummary, 'id' | 'source_type'>[]): CardContext['library'] {
  return songs.map((s) => ({ id: s.id, source_type: s.source_type }));
}

export interface GrantInput {
  meta: RecordsMeta;
  songs: Record<string, SongRecord>;
  library: CardContext['library'];
  run?: RunFacts;
  /** Cards already shown / owned this session even if a save failed (R5: never twice). */
  alsoOwned?: Iterable<string>;
  /** Unix seconds. */
  now: number;
  /** Song the run was on (settlement only). */
  songId?: string;
  /** Startup backfill marks its cards. */
  backfilled?: boolean;
}

export interface GrantResult {
  /** Meta to save: global backfilled (only up) + new achievements. */
  meta: RecordsMeta;
  /** New card ids in album order. */
  ids: string[];
}

/**
 * Backfills the global counters, evaluates, and adds an entry for every card not owned yet.
 * Existing entries are never touched or removed.
 */
export function grantCards(input: GrantInput): GrantResult {
  const lifted = backfillGlobal(input.meta, input.songs, input.library);
  const owned = new Set([...Object.keys(lifted.achievements), ...(input.alsoOwned ?? [])]);
  const ctx: CardContext = {
    songs: input.songs,
    meta: { ...lifted, achievements: Object.fromEntries([...owned].map((id) => [id, { unlocked_at: 0 }])) },
    library: input.library,
    run: input.run,
  };
  const ids = newlyUnlocked(ctx, owned);
  const achievements: Record<string, AchievementEntry> = { ...lifted.achievements };
  for (const id of ids) {
    const entry: AchievementEntry = { unlocked_at: input.now, tier: cardDef(id)?.tier };
    if (input.songId) entry.song_id = input.songId;
    if (input.backfilled) entry.backfilled = true;
    achievements[id] = entry;
  }
  return { meta: { ...lifted, achievements }, ids };
}

export interface AlbumStats {
  owned: number;
  total: number;
  byTier: Record<CardTier, { owned: number; total: number }>;
}

export function albumStats(owned: Iterable<string>): AlbumStats {
  const have = new Set(owned);
  const byTier = Object.fromEntries(TIERS.map((t) => [t, { owned: 0, total: 0 }])) as AlbumStats['byTier'];
  let count = 0;
  for (const def of CARD_DEFS) {
    byTier[def.tier].total += 1;
    if (have.has(def.id)) {
      byTier[def.tier].owned += 1;
      count += 1;
    }
  }
  return { owned: count, total: CARD_DEFS.length, byTier };
}

/** "NN / 36" */
export function progressLabel(stats: AlbumStats): string {
  return `${String(stats.owned).padStart(2, '0')} / ${stats.total}`;
}
