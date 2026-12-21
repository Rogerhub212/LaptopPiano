/**
 * 随心弹 (Freestyle) drawer settings: defaults, load/save with clamping, and the touch-velocity
 * function. Pure apart from the storage argument (PLAN-next §8.1, task U1 item 5–6).
 */

export const FREESTYLE_SETTINGS_KEY = 'laptoppiano_freestyle_v1';

export type FreestyleLayout = '21' | '36';
export type TouchStyle = 'soft' | 'balanced' | 'bright' | 'breath';
export type PedalMode = 'hold' | 'toggle';
export type CountIn = 'off' | 'bar';

/** Left-hand GM voices: electric piano 4, strings 48, acoustic bass 32, organ 19. */
export const LEFT_PROGRAMS = [4, 48, 32, 19] as const;
export type LeftProgram = (typeof LEFT_PROGRAMS)[number];

export interface FreestyleSettings {
  layout: FreestyleLayout;
  /** Semitones, −12…+12. */
  transpose: number;
  metronome: boolean;
  /** 40…200. */
  bpm: number;
  /** Left hand gets its own voice below `splitPoint`. */
  split: boolean;
  leftProgram: LeftProgram;
  /** MIDI pitch; notes below it go to the left-hand voice. 36…84, default C4 = 60. */
  splitPoint: number;
  /** Octaves, −2…+2. */
  octave: number;
  touch: TouchStyle;
  pedalMode: PedalMode;
  countIn: CountIn;
}

export const DEFAULT_FREESTYLE_SETTINGS: Readonly<FreestyleSettings> = Object.freeze({
  layout: '36',
  transpose: 0,
  metronome: false,
  bpm: 90,
  split: false,
  leftProgram: 4,
  splitPoint: 60,
  octave: 0,
  touch: 'balanced',
  pedalMode: 'hold',
  countIn: 'off',
});

export const LIMITS = {
  transpose: [-12, 12],
  bpm: [40, 200],
  splitPoint: [36, 84],
  octave: [-2, 2],
} as const;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function clampInt(value: unknown, [lo, hi]: readonly [number, number], fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(lo, Math.min(hi, Math.round(value)));
}

function pick<T extends string | number>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback;
}

/** Any value → valid settings: unknown fields dropped, bad ones defaulted, numbers clamped. */
export function normalizeFreestyleSettings(raw: unknown): FreestyleSettings {
  const d = DEFAULT_FREESTYLE_SETTINGS;
  if (!isObject(raw)) return { ...d };
  return {
    layout: pick(raw.layout, ['21', '36'] as const, d.layout),
    transpose: clampInt(raw.transpose, LIMITS.transpose, d.transpose),
    metronome: typeof raw.metronome === 'boolean' ? raw.metronome : d.metronome,
    bpm: clampInt(raw.bpm, LIMITS.bpm, d.bpm),
    split: typeof raw.split === 'boolean' ? raw.split : d.split,
    leftProgram: pick(raw.leftProgram, LEFT_PROGRAMS, d.leftProgram),
    splitPoint: clampInt(raw.splitPoint, LIMITS.splitPoint, d.splitPoint),
    octave: clampInt(raw.octave, LIMITS.octave, d.octave),
    touch: pick(raw.touch, ['soft', 'balanced', 'bright', 'breath'] as const, d.touch),
    pedalMode: pick(raw.pedalMode, ['hold', 'toggle'] as const, d.pedalMode),
    countIn: pick(raw.countIn, ['off', 'bar'] as const, d.countIn),
  };
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

function defaultStorage(): StorageLike | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function loadFreestyleSettings(storage: StorageLike | null = defaultStorage()): FreestyleSettings {
  try {
    const raw = storage?.getItem(FREESTYLE_SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_FREESTYLE_SETTINGS };
    return normalizeFreestyleSettings(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_FREESTYLE_SETTINGS };
  }
}

export function saveFreestyleSettings(
  settings: FreestyleSettings,
  storage: StorageLike | null = defaultStorage(),
): void {
  try {
    storage?.setItem(FREESTYLE_SETTINGS_KEY, JSON.stringify(normalizeFreestyleSettings(settings)));
  } catch {
    // Storage full or blocked: the settings still apply for this session.
  }
}

/** Sounding pitch for a key pitch: transpose + octave shift, kept on the 88-key range. */
export function soundingPitch(keyPitch: number, settings: Pick<FreestyleSettings, 'transpose' | 'octave'>): number {
  return Math.max(21, Math.min(108, keyPitch + settings.transpose + settings.octave * 12));
}

export interface TouchContext {
  /** Keys held down including this one (≥ 1). */
  held: number;
  /** Sounding pitch of this press. */
  pitch: number;
  /** ms since the previous press; Infinity for the first one. */
  sinceLastMs: number;
  /** Random in [0, 1); pass a fixed value in tests. */
  rand: number;
}

export const TOUCH_BASE: Record<Exclude<TouchStyle, 'breath'>, number> = {
  soft: 68,
  balanced: 92,
  bright: 112,
};

export const BREATH_RANGE = [50, 118] as const;

/**
 * Velocity 1…127 for one key press. Fixed styles wobble ±4 around their base so repeated notes
 * do not sound machine-made. 'breath' starts at 104 and gets lighter with more keys held,
 * higher up the keyboard, and in fast runs; it stays inside 50…118.
 */
export function touchVelocity(style: TouchStyle, ctx: TouchContext): number {
  const wobble = Math.round((Math.min(0.999999, Math.max(0, ctx.rand)) * 2 - 1) * 4);
  if (style !== 'breath') return TOUCH_BASE[style] + wobble;
  const chord = Math.max(0, ctx.held - 1) * 7;
  const high = ctx.pitch > 72 ? Math.min(12, (ctx.pitch - 72) * 0.6) : 0;
  const fast = ctx.sinceLastMs < 120 ? 10 : ctx.sinceLastMs < 250 ? 5 : 0;
  const v = Math.round(104 - chord - high - fast + wobble / 2);
  return Math.max(BREATH_RANGE[0], Math.min(BREATH_RANGE[1], v));
}

/** Rename check shared by the inline editors: trimmed, 1–40 characters (code points). */
export function validateWorkTitle(title: string): { ok: true; title: string } | { ok: false } {
  const clean = title.trim();
  const len = [...clean].length;
  return len >= 1 && len <= 40 ? { ok: true, title: clean } : { ok: false };
}

/** `MM:SS` for the recording timer. */
export function formatTakeClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
