/**
 * v0.4.0 achievement cards contract. Frozen by PLAN-next.md §2.7–2.8.
 * Visual design: design/achievement-cards (cards.js / cards.css), snapshotted into ui/public/cards/.
 */
import type { RecordsMeta, RunScope, SongRecord } from './records';
import type { SongSummary } from './music';

export type CardTier = 'bronze' | 'silver' | 'gold' | 'prism';

export interface CardDef {
  /** 1..36, album order. */
  no: number;
  /** `card_01` … `card_36` (key in RecordsMeta.achievements). */
  id: string;
  tier: CardTier;
  /** Emblem key in the design's cards.js (kept for reference; the runtime renders by `no`). */
  motif: string;
  name: { zh: string; en: string };
  /** How to get it, one short line. Shown in empty album slots and on the card face. */
  how: { zh: string; en: string };
}

/** Facts only known at the end of a run (not derivable from stored records). */
export interface RunFacts {
  scope: RunScope;
  mode: 'wait' | 'follow';
  slow: boolean;
  /** Local hour 0..23 when the run finished. */
  finished_at_local_hour: number;
  /** follow mode at speed ≥ 1.0: some covered segment had every note hit with offset ≤ 150ms. */
  in_time_segment: boolean;
}

export interface CardContext {
  /** All song records, including songs no longer in the library. */
  songs: Record<string, SongRecord>;
  meta: RecordsMeta;
  /** Current library (for counting transcriptions / works that were never played). */
  library: { id: string; source_type: SongSummary['source_type'] }[];
  /** Present when evaluating right after a run. */
  run?: RunFacts;
  /** Local-hour function for unix seconds; injectable for tests. Default: new Date(s*1000).getHours(). */
  localHour?: (unixSeconds: number) => number;
}
