/**
 * Typed wrapper around the design snapshot in /cards/ (cards.js + cards.css, PLAN-next §3).
 * cards.js is a classic script that sets window.renderCard / attachTilt / flipCard / CARDS;
 * it is loaded once. React components only go through this module.
 */
import type { Locale } from '../../i18n';
import { STRINGS } from '../../i18n';
import type { CardDef } from '../../types/cards';
import { CARD_DEFS } from '../../utils/cards';

/** What the design's renderCard reads. `rec` = prism back (the player's unlock record). */
interface DesignCard {
  no: number;
  tier: CardDef['tier'];
  name: string;
  how: string;
  motif: string;
  rec?: PrismRecord;
}

export interface PrismRecord {
  player: string;
  date: string;
  song: string;
  score: string;
  seq: number[];
}

/** Element returned by attachTilt: `_set(rx, ry, animate)` is how flipCard drives it. */
export interface CardElement extends HTMLElement {
  _set?: (rx: number, ry: number, anim: boolean) => void;
}

interface CardsWindow {
  CARDS?: DesignCard[];
  renderCard?: (c: DesignCard) => string;
  attachTilt?: (el: HTMLElement, max?: number, opt?: { onClick?: (e: MouseEvent) => void }) => void;
  flipCard?: (el: HTMLElement) => void;
}

export interface CardRuntime {
  /** Builds one card element (not yet in the document). */
  create: (def: CardDef, locale: Locale, rec?: PrismRecord) => CardElement;
  /** Hover tilt ±max°, light follows the pointer. With `onClick` there is no drag. */
  attachTilt: (el: CardElement, max: number, onClick?: () => void) => void;
  /** Back → face over 1.2 s + one soft sweep (reduced motion: 0.4 s fade). */
  flip: (el: CardElement) => void;
  /** Shrinks text that would overflow the card (call once the element is in the document). */
  fit: (el: HTMLElement) => void;
}

/** ui/public/cards/ is served at the app root (vite base '/', Tauri dist root). */
const BASE = '/cards/';
let loading: Promise<CardRuntime> | null = null;

function cardsWindow(): CardsWindow {
  return window as unknown as CardsWindow;
}

function addStyle(): void {
  if (document.querySelector('link[data-cards-css]')) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = `${BASE}cards.css`;
  link.dataset.cardsCss = '1';
  document.head.appendChild(link);
}

function addScript(): Promise<void> {
  if (cardsWindow().renderCard) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = `${BASE}cards.js`;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('cards.js failed to load'));
    document.head.appendChild(script);
  });
}

function designCard(def: CardDef, locale: Locale, rec?: PrismRecord): DesignCard {
  return { no: def.no, tier: def.tier, name: def.name[locale], how: def.how[locale], motif: def.motif, rec };
}

function escapeXml(text: string): string {
  return text.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
}

/** Max text widths in the 500×700 card space, by class. */
const FIT: Record<string, number> = { nm: 412, hw: 300, 'pr-nm': 440, 'pr-how': 440, 'pr-song': 440, 'pr-player': 440 };

function build(w: CardsWindow): CardRuntime {
  const render = w.renderCard!;
  const tilt = w.attachTilt!;
  const flipCard = w.flipCard!;
  return {
    create(def, locale, rec) {
      const card = designCard(def, locale, rec);
      // renderCard writes its strings into SVG markup as-is.
      let html = render({
        ...card,
        name: escapeXml(card.name),
        how: escapeXml(card.how),
        rec: rec && {
          ...rec,
          player: escapeXml(rec.player),
          song: escapeXml(rec.song),
          score: escapeXml(rec.score),
          date: escapeXml(rec.date),
        },
      });
      // Image urls in cards.js are relative to its own folder.
      html = html.replace(/url\((emb\/[^)]+)\)/g, `url(${BASE}$1)`);
      for (const [zh, other] of Object.entries(STRINGS[locale].cards.backText)) {
        html = html.split(`>${zh}<`).join(`>${escapeXml(other)}<`);
      }
      const holder = document.createElement('div');
      holder.innerHTML = html;
      const el = holder.firstElementChild as CardElement;
      // English: the big name already is the English name; drop the duplicate small line.
      if (locale === 'en') el.querySelectorAll('.face text.en').forEach((t) => (t.textContent = ''));
      return el;
    },
    attachTilt(el, max, onClick) {
      tilt(el, max, onClick ? { onClick: () => onClick() } : {});
    },
    flip(el) {
      flipCard(el);
    },
    fit(el) {
      el.querySelectorAll<SVGTextElement>('svg.art text').forEach((t) => {
        const cls = t.getAttribute('class') ?? '';
        const max = FIT[cls];
        if (!max || t.hasAttribute('textLength')) return;
        let width = 0;
        try {
          width = t.getComputedTextLength();
        } catch {
          return;
        }
        if (width > max) {
          t.setAttribute('textLength', String(max));
          t.setAttribute('lengthAdjust', 'spacingAndGlyphs');
        }
      });
    },
  };
}

/** Loads /cards/cards.js + cards.css once; later calls share the same promise. */
export function loadCardRuntime(locale: Locale): Promise<CardRuntime> {
  if (!loading) {
    addStyle();
    loading = addScript()
      .then(() => {
        const w = cardsWindow();
        if (!w.renderCard || !w.attachTilt || !w.flipCard) throw new Error('cards.js is missing its API');
        return build(w);
      })
      .catch((err) => {
        loading = null; // let a later open try again
        throw err;
      });
  }
  return loading.then((rt) => {
    // Keep the design's own list in step with the contract and the current language.
    cardsWindow().CARDS = CARD_DEFS.map((def) => designCard(def, locale));
    return rt;
  });
}

export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
}
