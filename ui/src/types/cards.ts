/**
 * Achievement cards contract. Frozen by PLAN-next.md §2.7–2.8 and PLAN-v050.md §2.
 * Visual design: design/achievement-cards (cards.js / cards.css), snapshotted into ui/public/cards/.
 */
import type { RecordsMeta, RunScope, SongRecord } from './records';
import type { SongSummary } from './music';

export type CardTier = 'bronze' | 'silver' | 'gold' | 'prism';

export type BadgeKind = 'heart' | 'run' | 'orbit';

export interface CardDef {
  /**
   * Key in RecordsMeta.achievements, never renamed: `card_01` … `card_35`, `card_36` = 全册,
   * `card_37` = 星轨. Never derive a number from it.
   */
  id: string;
  /** Number people see, 1..36 (星轨 = 36). `null` = 全册: no number, not part of "NN / 36". */
  displayNo: number | null;
  /** Album and pop-up order (星轨 36, 全册 37). */
  order: number;
  /** Which art cards.js draws (it looks images up by number). Not for display. */
  artNo: number;
  /** Replaces the cards.js face image (url from the app root). */
  artImage?: string;
  /** Has a 3D badge. */
  badge?: BadgeKind;
  tier: CardTier;
  /** Emblem key in the design's cards.js (kept for reference; the runtime renders by `artNo`). */
  motif: string;
  name: { zh: string; en: string };
  /** How to get it, one short line. Shown in empty album slots and on the card face. */
  how: { zh: string; en: string };
}

/**
 * What a certificate / card back prints, already localized. A missing field is not drawn at all
 * (no empty label, no sample value).
 */
export interface CertView {
  locale: 'zh' | 'en';
  name: string;
  /** e.g. `036`. */
  no?: string;
  date?: string;
  song?: string;
  score?: string;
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
