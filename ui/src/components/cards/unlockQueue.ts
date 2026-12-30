import type { CardTier } from '../../types/cards.ts';
import type { AchievementEntry } from '../../types/records.ts';
import { cardDef, sortForPopup } from './cardFlow.ts';

/** Wait after the result page appears (or after the player stops) before the first card. */
export const UNLOCK_DELAY_MS = 1200;
/** Keys are ignored until a card has been on screen this long: they are leftovers of the playing. */
export const KEY_GUARD_MS = 350;

export interface TierTiming {
  /** The card has landed: the next press collects it. */
  settle: number;
  /** Corner cards leave by themselves. */
  autoLeave: number | null;
  /** Length of the exit. */
  leave: number;
}

export const TIER_TIMING: Record<CardTier, TierTiming> = {
  bronze: { settle: 1350, autoLeave: null, leave: 450 },
  silver: { settle: 1350, autoLeave: null, leave: 450 },
  gold: { settle: 2600, autoLeave: null, leave: 750 },
  prism: { settle: 6100, autoLeave: null, leave: 750 },
};

export type UnlockSource = 'result' | 'work';
export type UnlockPhase = 'show' | 'settled' | 'leaving';
export type PressResult = 'ignored' | 'settled' | 'leaving';

export interface UnlockView {
  /** Different for every card shown. */
  key: number;
  id: string;
  source: UnlockSource;
  tier: CardTier;
  phase: UnlockPhase;
  /** The card is owned but could not be written to disk yet. */
  unsaved: boolean;
  /** Cards still waiting behind this one. */
  waiting: number;
  /** 1-based position among corner cards of this source (0 for gold/prism). */
  cornerIndex: number;
  /** Total corner cards in this batch (0 for gold/prism). */
  cornerTotal: number;
  /** Corner cards remaining from this one onward (0 for gold/prism). */
  cornerRemaining: number;
}

export interface UnlockOverview {
  key: number;
  source: UnlockSource;
  ids: string[];
  unrevealedGold: number;
  unrevealedPrism: number;
  unsaved: boolean;
  openedAt: number;
}

interface Item {
  id: string;
  source: UnlockSource;
  unsaved: boolean;
  notBefore: number;
}

interface Active {
  key: number;
  item: Item;
  tier: CardTier;
  phase: UnlockPhase;
  /** null until the card has been painted, which can take a while on a busy computer. */
  shownAt: number | null;
  /** null while the scene is loading. */
  startedAt: number | null;
  leavingAt: number;
}

export interface UnlockQueueOptions {
  reduced?: () => boolean;
  onChange?: () => void;
}

function isCornerTier(tier: CardTier): boolean {
  return tier === 'bronze' || tier === 'silver';
}

const UNLOCK_SOURCES: readonly UnlockSource[] = ['result', 'work'];

function isRevealTier(tier: CardTier | undefined): boolean {
  return tier === 'gold' || tier === 'prism';
}

/**
 * Which unlock card is on screen and what a press does to it. No DOM and no clock of its own:
 * callers pass the time in and call `tick` at `wakeAt`. Cards are already granted and saved
 * before they get here, so dropping one only drops its animation.
 */
export function createUnlockQueue(options: UnlockQueueOptions = {}) {
  let waiting: Item[] = [];
  let active: Active | null = null;
  let seenCorner: Item[] = [];
  let overview: UnlockOverview | null = null;
  let busy = false;
  let idleSince = Number.NEGATIVE_INFINITY;
  let keySeq = 0;
  let view: UnlockView | null = null;

  const changed = () => {
    if (active) {
      let cornerIndex = 0;
      let cornerTotal = 0;
      let cornerRemaining = 0;
      if (isCornerTier(active.tier)) {
        const src = active.item.source;
        const seenCount = seenCorner.filter((item) => item.source === src).length;
        const waitingCornerCount = waiting.filter(
          (item) => item.source === src && isCornerTier(cardDef(item.id)!.tier),
        ).length;
        cornerRemaining = 1 + waitingCornerCount;
        cornerIndex = seenCount + 1;
        cornerTotal = seenCount + cornerRemaining;
      }
      view = {
        key: active.key,
        id: active.item.id,
        source: active.item.source,
        tier: active.tier,
        phase: active.phase,
        unsaved: active.item.unsaved,
        waiting: waiting.length,
        cornerIndex,
        cornerTotal,
        cornerRemaining,
      };
    } else {
      view = null;
    }
    options.onChange?.();
  };

  const nextStart = (): number | null => {
    if (active || overview || busy || waiting.length === 0) return null;
    return Math.max(idleSince + UNLOCK_DELAY_MS, waiting[0].notBefore);
  };

  const open = (now: number) => {
    const item = waiting.shift();
    if (!item) {
      active = null;
      return;
    }
    const tier = cardDef(item.id)!.tier;
    if (!isCornerTier(tier)) {
      seenCorner = seenCorner.filter((seen) => seen.source !== item.source);
    }
    active = {
      key: ++keySeq,
      item,
      tier,
      phase: options.reduced?.() ? 'settled' : 'show',
      shownAt: null,
      startedAt: tier === 'prism' ? null : now,
      leavingAt: 0,
    };
  };

  const dueAt = (): number | null => {
    if (overview) return null;
    if (!active) return nextStart();
    const timing = TIER_TIMING[active.tier];
    if (active.phase === 'leaving') return active.leavingAt + timing.leave;
    if (active.startedAt === null) return null;
    if (active.phase === 'show') return active.startedAt + timing.settle;
    return timing.autoLeave === null ? null : active.startedAt + timing.autoLeave;
  };

  return {
    get view(): UnlockView | null {
      return view;
    },

    get overview(): UnlockOverview | null {
      return overview;
    },

    /** When `tick` has something to do next; null = only a press or a call changes anything. */
    get wakeAt(): number | null {
      return dueAt();
    },

    enqueue(
      ids: Iterable<string>,
      opts: { source: UnlockSource; now: number; since?: number; unsaved?: boolean },
    ): void {
      const known = new Set(waiting.map((item) => item.id));
      if (active) known.add(active.item.id);
      for (const item of seenCorner) known.add(item.id);
      if (overview) for (const id of overview.ids) known.add(id);
      const added = [...new Set(ids)].filter((id) => cardDef(id) && !known.has(id));
      if (added.length === 0) return;
      const byId = new Map(waiting.map((item) => [item.id, item]));
      for (const id of added) {
        byId.set(id, {
          id,
          source: opts.source,
          unsaved: opts.unsaved ?? false,
          notBefore: (opts.since ?? opts.now) + UNLOCK_DELAY_MS,
        });
      }
      waiting = sortForPopup(byId.keys()).map((id) => byId.get(id)!);
      changed();
    },

    /** Playing, recording or another full-screen page: nothing opens, and an open card goes. */
    setBusy(next: boolean, now: number): void {
      if (next === busy) return;
      busy = next;
      if (busy) {
        if (active && isCornerTier(active.tier)) {
          seenCorner = seenCorner.filter((item) => item.source !== active!.item.source);
        }
        active = null;
        overview = null;
      }
      else idleSince = now;
      changed();
    },

    /** The player touched the piano outside a run (freestyle). */
    touch(now: number): void {
      idleSince = Math.max(idleSince, now);
      if (!active && !overview && waiting.length > 0) changed();
    },

    /** The card has been painted: keys count from KEY_GUARD_MS after this. */
    shown(key: number, now: number): void {
      if (active?.key === key) active.shownAt ??= now;
    },

    /** A scene that had to load is on screen: its show starts now. */
    started(key: number, now: number): void {
      if (!active || active.key !== key || active.startedAt !== null) return;
      active.startedAt = now;
      changed();
    },

    /** The scene can't be shown (no WebGL, load failed, taken over): straight to its still card. */
    settle(key: number, now: number): void {
      if (!active || active.key !== key || active.phase !== 'show') return;
      active.startedAt ??= now;
      active.phase = 'settled';
      changed();
    },

    /** Cards from this source are on screen or still to come. */
    has(source: UnlockSource): boolean {
      return (
        active?.item.source === source ||
        overview?.source === source ||
        waiting.some((item) => item.source === source)
      );
    },

    /** True while `id` for `source` is still waiting to be collected (active, overview, or queued). */
    isPending(source: UnlockSource, id: string): boolean {
      if (active?.item.source === source && active.item.id === id) return true;
      if (overview?.source === source && overview.ids.includes(id)) return true;
      return waiting.some((item) => item.source === source && item.id === id);
    },

    tick(now: number): void {
      const due = dueAt();
      if (due === null || now < due) return;
      if (!active) open(now);
      else if (active.phase === 'show') active.phase = 'settled';
      else if (active.phase === 'settled') {
        active.phase = 'leaving';
        active.leavingAt = now;
      } else {
        if (isCornerTier(active.tier)) {
          const src = active.item.source;
          const moreCorner = waiting.some(
            (item) => item.source === src && isCornerTier(cardDef(item.id)!.tier),
          );
          if (moreCorner) seenCorner.push(active.item);
          else seenCorner = seenCorner.filter((item) => item.source !== src);
        }
        active = null;
        const next = nextStart();
        if (next !== null && now >= next) open(now);
      }
      changed();
    },

    /** Click, Esc, Enter or Space: jump to the end of the show, then collect. */
    press(now: number, input: { key: boolean; repeat?: boolean }): PressResult {
      if (!active || active.phase === 'leaving') return 'ignored';
      if (input.key) {
        const early = active.shownAt === null || now - active.shownAt < KEY_GUARD_MS;
        if (early || input.repeat) return 'ignored';
      }
      if (active.phase === 'show') active.phase = 'settled';
      else {
        active.phase = 'leaving';
        active.leavingAt = now;
      }
      const phase = active.phase;
      changed();
      return phase;
    },

    /** Gathers all corner cards of the active batch (seen + active + waiting) into an overview modal. */
    expandAll(now: number): boolean {
      if (!active || overview || active.phase === 'leaving' || !isCornerTier(active.tier)) return false;
      const src = active.item.source;
      const fromWaiting = waiting.filter(
        (item) => item.source === src && isCornerTier(cardDef(item.id)!.tier),
      );
      if (1 + fromWaiting.length < 2) return false;
      const fromSeen = seenCorner.filter((item) => item.source === src);
      const batch = [...fromSeen, active.item, ...fromWaiting];
      const sortedIds = sortForPopup(batch.map((item) => item.id));
      const unsaved = batch.some((item) => item.unsaved);
      waiting = waiting.filter(
        (item) => !(item.source === src && isCornerTier(cardDef(item.id)!.tier)),
      );
      seenCorner = seenCorner.filter((item) => item.source !== src);
      let unrevealedGold = 0;
      let unrevealedPrism = 0;
      for (const item of waiting) {
        if (item.source !== src) continue;
        const t = cardDef(item.id)?.tier;
        if (t === 'gold') unrevealedGold += 1;
        else if (t === 'prism') unrevealedPrism += 1;
      }
      active = null;
      overview = {
        key: ++keySeq,
        source: src,
        ids: sortedIds,
        unrevealedGold,
        unrevealedPrism,
        unsaved,
        openedAt: now,
      };
      changed();
      return true;
    },

    /** Closes the overview modal and starts any due remaining cards. */
    closeOverview(now: number): void {
      if (!overview) return;
      overview = null;
      const next = nextStart();
      if (next !== null && now >= next) open(now);
      changed();
    },

    /** Result page closed (its cards only) or song switched (all of them). */
    cancel(source?: UnlockSource): void {
      const keep = (item: Item) => source !== undefined && item.source !== source;
      const before = waiting.length;
      const beforeSeen = seenCorner.length;
      waiting = waiting.filter(keep);
      seenCorner = seenCorner.filter(keep);
      const drop = active !== null && !keep(active.item);
      if (drop) active = null;
      const dropOverview = overview !== null && (source === undefined || overview.source === source);
      if (dropOverview) overview = null;
      if (drop || dropOverview || waiting.length !== before || seenCorner.length !== beforeSeen) changed();
    },
  };
}

export type UnlockQueue = ReturnType<typeof createUnlockQueue>;

/**
 * Returns a copy of `achievements` for the card album with pending gold/prism cards omitted,
 * keeping bronze/silver cards visible and leaving the input object untouched.
 */
export function albumAchievementsWithoutPending(
  achievements: Record<string, AchievementEntry>,
  queue: Pick<UnlockQueue, 'isPending'>,
): Record<string, AchievementEntry> {
  let omitted = false;
  const visible: Record<string, AchievementEntry> = {};
  for (const [id, entry] of Object.entries(achievements)) {
    const tier = cardDef(id)?.tier;
    if (isRevealTier(tier) && UNLOCK_SOURCES.some((source) => queue.isPending(source, id))) {
      omitted = true;
    } else {
      visible[id] = entry;
    }
  }
  return omitted ? visible : achievements;
}
