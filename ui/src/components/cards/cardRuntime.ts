/**
 * Typed wrapper around the design snapshot in /cards/ (cards.js + cards.css, PLAN-next §3).
 * cards.js is a classic script that sets window.renderCard / attachTilt / flipCard / CARDS;
 * it is loaded once. React components only go through this module.
 */
import type { Locale } from '../../i18n';
import { STRINGS } from '../../i18n';
import type { CardDef, CertView } from '../../types/cards';
import { CARD_DEFS } from '../../utils/cards';
import { pad3 } from './certView';

/** What the design's renderCard reads. `no` picks the art; the printed number is ours. */
interface DesignCard {
  no: number;
  tier: CardDef['tier'];
  name: string;
  how: string;
  motif: string;
  /** Prism back. Always passed: without it cards.js prints its own sample values. */
  rec: { player: string; date: string; song: string; score: string; seq: number[] };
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
  create: (def: CardDef, locale: Locale, cert?: CertView) => CardElement;
  /** Hover tilt ±max°, light follows the pointer. With `onClick` there is no drag. */
  attachTilt: (el: CardElement, max: number, onClick?: () => void) => void;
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

function designCard(def: CardDef, locale: Locale): DesignCard {
  return {
    no: def.artNo,
    tier: def.tier,
    name: def.name[locale],
    how: def.how[locale],
    motif: def.motif,
    rec: { player: '', date: '', song: '', score: '', seq: [0] },
  };
}

function escapeXml(text: string): string {
  return text.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
}

function setText(root: Element, selector: string, text: string): void {
  root.querySelectorAll(selector).forEach((el) => {
    if (text) el.textContent = text;
    else el.remove();
  });
}

/** cards.js prints numbers and English names by art number: print the definition's instead. */
function printFacts(el: HTMLElement, def: CardDef, locale: Locale, cert: CertView | undefined): void {
  const no = def.displayNo === null ? '' : pad3(def.displayNo);
  el.dataset.no = no;
  // English: the big name already is the English name; no second line.
  const small = locale === 'en' ? '' : def.name.en;
  setText(el, 'text.en', small);
  setText(el, 'text.pr-en', small.toUpperCase());
  setText(el, 'text.no', no && `${no} / 036`);
  setText(el, '.face text.pr-no', no && `No.${no}`);
  setText(el, '.back text.pr-no', [cert?.date, no && `No.${no} / 036`].filter(Boolean).join('   ·   '));

  // Prism back: song and score rows with data only; no melody bars, no "awarded to".
  el.querySelectorAll('.back .pr-note, .back .pr-player').forEach((row) => row.remove());
  const [played, score, awarded] = el.querySelectorAll('.back text.pr-lab');
  awarded?.remove();
  const song = el.querySelector('.back text.pr-song');
  if (cert?.song && song) {
    song.textContent = cert.song;
    song.setAttribute('y', '392');
  } else {
    song?.remove();
    played?.remove();
  }
  if (cert?.score && score) {
    score.textContent = cert.score;
    score.setAttribute('y', cert.song ? '432' : '352');
  } else {
    score?.remove();
  }
}

/** Max text widths in the 500×700 card space, by class. */
const FIT: Record<string, number> = { nm: 412, hw: 300, 'pr-nm': 440, 'pr-how': 440, 'pr-song': 440 };

function build(w: CardsWindow): CardRuntime {
  const render = w.renderCard!;
  const tilt = w.attachTilt!;
  return {
    create(def, locale, cert) {
      const card = designCard(def, locale);
      // renderCard writes its strings into SVG markup as-is.
      let html = render({
        ...card,
        name: escapeXml(card.name),
        how: escapeXml(card.how),
      });
      // Image urls in cards.js are relative to its own folder.
      html = html.replace(/url\((emb\/[^)]+)\)/g, `url(${BASE}$1)`);
      for (const [zh, other] of Object.entries(STRINGS[locale].cards.backText)) {
        html = html.split(`>${zh}<`).join(`>${escapeXml(other)}<`);
      }
      const holder = document.createElement('div');
      holder.innerHTML = html;
      const el = holder.firstElementChild as CardElement;
      printFacts(el, def, locale, cert);
      if (def.artImage) {
        el.querySelector<HTMLElement>('.glass')?.style.setProperty('--img', `url(${def.artImage})`);
      }
      return el;
    },
    attachTilt(el, max, onClick) {
      tilt(el, max, onClick ? { onClick: () => onClick() } : {});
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
