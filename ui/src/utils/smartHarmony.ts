import type { HarmonyMode } from '../types/music';

export const HARMONY_VOICE_1_DELAY_MS = 14;
export const HARMONY_VOICE_2_DELAY_MS = 26;

export interface SmartHarmonySchedulerDeps<TTimer = number> {
  setTimeout: (callback: () => void, delayMs: number) => TTimer;
  clearTimeout: (timer: TTimer) => void;
  noteOn: (pitch: number, velocity: number) => void;
  noteOff: (pitch: number) => void;
}

export interface SmartHarmonyPressOptions {
  soundPitch: number;
  velocity: number;
  harmonyMode: HarmonyMode;
  harmonyPitches?: readonly number[];
  group?: string;
}

export interface SmartHarmonyPressHandle {
  readonly id: number;
  readonly key: string;
  release: () => boolean;
}

interface PressInstance<TTimer> {
  readonly id: number;
  readonly key: string;
  readonly group: string;
  active: boolean;
  readonly pendingTimers: Set<TTimer>;
  readonly startedPitches: number[];
}

/** Canonical press key for normal 21/36-key piano pitches. */
export function normalPressKey(pitch: number): string {
  return `pitch:${pitch}`;
}

/** Canonical press key for 8-key Flow mode lanes. */
export function flowPressKey(lane: number): string {
  return `flow:${lane}`;
}

function normalizeVelocity(velocity: number): number {
  return velocity <= 1.0
    ? Math.round(velocity * 127)
    : Math.min(127, Math.max(20, Math.round(velocity)));
}

/**
 * Manages per-key Smart Harmony playback lifecycles so delayed harmony voices
 * never fire after release, re-press, or blur/all-off cleanup, and `noteOff` is
 * emitted strictly for pitches whose `noteOn` has already occurred.
 */
export class SmartHarmonyController<TTimer = number> {
  private readonly deps: SmartHarmonySchedulerDeps<TTimer>;
  private readonly activePresses = new Map<string, PressInstance<TTimer>>();
  private readonly activeTokens = new Map<string, number>();
  // Both backends release all melody voices of a pitch on a single NoteOff.
  private readonly pitchOwners = new Map<number, number>();
  private nextPressId = 0;

  constructor(deps: SmartHarmonySchedulerDeps<TTimer>) {
    this.deps = deps;
  }

  /** Start a press for `key`, cancelling/releasing any prior active press on the same key. */
  press(key: string, options: SmartHarmonyPressOptions): SmartHarmonyPressHandle {
    const existing = this.activePresses.get(key);
    if (existing) {
      this.releaseInstance(existing);
    }

    const instance: PressInstance<TTimer> = {
      id: ++this.nextPressId,
      key,
      group: options.group ?? 'user',
      active: true,
      pendingTimers: new Set<TTimer>(),
      startedPitches: [],
    };
    this.activePresses.set(key, instance);
    this.activeTokens.set(key, instance.id);

    const baseVel = normalizeVelocity(options.velocity);
    this.emitNoteOn(instance, options.soundPitch, baseVel);

    if (
      this.isInstanceActive(instance) &&
      options.harmonyMode !== 'off' &&
      options.harmonyPitches &&
      options.harmonyPitches.length > 0
    ) {
      const h1 = options.harmonyPitches[0];
      if (h1 && h1 !== options.soundPitch) {
        const v1 = Math.max(
          22,
          Math.round(baseVel * (options.harmonyMode === 'rich' ? 0.38 : 0.44)),
        );
        this.scheduleHarmonyVoice(instance, h1, v1, HARMONY_VOICE_1_DELAY_MS);
      }

      if (options.harmonyMode === 'rich' && options.harmonyPitches.length > 1) {
        const h2 = options.harmonyPitches[1];
        if (h2 && h2 !== options.soundPitch && h2 !== h1) {
          const v2 = Math.max(24, Math.round(baseVel * 0.45));
          this.scheduleHarmonyVoice(instance, h2, v2, HARMONY_VOICE_2_DELAY_MS);
        }
      }
    }

    return {
      id: instance.id,
      key,
      release: () => this.releaseInstanceById(key, instance.id),
    };
  }

  /** Release the active press for `key`, cancelling pending timers and stopping started notes. */
  release(key: string): boolean {
    const instance = this.activePresses.get(key);
    if (!instance) return false;
    this.releaseInstance(instance);
    return true;
  }

  /** Release all active presses (optionally restricted to a specific group such as `'user'`). */
  releaseAll(group?: string): number {
    let releasedCount = 0;
    for (const instance of [...this.activePresses.values()]) {
      if (group === undefined || instance.group === group) {
        this.releaseInstance(instance);
        releasedCount += 1;
      }
    }
    return releasedCount;
  }

  hasActivePress(key: string): boolean {
    return this.activePresses.has(key);
  }

  getActivePressCount(): number {
    return this.activePresses.size;
  }

  getPendingTimerCount(): number {
    let total = 0;
    for (const instance of this.activePresses.values()) {
      total += instance.pendingTimers.size;
    }
    return total;
  }

  private isInstanceActive(instance: PressInstance<TTimer>): boolean {
    return (
      instance.active &&
      this.activePresses.get(instance.key) === instance &&
      this.activeTokens.get(instance.key) === instance.id
    );
  }

  private emitNoteOn(instance: PressInstance<TTimer>, pitch: number, velocity: number): void {
    instance.startedPitches.push(pitch);
    this.pitchOwners.set(pitch, (this.pitchOwners.get(pitch) ?? 0) + 1);
    this.deps.noteOn(pitch, velocity);
  }

  private scheduleHarmonyVoice(
    instance: PressInstance<TTimer>,
    pitch: number,
    velocity: number,
    delayMs: number,
  ): void {
    let settled = false;
    let timerHandle: TTimer | undefined;

    const onTimer = () => {
      settled = true;
      if (timerHandle !== undefined) {
        instance.pendingTimers.delete(timerHandle);
      }
      if (!this.isInstanceActive(instance)) {
        return;
      }
      this.emitNoteOn(instance, pitch, velocity);
    };

    timerHandle = this.deps.setTimeout(onTimer, delayMs);
    if (!settled && this.isInstanceActive(instance)) {
      instance.pendingTimers.add(timerHandle);
    }
  }

  private releaseInstanceById(key: string, pressId: number): boolean {
    const instance = this.activePresses.get(key);
    if (!instance || instance.id !== pressId) return false;
    this.releaseInstance(instance);
    return true;
  }

  private releaseInstance(instance: PressInstance<TTimer>): void {
    if (!instance.active) return;
    instance.active = false;

    if (this.activePresses.get(instance.key) === instance) {
      this.activePresses.delete(instance.key);
    }
    if (this.activeTokens.get(instance.key) === instance.id) {
      this.activeTokens.delete(instance.key);
    }

    for (const timer of instance.pendingTimers) {
      this.deps.clearTimeout(timer);
    }
    instance.pendingTimers.clear();

    const started = instance.startedPitches.splice(0, instance.startedPitches.length);
    for (const pitch of started) {
      const owners = this.pitchOwners.get(pitch) ?? 0;
      if (owners > 1) {
        this.pitchOwners.set(pitch, owners - 1);
      } else {
        this.pitchOwners.delete(pitch);
        this.deps.noteOff(pitch);
      }
    }
  }
}
