"""Pack Princeton bitKlavier Grand PianoBar recordings for LaptopPiano Ultra."""

import argparse
import math
import struct
import wave
from pathlib import Path

import numpy as np

from build_salamander_sf2 import PAIR, brighten, trim, write_bank


RATE = 44100
BANK = b'LaptopPiano Steinway D v2\0'
LAYERS = {2: 24, 5: 48, **{layer: min(127, 8 * layer) for layer in range(7, 17)}}


def tables():
    return {
        b'ifil': PAIR.pack(2, 1), b'isng': b'EMU8000\0',
        b'phdr': struct.pack('<20sHHHIII', b'Steinway D', 0, 0, 0, 0, 0, 0)
                 + struct.pack('<20sHHHIII', b'EOP', 0, 0, 1, 0, 0, 0),
        b'pbag': PAIR.pack(0, 0) + PAIR.pack(1, 0),
        b'pmod': bytes(10), b'pgen': PAIR.pack(41, 0) + bytes(4),
        b'inst': struct.pack('<20sH20sH', b'PianoBar', 0, b'EOI', 0),
        b'imod': bytes(10), b'shdr': b'EOS'.ljust(46, b'\0'),
    }


def stereo_stats(stereo):
    left, right = stereo
    cross = np.mean(left * right, dtype=np.float64)
    power = np.mean(stereo**2, axis=1, dtype=np.float64)
    if power.min() <= 0:
        raise ValueError('Silent input channel')
    return cross / math.sqrt(power.prod()), 10 * np.log10(0.5 + cross / power.sum())


def build(source, output):
    channels = []
    before, after = [], []
    tails = []
    for pitch in range(21, 109, 3):
        note = ('C', 'D#', 'F#', 'A')[pitch % 12 // 3] + str(pitch // 12 - 1)
        keys = max(21, pitch-1) | (min(108, pitch+1) << 8)
        low = 1
        for layer in range(1, 17):
            stem = f'{note}v{layer}'
            with wave.open(str(source / (stem + '.wav'))) as stream:
                if stream.getparams()[:3] != (2, 2, RATE):
                    raise ValueError(f'Unexpected WAV format: {stem}')
                frames = min(stream.getnframes(), RATE * 10)
                stereo = np.frombuffer(stream.readframes(frames), '<i2').reshape(frames, 2).T.astype(np.float32)
            before.append(stereo_stats(stereo[:, :7*RATE]))
            if layer not in LAYERS:
                continue
            stereo = trim(stereo, pitch, RATE, [10, 7.2, 4.8, 2.5])
            if stereo_stats(stereo)[0] < -0.5:
                stereo[1] *= -1
            stereo = 0.9 * stereo + 0.1 * stereo[::-1]
            bright = brighten(stereo, RATE)
            if layer == min(LAYERS):
                end = stereo.shape[1] - min(stereo.shape[1] // 4, RATE * 3 // 2)
                tails.append([np.mean((signal[:, end-RATE//2:end] / 32768)**2, dtype=np.float64)
                              for signal in (stereo, bright)])
            stereo = bright
            after.append(stereo_stats(stereo))
            high = LAYERS[layer]
            attenuation = round(1000 * math.log10(high / 24))
            for side, samples in enumerate(stereo):
                name = (stem + ('_L', '_R')[side]).encode('ascii')
                header = (name, 0, 0, 0, 0, RATE, pitch, 0, 0, (4, 2)[side])
                zone = {43: keys, 44: low | (high << 8), 17: (65036, 500)[side],
                        38: (-900 if pitch < 90 else 1800) & 65535, 48: attenuation}
                channels.append((header, zone, samples))
            low = high + 1
    for label, stats in [('source', before), ('output', after)]:
        correlation, loss = np.array(stats).T
        print(f'{label} n={len(stats)}, correlation min/median {correlation.min():.3f}/{np.median(correlation):.3f}, '
              f'mono dB min/median {loss.min():.2f}/{np.median(loss):.2f}, below -6 dB: {(loss < -6).sum()}')
    dry, bright = 10 * np.log10(np.median(tails, axis=0))
    print(f'Softest layer median pre-fade 500 ms RMS, before/after EQ: {dry:.2f}/{bright:.2f} dBFS')
    gain = 32000 / float(max(np.abs(samples).max() for _, _, samples in channels))
    write_bank(output, tables(), channels, BANK, RATE, len(LAYERS), gain)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    build(args.source, args.output)
