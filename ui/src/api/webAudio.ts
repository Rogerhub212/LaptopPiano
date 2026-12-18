import type { AudioSettings, BeatAccent } from '../types/music';
import audio from '../constants/audio.json' with { type: 'json' };

type VoiceGroupKey = 'melody' | 'accomp';

interface ActiveVoice {
  oscs: OscillatorNode[];
  gain: GainNode;
  released: boolean;
}

interface VoiceGroup {
  activeVoices: Map<number, ActiveVoice[]>;
  heldKeys: Set<number>;
}

const MAX_RETRIGGER_VOICES = 2;

/**
 * Warm studio concert piano Web Audio fallback for plain browser preview
 * when running outside Tauri (`pnpm dev` in a standard browser).
 */
export class WebPianoAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private reverb: ConvolverNode | null = null;
  private wetGain: GainNode | null = null;
  private voiceGroups: Record<VoiceGroupKey, VoiceGroup> = {
    melody: { activeVoices: new Map(), heldKeys: new Set() },
    accomp: { activeVoices: new Map(), heldKeys: new Set() },
  };
  private pedalDown = false;

  private getVoiceGroup(isAccomp: boolean): VoiceGroup {
    return isAccomp ? this.voiceGroups.accomp : this.voiceGroups.melody;
  }

  private settings: AudioSettings = {
    ...audio.levels,
    accomp_mode: 'band',
  };

  private ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }
    const AC =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.ctx = new AC();

    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -15;
    comp.knee.value = 20;
    comp.ratio.value = 3.5;
    comp.connect(this.ctx.destination);

    this.master = this.ctx.createGain();
    this.master.gain.value = this.settings.master_volume * 0.92;
    this.master.connect(comp);

    const rate = this.ctx.sampleRate;
    const len = Math.floor(rate * 2.5);
    const impulse = this.ctx.createBuffer(2, len, rate);
    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        const env = Math.pow(1 - i / len, 2.8);
        data[i] = (Math.random() * 2 - 1) * env * 0.4;
      }
    }

    this.reverb = this.ctx.createConvolver();
    this.reverb.buffer = impulse;
    this.wetGain = this.ctx.createGain();
    this.wetGain.gain.value = this.settings.reverb;
    this.reverb.connect(this.wetGain);
    this.wetGain.connect(comp);
  }

  updateSettings(next: AudioSettings) {
    this.settings = { ...next };
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.settings.master_volume * 0.92, this.ctx.currentTime, 0.02);
    }
    if (this.wetGain && this.ctx) {
      this.wetGain.gain.setTargetAtTime(this.settings.reverb, this.ctx.currentTime, 0.03);
    }
  }

  noteOn(pitch: number, velocity = 0.85, isAccomp = false) {
    this.ensure();
    if (!this.ctx || !this.master || !this.reverb) return;

    const now = this.ctx.currentTime;
    const freq = 440 * Math.pow(2, (pitch - 69) / 12);
    const accompScale = isAccomp ? Math.max(0.05, this.settings.accomp_volume) : 1.0;
    const vel = Math.max(
      0.1,
      Math.min(1.0, velocity * (0.93 + Math.random() * 0.14) * accompScale),
    );
    // Register factor: 0.0 at low bass (A0), 1.0 at high treble (C8)
    const reg = Math.max(0, Math.min(1, (pitch - 21) / 87));

    const voiceGain = this.ctx.createGain();
    voiceGain.gain.setValueAtTime(0.0001, now);
    voiceGain.gain.linearRampToValueAtTime(vel * 0.32, now + 0.005);
    const ringTime = Math.max(1.1, Math.min(6.5, 4.2 * Math.pow(261.6 / freq, 0.55)));
    voiceGain.gain.exponentialRampToValueAtTime(vel * 0.025, now + ringTime);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 0.7;
    const openFreq = Math.min(10000, freq * (4.2 + vel * (6.5 - reg * 2.5)));
    filter.frequency.setValueAtTime(openFreq, now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(320, freq * (1.6 + reg * 0.8)), now + 0.55);

    const osc1 = this.ctx.createOscillator();
    osc1.type = reg < 0.45 ? 'sawtooth' : 'triangle';
    osc1.frequency.setValueAtTime(freq, now);
    const g1 = this.ctx.createGain();
    g1.gain.value = reg < 0.45 ? 0.55 : 0.78;

    // Slight unison detune for authentic triple-strung piano chorus shimmer
    const osc2 = this.ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(freq * 1.0008, now);
    const g2 = this.ctx.createGain();
    g2.gain.value = 0.34;

    const osc3 = this.ctx.createOscillator();
    osc3.type = 'sine';
    osc3.frequency.setValueAtTime(freq * 2.0012, now);
    const g3 = this.ctx.createGain();
    g3.gain.value = 0.28 * (1.0 - reg * 0.35);

    osc1.connect(g1);
    g1.connect(filter);
    osc2.connect(g2);
    g2.connect(filter);
    osc3.connect(g3);
    g3.connect(filter);

    // Subtle stereo placement: bass left, treble right
    const panner = this.ctx.createStereoPanner();
    panner.pan.value = (reg - 0.5) * 0.55;

    filter.connect(voiceGain);
    voiceGain.connect(panner);
    panner.connect(this.master);
    panner.connect(this.reverb);

    osc1.start(now);
    osc2.start(now);
    osc3.start(now);

    const voice: ActiveVoice = { oscs: [osc1, osc2, osc3], gain: voiceGain, released: false };
    const group = this.getVoiceGroup(isAccomp);
    const list = group.activeVoices.get(pitch) ?? [];
    while (list.length >= MAX_RETRIGGER_VOICES) {
      const old = list.shift();
      if (old) this.releaseVoice(old, 0.09);
    }
    list.push(voice);
    group.activeVoices.set(pitch, list);
    group.heldKeys.add(pitch);
  }

  noteOff(pitch: number, isAccomp = false) {
    const group = this.getVoiceGroup(isAccomp);
    group.heldKeys.delete(pitch);
    if (this.pedalDown && !isAccomp) return;
    const list = group.activeVoices.get(pitch);
    if (!list) return;
    const tailSec = Math.max(0.15, this.settings.natural_tail_ms / 1000);
    const tail = isAccomp ? Math.max(0.45, tailSec) : tailSec;
    while (list.length > 0) {
      const v = list.shift();
      if (v) this.releaseVoice(v, tail);
    }
    group.activeVoices.delete(pitch);
  }

  allNotesOff() {
    this.pedalDown = false;
    for (const group of Object.values(this.voiceGroups)) {
      group.heldKeys.clear();
      for (const list of group.activeVoices.values()) {
        while (list.length > 0) {
          const v = list.shift();
          if (v) this.releaseVoice(v, 0.12);
        }
      }
      group.activeVoices.clear();
    }
  }

  setPedal(down: boolean) {
    if (this.pedalDown === down) return;
    this.pedalDown = down;
    if (!down) {
      const tailSec = Math.min(0.4, Math.max(0.15, this.settings.natural_tail_ms / 1000));
      for (const group of Object.values(this.voiceGroups)) {
        for (const [pitch, list] of group.activeVoices.entries()) {
          if (!group.heldKeys.has(pitch)) {
            while (list.length > 0) {
              const v = list.shift();
              if (v) this.releaseVoice(v, tailSec);
            }
            group.activeVoices.delete(pitch);
          }
        }
      }
    }
  }

  hasActiveVoice(pitch: number, isAccomp?: boolean): boolean {
    if (isAccomp === undefined) {
      return (
        (this.voiceGroups.melody.activeVoices.get(pitch)?.length ?? 0) > 0 ||
        (this.voiceGroups.accomp.activeVoices.get(pitch)?.length ?? 0) > 0
      );
    }
    return (this.getVoiceGroup(isAccomp).activeVoices.get(pitch)?.length ?? 0) > 0;
  }

  playMetronome(accent: boolean | BeatAccent) {
    this.ensure();
    if (!this.ctx || !this.master) return;
    const level: BeatAccent =
      typeof accent === 'boolean' ? (accent ? 'strong' : 'weak') : accent;
    const profile =
      level === 'strong'
        ? { freq: 1180, gain: 0.11 }
        : level === 'medium'
          ? { freq: 990, gain: 0.085 }
          : { freq: 820, gain: 0.06 };
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(profile.freq, now);
    g.gain.setValueAtTime(profile.gain, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.04);
    osc.connect(g);
    g.connect(this.master);
    osc.start(now);
    osc.stop(now + 0.045);
  }

  private releaseVoice(voice: ActiveVoice, releaseSec: number) {
    if (!this.ctx || voice.released) return;
    voice.released = true;
    const now = this.ctx.currentTime;
    try {
      voice.gain.gain.cancelScheduledValues(now);
      voice.gain.gain.setValueAtTime(Math.max(0.0001, voice.gain.gain.value), now);
      voice.gain.gain.exponentialRampToValueAtTime(0.0001, now + releaseSec);
      voice.oscs.forEach((o) => o.stop(now + releaseSec + 0.03));
    } catch {
      // Ignore already-stopped oscillators
    }
  }
}
