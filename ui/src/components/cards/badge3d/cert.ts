import type { BadgeKind, CertView } from '../../../types/cards';

/** Engraving on the back plate. Rows and gaps come from the final design; missing rows close up. */

const CJK_FONT = '"Songti SC","SimSun",Georgia,serif';
const LATIN_FONT = 'Georgia,"Songti SC","SimSun",serif';
const INK = '#3a1c05';
const CJK = /[\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef]/;

interface RowStyle {
  size: number;
  bold?: boolean;
  /** Distance from the previous row's baseline. */
  gap: number;
  /** Smallest scale before the text is cut. */
  min?: number;
  /** Share of the plate's width it may take. */
  share?: number;
}

interface PlateStyle {
  /** Canvas size in px. */
  size: [number, number];
  /** Middle of the text block in the design. */
  center: number;
  star: RowStyle;
  name: RowStyle;
  song: RowStyle;
  score: RowStyle;
  rule: { width: number; gap: number };
  date: RowStyle;
  no: RowStyle;
  /** Date and number share one row. */
  joined: boolean;
  /** Room for text at a given height. */
  room: (y: number) => number;
}

/** Card names shrink much further than titles before they are cut. */
const NAME = { min: 0.3, share: 0.8 };

const round = (radius: number) => (y: number) => 2 * Math.sqrt(Math.max(0, radius ** 2 - (y - 512) ** 2));

export const PLATES: Record<BadgeKind, PlateStyle> = {
  heart: {
    size: [1024, 1024],
    center: 488,
    star: { size: 60, gap: 0 },
    name: { size: 120, bold: true, gap: 140, ...NAME },
    song: { size: 50, gap: 130 },
    score: { size: 46, gap: 75 },
    rule: { width: 360, gap: 50 },
    date: { size: 36, gap: 80 },
    no: { size: 36, gap: 80 },
    joined: true,
    room: round(365),
  },
  run: {
    size: [640, 1413],
    center: 765,
    star: { size: 60, gap: 0 },
    name: { size: 150, bold: true, gap: 190, ...NAME },
    song: { size: 52, gap: 130 },
    score: { size: 56, gap: 85 },
    rule: { width: 300, gap: 75 },
    date: { size: 40, gap: 100 },
    no: { size: 40, gap: 65 },
    joined: false,
    // Pointed arch: full width only below the shoulders.
    room: (y) => 540 * Math.min(1, Math.sqrt(Math.max(0, y) / 480)),
  },
  orbit: {
    size: [1024, 1024],
    center: 508,
    star: { size: 52, gap: 0 },
    name: { size: 144, bold: true, gap: 150, ...NAME },
    song: { size: 66, bold: true, gap: 105 },
    score: { size: 84, bold: true, gap: 105 },
    rule: { width: 300, gap: 50 },
    date: { size: 48, bold: true, gap: 80 },
    no: { size: 46, bold: true, gap: 67 },
    joined: false,
    room: round(450),
  },
};

type Row = RowStyle & { text: string };
const RULE_HEIGHT = 3;
const MIN_SCALE = 0.7;

const fontOf = (row: Row, size: number) =>
  `${row.bold ? 'bold ' : ''}${size}px ${row.text === '✦' || CJK.test(row.text) ? CJK_FONT : LATIN_FONT}`;

/** Shrinks first, then cuts with an ellipsis. Leaves the chosen font set on `x`. */
export function fitText(x: CanvasRenderingContext2D, row: Row, room: number): string {
  const min = Math.round(row.size * (row.min ?? MIN_SCALE));
  for (let size = row.size; size >= min; size -= 2) {
    x.font = fontOf(row, size);
    if (x.measureText(row.text).width <= room) return row.text;
  }
  const chars = Array.from(row.text);
  while (chars.length > 1) {
    chars.pop();
    const cut = `${chars.join('').trimEnd()}…`;
    if (x.measureText(cut).width <= room) return cut;
  }
  return '…';
}

export function drawCert(kind: BadgeKind, cert: CertView): HTMLCanvasElement {
  const plate = PLATES[kind];
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = plate.size;
  const x = canvas.getContext('2d');
  if (!x) throw new Error('2D canvas unavailable');
  x.textAlign = 'center';

  const row = (style: RowStyle, text: string | undefined): Row[] => {
    const clean = text?.trim();
    return clean ? [{ ...style, text: clean }] : [];
  };
  const no = cert.no && `No.${cert.no}`;
  const head = [
    ...row(plate.star, '✦'),
    ...row(plate.name, cert.name),
    ...row(plate.song, cert.song),
    ...row(plate.score, cert.score),
  ];
  const foot = plate.joined
    ? row(plate.date, [cert.date, no].filter(Boolean).join('  ·  '))
    : [...row(plate.date, cert.date), ...row(plate.no, no)];
  // The first row under the rule keeps the rule's distance whichever row it is.
  if (foot.length) foot[0] = { ...foot[0], gap: plate.date.gap };

  let y = 0;
  const placed: { row: Row; y: number }[] = [];
  const place = (r: Row) => {
    if (placed.length) y += r.gap;
    placed.push({ row: r, y });
  };
  head.forEach(place);
  let ruleY: number | null = null;
  if (foot.length) {
    y += Math.max(plate.rule.gap, head[head.length - 1].size * 0.6);
    ruleY = y;
    foot.forEach(place);
  }
  const shift = plate.center - (y - head[0].size * 0.75) / 2;

  const cx = canvas.width / 2;
  for (const p of placed) {
    const base = p.y + shift;
    const room = Math.min(plate.room(base), plate.room(base - p.row.size * 0.75)) * (p.row.share ?? 1);
    const text = fitText(x, p.row, room);
    x.fillStyle = 'rgba(255,226,160,.75)';
    x.fillText(text, cx, base + 3);
    x.fillStyle = INK;
    x.fillText(text, cx, base);
  }
  if (ruleY !== null) x.fillRect(cx - plate.rule.width / 2, ruleY + shift, plate.rule.width, RULE_HEIGHT);
  return canvas;
}
