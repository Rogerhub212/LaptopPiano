import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { STRINGS, type Locale } from '../../../i18n';
import type { CardDef } from '../../../types/cards';
import type { AchievementEntry, SongRecord } from '../../../types/records';
import { cardDef } from '../cardFlow';
import { loadCardRuntime, prefersReducedMotion, type CardElement, type CardRuntime } from '../cardRuntime';
import { CardView } from '../CardView';
import { ALBUM_SIGNATURE, albumCardList, certView, unlockDate } from '../certView';
import { acquireScene } from '../sceneLease';
import { TIER_TIMING, type UnlockOverview, type UnlockPhase, type UnlockQueue, type UnlockView } from '../unlockQueue';
import { clamp01, easeOut, smooth } from './ease';
import type { UnlockScene, UnlockSubject } from './scene';
import { playUnlockSound, type UnlockSound } from './sound';

interface UnlockPopupProps {
  locale: Locale;
  queue: UnlockQueue;
  view: UnlockView | null;
  overview?: UnlockOverview | null;
  achievements: Record<string, AchievementEntry>;
  songs: Record<string, SongRecord>;
  /** App master volume, 0..1. */
  volume: number;
}

interface ShowProps extends Omit<UnlockPopupProps, 'view'> {
  view: UnlockView;
  def: CardDef;
  runtime: CardRuntime | null;
  reduced: boolean;
}

const PRESS_KEYS = ['Escape', 'Enter', ' '];
const DRAG_PX = 5;
/** A model that takes longer than this is treated as one that can't be shown. */
const LOAD_LIMIT_MS = 15000;
const MOTES = 90;

/** While a card is up, no key reaches the page; neither does the rest of a press that closed it. */
function useUnlockKeys(queue: UnlockQueue, overview: UnlockOverview | null): void {
  const overviewRef = useRef(overview);
  overviewRef.current = overview;
  useEffect(() => {
    const held = new Set<string>();
    const onDown = (e: KeyboardEvent) => {
      const ov = overviewRef.current ?? queue.overview;
      if (!queue.view && !ov) {
        if (e.repeat && held.has(e.code)) {
          e.preventDefault();
          e.stopImmediatePropagation();
        } else {
          held.delete(e.code);
        }
        return;
      }
      e.stopImmediatePropagation();
      // A key held since before the card opened keeps its keyup: the piano still has to release it.
      if (!e.repeat) held.add(e.code);
      if (ov) {
        if (PRESS_KEYS.includes(e.key)) {
          e.preventDefault();
          if (e.repeat) return;
          if (e.key === 'Escape' || performance.now() - ov.openedAt >= 150) {
            queue.closeOverview(performance.now());
          }
        } else if (e.key === 'Tab') {
          e.preventDefault();
        }
        return;
      }
      if (PRESS_KEYS.includes(e.key)) {
        e.preventDefault();
        if (
          (e.key === 'Enter' || e.key === ' ') &&
          e.target instanceof HTMLElement &&
          e.target.closest('.unlock-view-all')
        ) {
          if (!e.repeat) queue.expandAll(performance.now());
          return;
        }
        queue.press(performance.now(), { key: true, repeat: e.repeat });
      } else if (e.key === 'Tab') {
        e.preventDefault();
        const showAllBtn = document.querySelector<HTMLButtonElement>('.unlock-view-all');
        if (showAllBtn) showAllBtn.focus();
      }
    };
    const onUp = (e: KeyboardEvent) => {
      if (!held.delete(e.code)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    const onBlur = () => held.clear();
    window.addEventListener('keydown', onDown, true);
    window.addEventListener('keyup', onUp, true);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onDown, true);
      window.removeEventListener('keyup', onUp, true);
      window.removeEventListener('blur', onBlur);
    };
  }, [queue]);
}

interface Beat {
  /** Seconds into the show. */
  t: number;
  dt: number;
  /** Exit progress 0..1, null before it. */
  x: number | null;
}

/**
 * Runs `paint` every frame. `started`: the show's clock runs (a prism scene waits for its model).
 * Skipping moves the clock to the end of the show.
 */
function useShowClock(view: UnlockView, started: boolean, paint: (beat: Beat) => void): void {
  const paintRef = useRef(paint);
  paintRef.current = paint;
  const phaseRef = useRef(view.phase);
  phaseRef.current = view.phase;
  useEffect(() => {
    if (!started) return;
    const { settle, leave } = TIER_TIMING[view.tier];
    let zero = performance.now();
    let last = zero;
    let leftAt: number | null = null;
    let raf = 0;
    const frame = () => {
      const now = performance.now();
      if (phaseRef.current !== 'show' && now - zero < settle) zero = now - settle;
      if (phaseRef.current === 'leaving') leftAt ??= now;
      paintRef.current({
        t: (now - zero) / 1000,
        dt: Math.min(0.05, (now - last) / 1000),
        x: leftAt === null ? null : clamp01((now - leftAt) / leave),
      });
      last = now;
      raf = requestAnimationFrame(frame);
    };
    frame();
    return () => cancelAnimationFrame(raf);
  }, [started, view.tier]);
}

function useUnlockSound(view: UnlockView, started: boolean, volume: number, reduced: boolean): void {
  const soundRef = useRef<UnlockSound | null>(null);
  const skippedRef = useRef(false);
  const startedAtRef = useRef(0);
  useEffect(() => {
    if (!started) return;
    // Skipped while the model was loading: there is no show left to go with the sound.
    if (view.phase === 'leaving' || (view.phase === 'settled' && !reduced)) return;
    startedAtRef.current = performance.now();
    const sound = playUnlockSound(view.tier, volume, reduced);
    soundRef.current = sound;
    return () => sound.dispose();
    // The volume and phase the show starts with are the ones that count.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [started, view.tier]);
  useEffect(() => {
    if (view.phase === 'show' || skippedRef.current || reduced) return;
    skippedRef.current = true;
    const played = performance.now() - startedAtRef.current;
    if (played < TIER_TIMING[view.tier].settle - 100) soundRef.current?.hush();
  }, [reduced, view.phase, view.tier]);
}

/** Middle of the album button in the top bar: collected cards fly there. */
function albumSpot(): { x: number; y: number } {
  const box = document.querySelector('.album-btn')?.getBoundingClientRect();
  if (!box || box.width === 0) return { x: window.innerWidth - 60, y: 28 };
  return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
}

function pulseAlbum(): void {
  if (prefersReducedMotion()) return;
  document
    .querySelector('.album-btn')
    ?.animate(
      [{ transform: 'scale(1)' }, { transform: 'scale(1.09)', borderColor: '#e6c472' }, { transform: 'scale(1)' }],
      { duration: 420 },
    );
}

/** A click that was not the end of a drag. */
function useTap(queue: UnlockQueue) {
  const downRef = useRef<[number, number] | null>(null);
  return {
    onPointerDown: (e: React.PointerEvent) => {
      downRef.current = [e.clientX, e.clientY];
    },
    onClick: (e: React.MouseEvent) => {
      const from = downRef.current;
      downRef.current = null;
      if (from && Math.hypot(e.clientX - from[0], e.clientY - from[1]) > DRAG_PX) return;
      queue.press(performance.now(), { key: false });
    },
  };
}

/** Builds the design card into a div; the show turns it with `_set`. */
function useCardFace(
  runtime: CardRuntime | null,
  { def, view, achievements, songs, locale }: ShowProps,
): { hostRef: React.RefObject<HTMLDivElement | null>; cardRef: React.RefObject<CardElement | null> } {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const cardRef = useRef<CardElement | null>(null);
  useEffect(() => {
    const host = hostRef.current;
    if (!runtime || !host) return;
    const el = runtime.create(def, locale, certView(def, achievements[def.id], songs, locale));
    runtime.attachTilt(el, 8, () => {});
    host.replaceChildren(el);
    runtime.fit(el);
    cardRef.current = el;
    return () => {
      host.replaceChildren();
      cardRef.current = null;
    };
    // One card per show.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runtime, def, locale, view.key]);
  return { hostRef, cardRef };
}

/** Obstacle measurement and non-overlapping corner placement. */
interface BoxRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface CornerLayout {
  compact: boolean;
  width: number | null;
  cardW: number;
  right: number;
  bottom: number;
  scale: number;
}

const OBSTACLE_SELECTOR =
  '.result-card, .result-actions button, .result-close, .result-cards-summary';

function measureObstacles(): BoxRect[] {
  const out: BoxRect[] = [];
  document.querySelectorAll(OBSTACLE_SELECTOR).forEach((el) => {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) {
      out.push({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });
    }
  });
  return out;
}

function rectsOverlap(a: BoxRect, b: BoxRect, pad = 0): boolean {
  return !(
    a.right + pad <= b.left ||
    a.left - pad >= b.right ||
    a.bottom + pad <= b.top ||
    a.top - pad >= b.bottom
  );
}

function computeCornerLayout(measuredW = 0, measuredH = 0): CornerLayout {
  if (typeof window === 'undefined') {
    return { compact: false, width: null, cardW: 104, right: 26, bottom: 150, scale: 1 };
  }
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const obstacles = measureObstacles();
  const estW = Math.max(336, measuredW || 336);
  const estH = Math.max(195, measuredH || 195);
  const defaultRect: BoxRect = {
    left: vw - 26 - estW,
    right: vw - 26,
    top: vh - 150 - estH,
    bottom: vh - 150,
  };
  const defaultFits =
    defaultRect.left >= 12 &&
    defaultRect.top >= 12 &&
    !obstacles.some((o) => rectsOverlap(defaultRect, o, 12));
  if (defaultFits) {
    return { compact: false, width: null, cardW: 104, right: 26, bottom: 150, scale: 1 };
  }

  const right = 14;
  const bottom = 16;
  const obsRight = obstacles.length ? Math.max(...obstacles.map((r) => r.right)) : 0;
  const availW = obsRight > 0 ? Math.max(120, vw - obsRight - 12 - right) : Math.max(180, vw - 28);
  const availH = Math.max(120, vh - 16 - bottom);
  let width: number;
  let cardW: number;
  if (availW >= 290) {
    width = Math.min(310, availW);
    cardW = 72;
  } else if (availW >= 210) {
    width = Math.min(240, availW);
    cardW = 48;
  } else {
    width = 220;
    cardW = 44;
  }
  const actualW = Math.max(width, measuredW > 0 && measuredW <= width + 24 ? measuredW : width);
  const actualH = measuredH > 0 ? measuredH : 160;
  const scaleW = actualW > availW ? availW / actualW : 1;
  const scaleH = actualH > availH ? availH / actualH : 1;
  const scale = Math.floor(Math.max(0.55, Math.min(1, scaleW, scaleH)) * 1000) / 1000;
  return { compact: true, width, cardW, right, bottom, scale };
}

function useLayoutTick(): number {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const bump = () => setTick((v) => v + 1);
    window.addEventListener('resize', bump);
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(bump) : null;
    const stack = document.querySelector('.result-stack');
    const card = document.querySelector('.result-card');
    if (observer && stack) observer.observe(stack);
    if (observer && card) observer.observe(card);
    return () => {
      window.removeEventListener('resize', bump);
      observer?.disconnect();
    };
  }, []);
  return tick;
}

/** 铜 / 银: a small card slides into the corner, turns over and leaves by itself. */
const CornerShow: React.FC<ShowProps> = (props) => {
  const { view, def, queue, locale, runtime, reduced, volume } = props;
  const c = STRINGS[locale].cards;
  const boxRef = useRef<HTMLDivElement | null>(null);
  const { hostRef, cardRef } = useCardFace(runtime, props);
  const tap = useTap(queue);
  const layoutTick = useLayoutTick();
  const [layout, setLayout] = useState<CornerLayout>(() => computeCornerLayout());
  const layoutRef = useRef(layout);
  layoutRef.current = layout;

  useLayoutEffect(() => {
    const el = boxRef.current;
    const mw = el?.offsetWidth ?? 0;
    const mh = el?.offsetHeight ?? 0;
    const next = computeCornerLayout(mw, mh);
    setLayout((prev) =>
      prev.compact === next.compact &&
      prev.width === next.width &&
      prev.cardW === next.cardW &&
      prev.right === next.right &&
      prev.bottom === next.bottom &&
      prev.scale === next.scale
        ? prev
        : next,
    );
  }, [layoutTick, view.key, view.cornerRemaining, locale]);

  useUnlockSound(view, true, volume, reduced);
  useShowClock(view, true, ({ t, x }) => {
    const box = boxRef.current;
    if (!box) return;
    const gone = smooth(0, 1, x ?? 0);
    const sc = layoutRef.current.scale;
    const scalePart = sc < 1 ? ` scale(${sc})` : '';
    box.style.transform = reduced
      ? scalePart.trim() || 'none'
      : `translateX(${(1 - easeOut(t / 0.55)) * 120 + gone * 120}%)${scalePart}`;
    box.style.opacity = String(reduced ? 1 - gone : 1);
    cardRef.current?._set?.(0, reduced ? 0 : -180 * (1 - smooth(0.35, 1.35, t)), false);
    cardRef.current?.classList.toggle('swept', t > 1.35);
  });
  const hint = view.cornerRemaining <= 1 ? c.collectHint : c.nextHint;
  return (
    <div
      ref={boxRef}
      className={`unlock-corner${layout.compact ? ' compact' : ''} ${view.tier}`}
      data-card={def.id}
      data-phase={view.phase}
      style={{
        right: layout.right,
        bottom: layout.bottom,
        width: layout.width ?? undefined,
        transformOrigin: 'bottom right',
      }}
      role="status"
      {...tap}
    >
      <span className="unlock-corner-counter" data-testid="card-counter">
        {c.cornerCounter(view.cornerIndex, view.cornerTotal)}
      </span>
      <div
        ref={hostRef}
        className="unlock-corner-card"
        style={{ width: layout.cardW, '--corner-card-w': `${layout.cardW}px` } as React.CSSProperties}
      />
      <div className="unlock-corner-body">
        <small>{c.tierCard[view.tier]}</small>
        <h3>{def.name[locale]}</h3>
        <p>{def.how[locale]}</p>
        {view.unsaved && <p className="unlock-unsaved">{c.unsaved}</p>}
        <div className="unlock-corner-actions">
          <p className={`unlock-corner-next${view.phase === 'settled' ? ' on' : ''}`}>{hint}</p>
          {view.cornerRemaining >= 2 && (
            <button
              type="button"
              className="unlock-view-all"
              data-testid="show-all-btn"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                queue.expandAll(performance.now());
              }}
            >
              {c.showAll}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

const noise = (i: number, k: number) => {
  const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
  return x - Math.floor(x);
};

function drawMotes(canvas: HTMLCanvasElement, t: number): void {
  const pen = canvas.getContext('2d');
  if (!pen) return;
  const w = window.innerWidth;
  const h = window.innerHeight;
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  pen.clearRect(0, 0, w, h);
  const x = t - 0.6;
  if (x <= 0) return;
  pen.fillStyle = '#ffd993';
  for (let i = 0; i < MOTES; i++) {
    const a = noise(i, 1) * 6.2832;
    const s = noise(i, 2);
    const r = 40 + 200 * noise(i, 3) + (1 - Math.exp(-x * (1.2 + s))) * (90 + 260 * s);
    const alpha =
      smooth(0, 0.2, x) *
      (1 - smooth(1.6 + s * 2, 2.6 + s * 2.4, x)) *
      (0.3 + 0.7 * Math.abs(Math.sin(x * 3 + i)));
    if (alpha <= 0) continue;
    pen.globalAlpha = alpha;
    pen.beginPath();
    pen.arc(
      w / 2 + Math.cos(a) * r,
      h / 2 + Math.sin(a) * r * 1.05 + x * x * 5,
      0.8 + 2 * noise(i, 4) ** 3,
      0,
      7,
    );
    pen.fill();
  }
  pen.globalAlpha = 1;
}

export function unlockShowAriaLabel(
  tier: 'gold' | 'prism',
  phase: UnlockPhase,
  cardName: string,
  locale: Locale,
): string {
  const c = STRINGS[locale].cards;
  return phase === 'show' ? c.unrevealedCard(tier) : c.gotCard(cardName);
}

/** 金: a line of light (the card's edge), it turns open, a soft light sweeps over. */
const GoldShow: React.FC<ShowProps> = (props) => {
  const { view, def, queue, locale, runtime, reduced, volume } = props;
  const veilRef = useRef<HTMLDivElement | null>(null);
  const haloRef = useRef<HTMLDivElement | null>(null);
  const lineRef = useRef<HTMLDivElement | null>(null);
  const motesRef = useRef<HTMLCanvasElement | null>(null);
  const { hostRef, cardRef } = useCardFace(runtime, props);
  const spotRef = useRef<{ x: number; y: number } | null>(null);
  const restRef = useRef(false);
  const tap = useTap(queue);
  const end = TIER_TIMING.gold.settle / 1000;
  const revealed = view.phase !== 'show';
  useUnlockSound(view, true, volume, reduced);
  useShowClock(view, true, ({ t, x }) => {
    const veil = veilRef.current;
    const halo = haloRef.current;
    const line = lineRef.current;
    const motes = motesRef.current;
    const host = hostRef.current;
    if (!veil || !halo || !line || !motes || !host) return;
    const e = easeOut((t - 0.55) / 1.75);
    const glow = smooth(0.5, 1.1, t) * (0.55 + 0.45 * Math.exp(-Math.max(t - 1.1, 0) * 1.4));
    if (x === null) {
      veil.style.opacity = String(0.87 * smooth(0, 0.35, t));
      line.style.opacity = String(reduced ? 0 : smooth(0.1, 0.4, t) * (1 - smooth(0.62, 0.95, t)));
      line.style.transform = `scaleY(${0.05 + 0.95 * easeOut((t - 0.1) / 0.45)})`;
      host.style.opacity = t > 0.55 ? '1' : '0';
      host.style.transform = `scale(${0.9 + 0.1 * e})`;
      halo.style.opacity = String(glow);
      cardRef.current?.classList.toggle('swept', t > 1.75);
      if (t < end) cardRef.current?._set?.(0, -450 * (1 - e), false);
      else if (!restRef.current && cardRef.current) {
        restRef.current = true;
        cardRef.current._set?.(0, 0, true);
      }
      if (!reduced) drawMotes(motes, t);
      return;
    }
    const spot = (spotRef.current ??= albumSpot());
    const k = x * x * (3 - 2 * x);
    veil.style.opacity = String(0.87 * (1 - smooth(0.25, 1, x)));
    halo.style.opacity = String(glow * (1 - x));
    motes.style.opacity = String(1 - x);
    if (reduced) {
      host.style.opacity = String(1 - x);
      return;
    }
    host.style.transform = `translate(${(spot.x - window.innerWidth / 2) * k}px, ${
      (spot.y - window.innerHeight / 2) * k
    }px) scale(${1 - 0.94 * k})`;
  });
  return (
    <div
      className="unlock-layer gold"
      data-card={def.id}
      data-phase={view.phase}
      role="dialog"
      aria-modal="true"
      aria-label={unlockShowAriaLabel('gold', view.phase, def.name[locale], locale)}
      {...tap}
    >
      <div ref={veilRef} className="unlock-veil" />
      <div ref={haloRef} className="unlock-halo" />
      <canvas ref={motesRef} className="unlock-motes" />
      <div ref={lineRef} className="unlock-line" />
      <div ref={hostRef} className="unlock-card" aria-hidden={!revealed || undefined}>
        {!runtime && revealed && <CardText def={def} locale={locale} />}
      </div>
      <Caption {...props} title={false} />
    </div>
  );
};

/** The words of a card, for when even the flat faces did not load. */
const CardText: React.FC<{ def: CardDef; locale: Locale }> = ({ def, locale }) => (
  <div className="unlock-text">
    <h2>{def.name[locale]}</h2>
    <p>{def.how[locale]}</p>
  </div>
);

const Caption: React.FC<ShowProps & { title: boolean; revealed?: boolean }> = ({ view, def, locale, title, revealed }) => {
  const c = STRINGS[locale].cards;
  const showTitle = title && (revealed ?? view.phase !== 'show');
  return (
    <div className={`unlock-caption${view.phase === 'settled' ? ' on' : ''}`} aria-live="polite">
      {view.unsaved && <p className="unlock-unsaved">{c.unsaved}</p>}
      {showTitle && (
        <div>
          <h2>{def.name[locale]}</h2>
          <p>{def.how[locale]}</p>
        </div>
      )}
      <p className="unlock-hint">{c.collectHint}</p>
    </div>
  );
};

/** 幻彩: the 3D badge (全册: the closed album). Without 3D, the flat card goes the same way. */
const PrismShow: React.FC<ShowProps> = (props) => {
  const { view, def, queue, locale, runtime, reduced, volume, achievements, songs } = props;
  const hostRef = useRef<HTMLDivElement | null>(null);
  const veilRef = useRef<HTMLDivElement | null>(null);
  const flatRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<UnlockScene | null>(null);
  const spotRef = useRef<{ x: number; y: number } | null>(null);
  const [stage, setStage] = useState<'loading' | 'scene' | 'flat'>('loading');
  const tap = useTap(queue);
  const cert = certView(def, achievements[def.id], songs, locale);
  const revealed = view.phase !== 'show' || stage === 'flat';
  const effectivePhase: UnlockPhase = stage === 'flat' && view.phase === 'show' ? 'settled' : view.phase;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const stop = new AbortController();
    // No WebGL, a failed load, a lost context or another 3D scene taking over all end here: the
    // flat card, already settled, collected the same way.
    const goFlat = () => {
      if (stop.signal.aborted) return;
      close();
      setStage('flat');
      queue.settle(view.key, performance.now());
    };
    const lease = acquireScene(goFlat);
    const timer = window.setTimeout(goFlat, LOAD_LIMIT_MS);
    const close = () => {
      window.clearTimeout(timer);
      sceneRef.current = null;
      stop.abort();
      lease.release();
    };
    const subject: UnlockSubject = def.badge
      ? { kind: def.badge, cert }
      : {
          kind: 'album',
          cards: albumCardList(achievements, locale),
          cert: { date: unlockDate(achievements[def.id]) },
          locale,
          sign: ALBUM_SIGNATURE,
        };
    void (async () => {
      try {
        const { openUnlockScene } = await import('./scene');
        stop.signal.throwIfAborted();
        const scene = await openUnlockScene(host, subject, { reduced, signal: stop.signal, onLost: goFlat });
        window.clearTimeout(timer);
        sceneRef.current = scene;
        setStage('scene');
        queue.started(view.key, performance.now());
      } catch (e) {
        if (!stop.signal.aborted) console.warn('3D unlock unavailable, showing the flat card', e);
        goFlat();
      }
    })();
    return close;
    // One scene per show.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.key]);

  useUnlockSound(view, stage !== 'loading', volume, reduced || stage === 'flat');
  useShowClock(view, true, ({ t, x }) => {
    if (veilRef.current) {
      veilRef.current.style.opacity = String(x === null ? smooth(0, 0.6, t) : 1 - smooth(0.25, 1, x));
    }
    if (flatRef.current && x !== null) flatRef.current.style.opacity = String(1 - smooth(0, 0.6, x));
  });
  useShowClock(view, stage === 'scene', ({ t, dt, x }) => {
    if (x === null) sceneRef.current?.frame(t, dt);
    else if (reduced && hostRef.current) hostRef.current.style.opacity = String(1 - x);
    else sceneRef.current?.leave(t, x, (spotRef.current ??= albumSpot()));
  });

  return (
    <div
      className="unlock-layer prism"
      data-card={def.id}
      data-phase={view.phase}
      data-stage={stage}
      role="dialog"
      aria-modal="true"
      aria-label={unlockShowAriaLabel('prism', effectivePhase, def.name[locale], locale)}
      {...tap}
    >
      <div ref={veilRef} className="unlock-veil" />
      <div ref={hostRef} className="unlock-scene" />
      {stage === 'flat' && (
        <div ref={flatRef} className="unlock-card flat">
          {runtime ? (
            <CardView
              runtime={runtime}
              def={def}
              locale={locale}
              mode={{ kind: 'show' }}
              cert={cert}
              width={Math.round(Math.min(330, window.innerHeight * 0.48))}
              label={def.name[locale]}
            />
          ) : (
            <CardText def={def} locale={locale} />
          )}
        </div>
      )}
      <Caption {...props} title revealed={revealed} />
    </div>
  );
};

interface OverviewModalProps {
  overview: UnlockOverview;
  locale: Locale;
  runtime: CardRuntime | null;
  achievements: Record<string, AchievementEntry>;
  songs: Record<string, SongRecord>;
  onClose: () => void;
}

const OverviewModal: React.FC<OverviewModalProps> = ({
  overview,
  locale,
  runtime,
  achievements,
  songs,
  onClose,
}) => {
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const collectBtnRef = useRef<HTMLButtonElement | null>(null);
  const layoutTick = useLayoutTick();
  void layoutTick;

  const defs = useMemo(
    () =>
      overview.ids
        .map((id) => cardDef(id))
        .filter((d): d is CardDef => Boolean(d)),
    [overview.ids],
  );
  const c = STRINGS[locale].cards;
  const totalCount = defs.length + overview.unrevealedGold + overview.unrevealedPrism;
  const title = c.overviewTitle(totalCount, overview.source === 'result');
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const cols = vw < 620 ? 1 : defs.length === 1 ? 1 : defs.length === 2 || defs.length === 4 ? 2 : 3;
  const cardW = defs.length >= 7 ? 48 : defs.length >= 4 ? 54 : 62;

  useEffect(() => {
    collectBtnRef.current?.focus();
  }, [overview.key]);

  const handleBlankClick = (e: React.MouseEvent) => {
    if (
      e.target === backdropRef.current ||
      e.target === panelRef.current ||
      e.target === gridRef.current
    ) {
      onClose();
    }
  };

  return (
    <div
      ref={backdropRef}
      className="unlock-overview-backdrop"
      data-testid="overview-modal"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={handleBlankClick}
    >
      <div ref={panelRef} className="unlock-overview-panel" data-cols={cols}>
        <h2 className="unlock-overview-title" data-testid="overview-title">
          {title}
        </h2>
        <div
          ref={gridRef}
          className="unlock-overview-grid"
          data-testid="overview-grid"
          style={{ '--overview-cols': cols } as React.CSSProperties}
        >
          {defs.map((def) => (
            <div
              key={def.id}
              className={`unlock-overview-item tier-${def.tier}`}
              data-testid="overview-card"
              data-card={def.id}
              data-tier={def.tier}
            >
              <div className="unlock-overview-face" style={{ width: cardW }}>
                {runtime ? (
                  <CardView
                    runtime={runtime}
                    def={def}
                    locale={locale}
                    mode={{ kind: 'show' }}
                    cert={certView(def, achievements[def.id], songs, locale)}
                    width={cardW}
                    label={def.name[locale]}
                  />
                ) : (
                  <div className="unlock-overview-fallback" />
                )}
              </div>
              <div className="unlock-overview-meta">
                <small className={`unlock-overview-tier ${def.tier}`}>{c.tierCard[def.tier]}</small>
                <strong className="unlock-overview-name">{def.name[locale]}</strong>
                <p className="unlock-overview-how">{def.how[locale]}</p>
              </div>
            </div>
          ))}
        </div>
        {(overview.unrevealedGold > 0 || overview.unrevealedPrism > 0) && (
          <div className="unlock-overview-more">
            {overview.unrevealedGold > 0 && (
              <span className="unlock-overview-mystery tier-gold" data-testid="overview-mystery-gold">
                {c.moreTierCards('gold', overview.unrevealedGold)}
              </span>
            )}
            {overview.unrevealedPrism > 0 && (
              <span className="unlock-overview-mystery tier-prism" data-testid="overview-mystery-prism">
                {c.moreTierCards('prism', overview.unrevealedPrism)}
              </span>
            )}
          </div>
        )}
        {overview.unsaved && <p className="unlock-unsaved">{c.unsaved}</p>}
        <button
          ref={collectBtnRef}
          type="button"
          className="unlock-overview-collect"
          data-testid="overview-collect-btn"
          onClick={onClose}
        >
          {c.overviewCollect}
        </button>
      </div>
    </div>
  );
};

/** Shows the queue's current card. Always mounted: it also owns the keyboard while a card is up. */
export const UnlockPopup: React.FC<UnlockPopupProps> = (props) => {
  const { locale, queue, view, overview, achievements, songs } = props;
  const [runtime, setRuntime] = useState<CardRuntime | null>(null);
  const key = view?.key ?? 0;
  const activeOverview = overview ?? queue.overview;
  const overviewKey = activeOverview?.key ?? 0;
  useUnlockKeys(queue, activeOverview);

  // The second frame starts after the first one, with the card in it, was painted.
  useEffect(() => {
    if (!key) return;
    let raf = requestAnimationFrame(() => {
      raf = requestAnimationFrame(() => queue.shown(key, performance.now()));
    });
    return () => cancelAnimationFrame(raf);
  }, [key, queue]);

  useEffect(() => {
    let alive = true;
    loadCardRuntime(locale).then(
      (rt) => alive && setRuntime(rt),
      () => {}, // the words are shown instead; the next card tries again
    );
    return () => {
      alive = false;
    };
  }, [key, overviewKey, locale]);

  const leaving = view?.phase === 'leaving';
  useEffect(() => {
    if (leaving) return pulseAlbum;
  }, [key, leaving]);

  if (activeOverview) {
    return (
      <OverviewModal
        overview={activeOverview}
        locale={locale}
        runtime={runtime}
        achievements={achievements}
        songs={songs}
        onClose={() => queue.closeOverview(performance.now())}
      />
    );
  }

  const def = view ? cardDef(view.id) : undefined;
  if (!view || !def) return null;
  const show: ShowProps = { ...props, view, def, runtime, reduced: prefersReducedMotion() };
  if (view.tier === 'prism') return <PrismShow key={view.key} {...show} />;
  if (view.tier === 'gold') return <GoldShow key={view.key} {...show} />;
  return <CornerShow key={view.key} {...show} />;
};
