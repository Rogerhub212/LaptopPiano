// 36 keys = 36 numbered cards: key i from the left (semitones, C3–B5) is card i + 1.
// Same bindings as the 36-key layout in constants/keyboard.ts: a letter plays its white key,
// Shift + letter the black key to its right, K/L double Q/W.
import type { AlbumCard } from './index';

export interface AlbumKeyCard extends AlbumCard {
  svg: string;
}

const WHITE = 'zxcvbnmasdfghjqwertyu', ALT = { k: 'q', l: 'w' }, STEP = [0, 2, 4, 5, 7, 9, 11];
export const LOW = 48;
export const isBlack = (i: number): boolean => [1, 3, 6, 8, 10].includes(i % 12);
const WHITE_AT = new Map([...WHITE].map((k, n) => [k, Math.floor(n / 7) * 12 + STEP[n % 7]]));
for (const [a, b] of Object.entries(ALT)) WHITE_AT.set(a, WHITE_AT.get(b)!);

/** Keyboard event → key index 0–35, or -1. E and B have no black key: with Shift they stay white, as in the app. */
export function keyIndex(e: KeyboardEvent): number {
  if (e.ctrlKey || e.metaKey || e.altKey) return -1;
  const w = WHITE_AT.get(e.key.toLowerCase()); if (w === undefined) return -1;
  return e.shiftKey && isBlack(w + 1) ? w + 1 : w;
}

/** False for typing and for Ctrl / Alt / Meta combinations: the album leaves those alone. */
export function isAlbumKey(e: KeyboardEvent): boolean {
  if (e.ctrlKey || e.metaKey || e.altKey) return false;
  const t = e.target;
  return !(t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)));
}

// 星轨: two orbits, a four-point star and three small stars. Not in cards.js.
const ORBIT = `<g fill="none"><ellipse cx="100" cy="100" rx="84" ry="32" transform="rotate(-24 100 100)" stroke-width="5"/><ellipse cx="100" cy="100" rx="84" ry="32" transform="rotate(38 100 100)" stroke-width="3.5"/></g>
<path stroke="none" d="M100 62 L108 92 L138 100 L108 108 L100 138 L92 108 L62 100 L92 92Z"/><circle cx="177" cy="66" r="9" stroke="none"/><circle cx="34" cy="48" r="7" stroke="none"/><circle cx="140" cy="163" r="7" stroke="none"/>`;

/** Adds each card's emblem; `emblem` is the design's own function from cards.js. */
export function albumCards(cards: AlbumCard[], emblem: (motif: string) => string): AlbumKeyCard[] {
  if (cards.length !== 36 || cards.some((c, i) => c.displayNo !== i + 1)) throw new Error('the album needs cards 1–36 in order');
  return cards.map((c) => ({ ...c, svg: c.motif === 'orbit' ? ORBIT : emblem(c.motif) }));
}

/** Emblems are tiny on a key: drop the finest lines, thicken the rest. */
export const engrave = (svg: string): string => svg
  .replace(/<(circle|ellipse|line)[^>]*stroke-width="0?\.(4\d*)"[^>]*\/>/g, '')
  .replace(/stroke-width="([\d.]+)"/g, (_, w) => `stroke-width="${Math.max(5, w * 1.35)}"`)
  .replace(/ r="([\d.]+)" stroke="none"/g, (_, r) => ` r="${Math.max(4, r)}" stroke="none"`);
