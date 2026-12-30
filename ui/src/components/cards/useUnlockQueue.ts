import { useEffect, useRef, useState } from 'react';
import { prefersReducedMotion } from './cardRuntime';
import { createUnlockQueue, type UnlockOverview, type UnlockQueue, type UnlockView } from './unlockQueue';

/** Runs an unlock queue on the page's clock. */
export function useUnlockQueue(): {
  queue: UnlockQueue;
  view: UnlockView | null;
  overview: UnlockOverview | null;
  revision: number;
} {
  const [view, setView] = useState<UnlockView | null>(null);
  const [overview, setOverview] = useState<UnlockOverview | null>(null);
  const [revision, setRevision] = useState(0);
  const timerRef = useRef<number | null>(null);
  const queueRef = useRef<UnlockQueue | null>(null);
  if (!queueRef.current) {
    const queue: UnlockQueue = createUnlockQueue({
      reduced: prefersReducedMotion,
      onChange: () => {
        setView(queue.view);
        setOverview(queue.overview);
        setRevision((prev) => prev + 1);
        if (timerRef.current !== null) window.clearTimeout(timerRef.current);
        timerRef.current = null;
        const at = queue.wakeAt;
        if (at === null) return;
        const run = () => {
          timerRef.current = null;
          const now = performance.now();
          // Timers may fire a hair early.
          queue.tick(Math.max(now, queue.wakeAt ?? now));
        };
        timerRef.current = window.setTimeout(run, Math.max(0, at - performance.now()));
      },
    });
    queueRef.current = queue;
  }
  const queue = queueRef.current;
  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    },
    [],
  );
  return { queue, view, overview, revision };
}
