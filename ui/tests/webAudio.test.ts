import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { WebPianoAudio } from '../src/api/webAudio.ts';

interface FakeParam {
  value: number;
  setValueCalls: number[];
  setValueAtTime(value: number, time: number): void;
  linearRampToValueAtTime(value: number, time: number): void;
  exponentialRampToValueAtTime(value: number, time: number): void;
  setTargetAtTime(value: number, startTime: number, timeConstant: number): void;
  cancelScheduledValues(time: number): void;
}

interface FakeOscillator {
  type: string;
  frequency: FakeParam;
  startedAt: number | null;
  stoppedAt: number | null;
  connect(): void;
  start(time: number): void;
  stop(time: number): void;
}

interface FakeGainNode {
  gain: FakeParam;
  cancelledAt: number[];
  connect(): void;
}

interface SpawnedVoice {
  oscs: FakeOscillator[];
  gain: FakeGainNode;
}

function createFakeParam(initial = 0): FakeParam {
  return {
    value: initial,
    setValueCalls: [],
    setValueAtTime(value: number) {
      this.value = value;
      this.setValueCalls.push(value);
    },
    linearRampToValueAtTime(value: number) {
      this.value = value;
    },
    exponentialRampToValueAtTime(value: number) {
      this.value = value;
    },
    setTargetAtTime(value: number) {
      this.value = value;
    },
    cancelScheduledValues() {},
  };
}

class FakeAudioContext {
  static latest: FakeAudioContext | null = null;

  state: 'running' | 'suspended' = 'running';
  sampleRate = 48000;
  currentTime = 1.0;
  destination = {};
  oscillators: FakeOscillator[] = [];
  gains: FakeGainNode[] = [];

  constructor() {
    FakeAudioContext.latest = this;
  }

  resume(): Promise<void> {
    this.state = 'running';
    return Promise.resolve();
  }

  createDynamicsCompressor() {
    return {
      threshold: { value: 0 },
      knee: { value: 0 },
      ratio: { value: 0 },
      connect() {},
    };
  }

  createGain(): FakeGainNode {
    const gainParam = createFakeParam(1);
    const cancelledAt: number[] = [];
    gainParam.cancelScheduledValues = (time: number) => {
      cancelledAt.push(time);
    };
    const node: FakeGainNode = {
      gain: gainParam,
      cancelledAt,
      connect() {},
    };
    this.gains.push(node);
    return node;
  }

  createBuffer(_channels: number, length: number, _sampleRate: number) {
    return {
      getChannelData: () => new Float32Array(length),
    };
  }

  createConvolver() {
    return {
      buffer: null as unknown,
      connect() {},
    };
  }

  createBiquadFilter() {
    return {
      type: 'lowpass',
      Q: { value: 0 },
      frequency: createFakeParam(1000),
      connect() {},
    };
  }

  createOscillator(): FakeOscillator {
    const osc: FakeOscillator = {
      type: 'sine',
      frequency: createFakeParam(440),
      startedAt: null,
      stoppedAt: null,
      connect() {},
      start(time: number) {
        this.startedAt = time;
      },
      stop(time: number) {
        this.stoppedAt = time;
      },
    };
    this.oscillators.push(osc);
    return osc;
  }

  createStereoPanner() {
    return {
      pan: { value: 0 },
      connect() {},
    };
  }
}

function captureVoice(audio: WebPianoAudio, pitch: number, velocity: number, isAccomp: boolean): SpawnedVoice {
  const ctxBefore = FakeAudioContext.latest;
  const oscStart = ctxBefore ? ctxBefore.oscillators.length : 0;
  const gainStart = ctxBefore ? ctxBefore.gains.length : 0;
  audio.noteOn(pitch, velocity, isAccomp);
  const ctx = FakeAudioContext.latest;
  assert.ok(ctx, 'expected AudioContext to be created');
  const oscs = ctx.oscillators.slice(oscStart);
  // First gain node created per noteOn is voiceGain; subsequent gains are osc1/2/3 sub-gains
  // (on very first noteOn, master and wetGain are created before noteOn allocates voiceGain).
  const createdGains = ctx.gains.slice(gainStart);
  const voiceGain = ctxBefore ? createdGains[0] : createdGains[2];
  assert.equal(oscs.length, 3, 'expected 3 oscillators per piano voice');
  assert.ok(voiceGain, 'expected voice gain node');
  return { oscs, gain: voiceGain };
}

function isVoiceReleased(voice: SpawnedVoice): boolean {
  return voice.oscs.every((osc) => osc.stoppedAt !== null) && voice.gain.cancelledAt.length > 0;
}

function isVoiceSounding(voice: SpawnedVoice): boolean {
  return voice.oscs.every((osc) => osc.stoppedAt === null) && voice.gain.cancelledAt.length === 0;
}

const C4 = 60;
const E4 = 64;

describe('WebPianoAudio voice group isolation', () => {
  const originalWindow = (globalThis as { window?: unknown }).window;
  let audio: WebPianoAudio;

  beforeEach(() => {
    FakeAudioContext.latest = null;
    (globalThis as { window?: unknown }).window = { AudioContext: FakeAudioContext };
    audio = new WebPianoAudio();
  });

  afterEach(() => {
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  });

  it('keeps melody sounding when accomp releases same pitch first (pedal up)', () => {
    const melody = captureVoice(audio, C4, 0.85, false);
    const accomp = captureVoice(audio, C4, 0.7, true);

    audio.noteOff(C4, true);

    assert.equal(isVoiceReleased(accomp), true);
    assert.equal(isVoiceSounding(melody), true);
    assert.equal(audio.hasActiveVoice(C4, true), false);
    assert.equal(audio.hasActiveVoice(C4, false), true);
    assert.equal(audio.hasActiveVoice(C4), true);

    audio.noteOff(C4, false);

    assert.equal(isVoiceReleased(melody), true);
    assert.equal(audio.hasActiveVoice(C4, false), false);
    assert.equal(audio.hasActiveVoice(C4), false);
  });

  it('keeps accomp sounding when melody releases same pitch first (pedal up)', () => {
    const melody = captureVoice(audio, C4, 0.85, false);
    const accomp = captureVoice(audio, C4, 0.7, true);

    audio.noteOff(C4, false);

    assert.equal(isVoiceReleased(melody), true);
    assert.equal(isVoiceSounding(accomp), true);
    assert.equal(audio.hasActiveVoice(C4, false), false);
    assert.equal(audio.hasActiveVoice(C4, true), true);
    assert.equal(audio.hasActiveVoice(C4), true);

    audio.noteOff(C4, true);

    assert.equal(isVoiceReleased(accomp), true);
    assert.equal(audio.hasActiveVoice(C4, true), false);
    assert.equal(audio.hasActiveVoice(C4), false);
  });

  it('keeps melody sounding when accomp releases same pitch first (pedal down)', () => {
    audio.setPedal(true);
    const melody = captureVoice(audio, C4, 0.85, false);
    const accomp = captureVoice(audio, C4, 0.7, true);

    audio.noteOff(C4, true);

    assert.equal(isVoiceReleased(accomp), true);
    assert.equal(isVoiceSounding(melody), true);
    assert.equal(audio.hasActiveVoice(C4, true), false);
    assert.equal(audio.hasActiveVoice(C4, false), true);

    // Lifting pedal must NOT cut still-held melody C4
    audio.setPedal(false);

    assert.equal(isVoiceSounding(melody), true);
    assert.equal(audio.hasActiveVoice(C4, false), true);

    audio.noteOff(C4, false);

    assert.equal(isVoiceReleased(melody), true);
    assert.equal(audio.hasActiveVoice(C4), false);
  });

  it('sustains melody and keeps still-held accomp sounding when pedal lifts (melody releases first)', () => {
    audio.setPedal(true);
    const melody = captureVoice(audio, C4, 0.85, false);
    const accomp = captureVoice(audio, C4, 0.7, true);

    audio.noteOff(C4, false);

    assert.equal(isVoiceSounding(melody), true, 'melody should remain sustained while pedal is down');
    assert.equal(isVoiceSounding(accomp), true);

    audio.setPedal(false);

    assert.equal(isVoiceReleased(melody), true, 'sustained melody should release on pedal up');
    assert.equal(isVoiceSounding(accomp), true, 'still-held accomp must NOT be cut on pedal up');
    assert.equal(audio.hasActiveVoice(C4, false), false);
    assert.equal(audio.hasActiveVoice(C4, true), true);

    audio.noteOff(C4, true);

    assert.equal(isVoiceReleased(accomp), true);
    assert.equal(audio.hasActiveVoice(C4), false);
  });

  it('keeps sustained melody alive when accomp releases C4 while pedal is down', () => {
    audio.setPedal(true);
    const melody = captureVoice(audio, C4, 0.85, false);
    const accomp = captureVoice(audio, C4, 0.7, true);

    audio.noteOff(C4, false);
    audio.noteOff(C4, true);

    assert.equal(isVoiceReleased(accomp), true);
    assert.equal(isVoiceSounding(melody), true);
    assert.equal(audio.hasActiveVoice(C4, true), false);
    assert.equal(audio.hasActiveVoice(C4, false), true);

    audio.setPedal(false);

    assert.equal(isVoiceReleased(melody), true);
    assert.equal(audio.hasActiveVoice(C4), false);
  });

  it('enforces retrigger limit independently per voice group', () => {
    const melody = captureVoice(audio, C4, 0.85, false);
    const accomp1 = captureVoice(audio, C4, 0.7, true);
    const accomp2 = captureVoice(audio, C4, 0.7, true);
    const accomp3 = captureVoice(audio, C4, 0.7, true);

    assert.equal(isVoiceReleased(accomp1), true, 'oldest accomp voice should be culled at limit 2');
    assert.equal(isVoiceSounding(accomp2), true);
    assert.equal(isVoiceSounding(accomp3), true);
    assert.equal(isVoiceSounding(melody), true, 'melody voice must not be culled by accomp retriggers');

    const melody2 = captureVoice(audio, C4, 0.85, false);
    const melody3 = captureVoice(audio, C4, 0.85, false);

    assert.equal(isVoiceReleased(melody), true, 'oldest melody voice should be culled at limit 2');
    assert.equal(isVoiceSounding(melody2), true);
    assert.equal(isVoiceSounding(melody3), true);
    assert.equal(isVoiceSounding(accomp2), true);
    assert.equal(isVoiceSounding(accomp3), true);

    audio.allNotesOff();

    assert.equal(isVoiceReleased(melody2), true);
    assert.equal(isVoiceReleased(melody3), true);
    assert.equal(isVoiceReleased(accomp2), true);
    assert.equal(isVoiceReleased(accomp3), true);
    assert.equal(audio.hasActiveVoice(C4), false);
  });

  it('clears all voice groups and resets pedal state on allNotesOff', () => {
    audio.setPedal(true);
    const melodyC4 = captureVoice(audio, C4, 0.85, false);
    const accompC4 = captureVoice(audio, C4, 0.7, true);
    const melodyE4 = captureVoice(audio, E4, 0.8, false);

    audio.noteOff(E4, false); // sustained under pedal
    assert.equal(isVoiceSounding(melodyE4), true);

    audio.allNotesOff();

    assert.equal(isVoiceReleased(melodyC4), true);
    assert.equal(isVoiceReleased(accompC4), true);
    assert.equal(isVoiceReleased(melodyE4), true);
    assert.equal(audio.hasActiveVoice(C4, false), false);
    assert.equal(audio.hasActiveVoice(C4, true), false);
    assert.equal(audio.hasActiveVoice(E4), false);

    // Pedal must be reset to false: a new noteOff releases immediately.
    const afterAllOff = captureVoice(audio, C4, 0.85, false);
    audio.noteOff(C4, false);
    assert.equal(isVoiceReleased(afterAllOff), true);
    assert.equal(audio.hasActiveVoice(C4), false);

    // Re-engaging pedal must work normally (proves internal state is false, not stuck true).
    audio.setPedal(true);
    const reSustained = captureVoice(audio, C4, 0.85, false);
    audio.noteOff(C4, false);
    assert.equal(isVoiceSounding(reSustained), true);
    audio.setPedal(false);
    assert.equal(isVoiceReleased(reSustained), true);
  });

  it('plays distinct strong, medium, and weak metronome accents with boolean compatibility', () => {
    const captureClick = (accent: boolean | 'strong' | 'medium' | 'weak') => {
      const ctxBefore = FakeAudioContext.latest;
      const oscStart = ctxBefore ? ctxBefore.oscillators.length : 0;
      const gainStart = ctxBefore ? ctxBefore.gains.length : 0;
      audio.playMetronome(accent);
      const ctx = FakeAudioContext.latest;
      assert.ok(ctx);
      const osc = ctx.oscillators[oscStart];
      const gain = ctxBefore ? ctx.gains[gainStart] : ctx.gains[gainStart + 2];
      assert.ok(osc && gain);
      return {
        freq: osc.frequency.setValueCalls[0],
        gain: gain.gain.setValueCalls[0],
      };
    };

    const strong = captureClick('strong');
    const medium = captureClick('medium');
    const weak = captureClick('weak');
    const legacyTrue = captureClick(true);
    const legacyFalse = captureClick(false);

    assert.ok(strong.freq > medium.freq && medium.freq > weak.freq);
    assert.ok(strong.gain > medium.gain && medium.gain > weak.gain);
    assert.deepEqual(legacyTrue, strong);
    assert.deepEqual(legacyFalse, weak);
  });
});
