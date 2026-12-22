import type { CardTier } from '../../../types/cards';

/** Prism show, seconds: gems light one by one, light washes over, burst, settled. */
export const IGNITE = 2.15;
export const IGNITE_STEP = 0.055;
export const WASH = 3.1;
export const BURST = 3.75;

const BUS_GAIN = 0.5;
const REVERB_S = 2.6;
const FADE_S = 0.3;
const PARTIALS: [number, number][] = [
  [1, 1],
  [2, 0.45],
  [3.01, 0.18],
  [5.4, 0.06],
];
const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

export interface UnlockSound {
  /** Stops the notes (the show was skipped). */
  hush: () => void;
  dispose: () => void;
}

const SILENT: UnlockSound = { hush: () => {}, dispose: () => {} };

/**
 * The show's chimes, made on the spot. `volume` is the app's master volume; at 0 nothing is even
 * created. `settled`: no show is played (reduced motion), so only its closing notes sound.
 */
export function playUnlockSound(tier: CardTier, volume: number, settled: boolean): UnlockSound {
  if (!(volume > 0) || typeof AudioContext === 'undefined') return SILENT;
  let ctx: AudioContext;
  try {
    ctx = new AudioContext();
  } catch {
    return SILENT;
  }
  const bus = ctx.createGain();
  bus.gain.value = BUS_GAIN * Math.min(1, volume);
  const room = ctx.createConvolver();
  const impulse = ctx.createBuffer(2, Math.round(ctx.sampleRate * REVERB_S), ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 3;
  }
  room.buffer = impulse;
  const wet = ctx.createGain();
  wet.gain.value = 0.35;
  const out = ctx.createGain();
  bus.connect(out);
  bus.connect(room).connect(wet).connect(out);
  out.connect(ctx.destination);

  let live: OscillatorNode[] = [];
  const tone = (freq: number, at: number, gain: number, len: number) => {
    for (const [mul, amp] of PARTIALS) {
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      const t = ctx.currentTime + at;
      osc.frequency.value = freq * mul;
      env.gain.setValueAtTime(0, t);
      env.gain.linearRampToValueAtTime(gain * amp, t + 0.008);
      env.gain.exponentialRampToValueAtTime(1e-4, t + len / Math.sqrt(mul));
      osc.connect(env).connect(bus);
      osc.start(t);
      osc.stop(t + len);
      live.push(osc);
    }
  };
  const thump = (at: number, gain: number) => {
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    const t = ctx.currentTime + at;
    osc.frequency.setValueAtTime(95, t);
    osc.frequency.exponentialRampToValueAtTime(42, t + 0.18);
    env.gain.setValueAtTime(gain, t);
    env.gain.exponentialRampToValueAtTime(1e-4, t + 0.5);
    osc.connect(env).connect(bus);
    osc.start(t);
    osc.stop(t + 0.5);
    live.push(osc);
  };

  if (tier === 'bronze') {
    tone(hz(79), 0.25, 0.12, 1.4);
    tone(hz(84), 0.4, 0.1, 1.6);
  } else if (tier === 'silver') {
    [79, 84, 88].forEach((m, i) => tone(hz(m), 0.25 + i * 0.11, 0.11, 1.8));
  } else if (tier === 'gold') {
    tone(hz(48), 0.1, 0.16, 2.5);
    [60, 64, 67, 72, 76].forEach((m, i) => tone(hz(m), 0.75 + i * 0.07, 0.12, 3));
    tone(hz(84), 1.75, 0.07, 2.5);
  } else {
    const burst = settled ? 0 : BURST;
    if (!settled) {
      thump(0.75, 0.7);
      thump(1.02, 0.45);
      thump(1.6, 0.8);
      thump(1.87, 0.5);
      const scale = [62, 66, 69, 74, 78, 81, 86, 90];
      for (let i = 0; i < 20; i++) {
        const note = scale[Math.min(7, Math.floor((i * 8) / 20))] + (i % 2 ? 7 : 0);
        tone(hz(note), IGNITE + i * IGNITE_STEP, 0.035 + i * 0.0018, 1.5);
      }
    }
    [38, 50, 57, 62, 66, 69, 74, 78].forEach((m, i) => tone(hz(m), burst + i * 0.018, 0.13, 5.5));
    [86, 90, 93].forEach((m, i) => tone(hz(m), burst + 0.5 + i * 0.16, 0.05, 3));
  }

  let closed = false;
  return {
    hush: () => {
      for (const osc of live) {
        try {
          osc.stop();
        } catch {
          // already ended
        }
      }
      live = [];
    },
    dispose: () => {
      if (closed) return;
      closed = true;
      const t = ctx.currentTime;
      out.gain.setValueAtTime(1, t);
      out.gain.linearRampToValueAtTime(0, t + FADE_S);
      window.setTimeout(() => void ctx.close().catch(() => {}), FADE_S * 1000 + 50);
    },
  };
}
