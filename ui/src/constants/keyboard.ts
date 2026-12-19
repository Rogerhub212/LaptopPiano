import type { LayoutMode } from '../types/music';

export type OctaveZone = 'low' | 'mid' | 'high';

export interface WhiteKeyDef {
  pitch: number;
  key: string;
  label: string;
  altKey?: string;
  altLabel?: string;
  deg: string;
  zone: OctaveZone;
}

export interface BlackKeyDef {
  pitch: number;
  whiteIndex: number;
  baseKey: string;
  altBaseKey: string | null;
  label: string;
  zone: OctaveZone;
}

export interface KeyPitchInfo {
  pitch: number;
  label: string;
  altLabel?: string;
  zone: OctaveZone;
  isBlack: boolean;
  lane: number;
  whiteIndex?: number;
}

export const PREROLL_SEC = 1.6;

export interface FlowKeyDef {
  lane: number;
  key: string;
  label: string;
  hand: 'left' | 'right';
}

export const FLOW_KEYS: FlowKeyDef[] = [
  { lane: 0, key: 'a', label: 'A', hand: 'left' },
  { lane: 1, key: 's', label: 'S', hand: 'left' },
  { lane: 2, key: 'd', label: 'D', hand: 'left' },
  { lane: 3, key: 'f', label: 'F', hand: 'left' },
  { lane: 4, key: 'j', label: 'J', hand: 'right' },
  { lane: 5, key: 'k', label: 'K', hand: 'right' },
  { lane: 6, key: 'l', label: 'L', hand: 'right' },
  { lane: 7, key: ';', label: ';', hand: 'right' },
];

export const KEY_TO_FLOW_LANE = new Map<string, number>(
  FLOW_KEYS.map((k) => [k.key, k.lane]),
);

const NOTE_LABELS = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
export function pitchToName(pitch: number): string {
  const oct = Math.floor(pitch / 12) - 1;
  return `${NOTE_LABELS[((pitch % 12) + 12) % 12]}${oct}`;
}

const MAJOR_INTERVALS = [0, 2, 4, 5, 7, 9, 11, 12];
const MINOR_INTERVALS = [0, 2, 3, 5, 7, 8, 10, 12];
/** Musical fallback pitch when freely tapping Flow keys between notes. */
export function flowFreePitch(lane: number, tonic = 0, isMinor = false): number {
  const scale = isMinor ? MINOR_INTERVALS : MAJOR_INTERVALS;
  const idx = Math.max(0, Math.min(7, lane));
  return 60 + (tonic % 12) + scale[idx];
}

export const WHITE_KEYS: WhiteKeyDef[] = [
  { pitch: 48, key: 'z', label: 'Z', deg: '1\u0323', zone: 'low' },
  { pitch: 50, key: 'x', label: 'X', deg: '2\u0323', zone: 'low' },
  { pitch: 52, key: 'c', label: 'C', deg: '3\u0323', zone: 'low' },
  { pitch: 53, key: 'v', label: 'V', deg: '4\u0323', zone: 'low' },
  { pitch: 55, key: 'b', label: 'B', deg: '5\u0323', zone: 'low' },
  { pitch: 57, key: 'n', label: 'N', deg: '6\u0323', zone: 'low' },
  { pitch: 59, key: 'm', label: 'M', deg: '7\u0323', zone: 'low' },

  { pitch: 60, key: 'a', label: 'A', deg: '1', zone: 'mid' },
  { pitch: 62, key: 's', label: 'S', deg: '2', zone: 'mid' },
  { pitch: 64, key: 'd', label: 'D', deg: '3', zone: 'mid' },
  { pitch: 65, key: 'f', label: 'F', deg: '4', zone: 'mid' },
  { pitch: 67, key: 'g', label: 'G', deg: '5', zone: 'mid' },
  { pitch: 69, key: 'h', label: 'H', deg: '6', zone: 'mid' },
  { pitch: 71, key: 'j', label: 'J', deg: '7', zone: 'mid' },

  { pitch: 72, key: 'q', altKey: 'k', altLabel: 'K', label: 'Q', deg: '1\u0307', zone: 'high' },
  { pitch: 74, key: 'w', altKey: 'l', altLabel: 'L', label: 'W', deg: '2\u0307', zone: 'high' },
  { pitch: 76, key: 'e', label: 'E', deg: '3\u0307', zone: 'high' },
  { pitch: 77, key: 'r', label: 'R', deg: '4\u0307', zone: 'high' },
  { pitch: 79, key: 't', label: 'T', deg: '5\u0307', zone: 'high' },
  { pitch: 81, key: 'y', label: 'Y', deg: '6\u0307', zone: 'high' },
  { pitch: 83, key: 'u', label: 'U', deg: '7\u0307', zone: 'high' },
];

const BLACK_OFFSETS = [0, 1, 3, 4, 5];
export const BLACK_KEYS: BlackKeyDef[] = [];

for (let oct = 0; oct < 3; oct++) {
  for (const d of BLACK_OFFSETS) {
    const wi = oct * 7 + d;
    const wk = WHITE_KEYS[wi];
    BLACK_KEYS.push({
      pitch: wk.pitch + 1,
      whiteIndex: wi,
      baseKey: wk.key,
      altBaseKey: wk.altKey ?? null,
      label: '\u21E7' + wk.label,
      zone: wk.zone,
    });
  }
}

export const ALL_KEYS_BY_PITCH = new Map<number, KeyPitchInfo>();
WHITE_KEYS.forEach((k, i) => {
  ALL_KEYS_BY_PITCH.set(k.pitch, {
    pitch: k.pitch,
    label: k.label,
    altLabel: k.altLabel,
    zone: k.zone,
    isBlack: false,
    lane: i,
  });
});
BLACK_KEYS.forEach((k) => {
  ALL_KEYS_BY_PITCH.set(k.pitch, {
    pitch: k.pitch,
    label: k.label,
    zone: k.zone,
    isBlack: true,
    lane: k.whiteIndex + 0.65,
    whiteIndex: k.whiteIndex,
  });
});

export const KEY_TO_WHITE = new Map<string, WhiteKeyDef>();
WHITE_KEYS.forEach((k) => {
  KEY_TO_WHITE.set(k.key, k);
  if (k.altKey) KEY_TO_WHITE.set(k.altKey, k);
});

export const KEY_TO_BLACK = new Map<string, BlackKeyDef>();
BLACK_KEYS.forEach((k) => {
  KEY_TO_BLACK.set(k.baseKey, k);
  if (k.altBaseKey) KEY_TO_BLACK.set(k.altBaseKey, k);
});

export function effectivePitch(pitch: number, layout: LayoutMode): number {
  if (layout === '36' || layout === 'flow' || layout === 'cluster') return pitch;
  const info = ALL_KEYS_BY_PITCH.get(pitch);
  if (info && info.isBlack) return pitch - 1;
  return pitch;
}

export interface DualKeyDisplay {
  primary: string;
  secondary: string | null;
  promotedErgo: boolean;
}

/**
 * Phrase-debounced ergonomic dual-key display for C5 (Q/K) and D5 (W/L).
 * Never hides the base key: always displays primary + secondary when ergoOverlap is enabled.
 * Debounce: once K/L is promoted in a middle-register bridge phrase, consecutive C5/D5 notes
 * within the same phrase stay promoted instead of flickering back to Q/W.
 */
export function smartDisplayKeys(
  pitch: number,
  prevPitch: number | null,
  prevPromotedErgo: boolean,
  samePhrase: boolean,
  ergoOverlap: boolean,
): DualKeyDisplay {
  const info = ALL_KEYS_BY_PITCH.get(pitch);
  if (!info) return { primary: '', secondary: null, promotedErgo: false };

  if (ergoOverlap && info.altLabel) {
    const bridgeFromMid = prevPitch !== null && prevPitch >= 65 && prevPitch <= 71;
    const stayPromoted = samePhrase && prevPromotedErgo && (prevPitch === 72 || prevPitch === 74);
    if (bridgeFromMid || stayPromoted) {
      return { primary: info.altLabel, secondary: info.label, promotedErgo: true };
    }
    return { primary: info.label, secondary: info.altLabel, promotedErgo: false };
  }

  return { primary: info.label, secondary: null, promotedErgo: false };
}

export function zoneColor(zone: OctaveZone): string {
  switch (zone) {
    case 'low':
      return '#6d9dc5';
    case 'mid':
      return '#d6a957';
    case 'high':
      return '#d28a7c';
  }
}

export interface ClusterKeyDef {
  pitch: number;
  /** Physical key (KeyboardEvent.code), so Shift, CapsLock and IMEs never change the note. */
  code: string;
  label: string;
  zone: OctaveZone;
  isBlack: boolean;
  /** Position on a real ANSI keyboard: row 0 is the number row, x is in key widths. */
  row: number;
  x: number;
}

/** Chord Cluster key table, the only copy: C C# D Eb E F F# G Ab A Bb B for each octave. */
const CLUSTER_TABLE: { zone: OctaveZone; basePitch: number; keys: string }[] = [
  { zone: 'low', basePitch: 48, keys: 'A Z Q X S W C D E F V R' },
  { zone: 'mid', basePitch: 60, keys: 'G B T N H Y M J U K , I' },
  { zone: 'high', basePitch: 72, keys: "L . O / ; P - ' [ ] = \\" },
];

/** Physical rows of an ANSI keyboard, from the key at x to the right. */
const KEYBOARD_ROWS = [
  { x: 11, keys: '- =' },
  { x: 1.5, keys: 'Q W E R T Y U I O P [ ] \\' },
  { x: 1.75, keys: "A S D F G H J K L ; '" },
  { x: 2.25, keys: 'Z X C V B N M , . /' },
];

const PUNCTUATION_CODES: Record<string, string> = {
  '-': 'Minus',
  '=': 'Equal',
  '[': 'BracketLeft',
  ']': 'BracketRight',
  '\\': 'Backslash',
  ';': 'Semicolon',
  "'": 'Quote',
  ',': 'Comma',
  '.': 'Period',
  '/': 'Slash',
};

const KEY_POSITIONS = new Map(
  KEYBOARD_ROWS.flatMap(({ x, keys }, row) =>
    keys.split(' ').map((label, i) => [label, { row, x: x + i }] as const),
  ),
);

export const CLUSTER_KEYS: ClusterKeyDef[] = CLUSTER_TABLE.flatMap(({ zone, basePitch, keys }) =>
  keys.split(' ').map((label, i) => {
    const position = KEY_POSITIONS.get(label);
    if (!position) throw new Error(`Chord Cluster key ${label} has no keyboard position`);
    return {
      pitch: basePitch + i,
      code: PUNCTUATION_CODES[label] ?? `Key${label}`,
      label,
      zone,
      isBlack: [1, 3, 6, 8, 10].includes(i),
      ...position,
    };
  }),
);

const CLUSTER_PITCH_BY_CODE = new Map(CLUSTER_KEYS.map((k) => [k.code, k.pitch]));
const CLUSTER_LABEL_BY_PITCH = new Map(CLUSTER_KEYS.map((k) => [k.pitch, k.label]));

/** Pitch of a physical key in Chord Cluster mode; null for unmapped keys and shortcuts. */
export function clusterPitchForKey(
  e: Pick<KeyboardEvent, 'code' | 'ctrlKey' | 'altKey' | 'metaKey'>,
): number | null {
  if (e.ctrlKey || e.altKey || e.metaKey) return null;
  return CLUSTER_PITCH_BY_CODE.get(e.code) ?? null;
}

/** The key to press for a pitch in the given layout, as shown on screen. */
export function keyLabelForPitch(pitch: number, layout: LayoutMode): string | undefined {
  return layout === 'cluster'
    ? CLUSTER_LABEL_BY_PITCH.get(pitch)
    : ALL_KEYS_BY_PITCH.get(pitch)?.label;
}

/** Mapping mode the backend understands; Chord Cluster only renames the keys of chromatic36. */
export function backendLayoutMode(layout: LayoutMode): 'flow8' | 'white21' | 'chromatic36' {
  if (layout === 'flow') return 'flow8';
  return layout === '21' ? 'white21' : 'chromatic36';
}
