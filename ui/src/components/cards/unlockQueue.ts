import type { CardTier } from '../../types/cards.ts';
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
  bronze: { settle: 1350, autoLeave: 3750, leave: 450 },
  silver: { settle: 1350, autoLeave: 3750, leave: 450 },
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

/**
 * Which unlock card is on screen and what a press does to it. No DOM and no clock of its own:
 * callers pass the time in and call `tick` at `wakeAt`. Cards are already granted and saved
 * before they get here, so dropping one only drops its animation.
 */
export function createUnlockQueue(options: UnlockQueueOptions = {}) {
  let waiting: Item[] = [];
  let active: Active | null = null;
  let busy = false;
  let idleSince = Number.NEGATIVE_INFINITY;
  let keySeq = 0;
  let view: UnlockView | null = null;

  const changed = () => {
    view = active && {
      key: active.key,
      id: active.item.id,
      source: active.item.source,
      tier: active.tier,
      phase: active.phase,
      unsaved: active.item.unsaved,
      waiting: waiting.length,
    };
    options.onChange?.();
  };

  const nextStart = (): number | null => {
    if (active || busy || waiting.length === 0) return null;
    return Math.max(idleSince + UNLOCK_DELAY_MS, waiting[0].notBefore);
  };

  const open = (now: number) => {
    const item = waiting.shift();
    if (!item) {
      active = null;
      return;
    }
    const tier = cardDef(item.id)!.tier;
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
      if (busy) active = null;
      else idleSince = now;
      changed();
    },

    /** The player touched the piano outside a run (freestyle). */
    touch(now: number): void {
      idleSince = Math.max(idleSince, now);
      if (!active && waiting.length > 0) changed();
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
      return active?.item.source === source || waiting.some((item) => item.source === source);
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

    /** Result page closed (its cards only) or song switched (all of them). */
    cancel(source?: UnlockSource): void {
      const keep = (item: Item) => source !== undefined && item.source !== source;
      const before = waiting.length;
      waiting = waiting.filter(keep);
      const drop = active !== null && !keep(active.item);
      if (drop) active = null;
      if (drop || waiting.length !== before) changed();
    },
  };
}

export type UnlockQueue = ReturnType<typeof createUnlockQueue>;
