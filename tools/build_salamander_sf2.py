"""Build the LaptopPiano C5 bank from FreePats Salamander V3+20200602."""

import argparse
import struct
from pathlib import Path

import numpy as np


RATE = 48000
HEADER = struct.Struct('<20sIIIIIBbHH')
PAIR = struct.Struct('<HH')
BANK = b'LaptopPiano C5 Bright v1\0\0'
LAYERS = (2, 6, *range(7, 17))


def read_bank(path):
    chunks = {}
    with path.open('rb') as stream:
        if stream.read(12) != struct.pack('<4sI4s', b'RIFF', path.stat().st_size - 8, b'sfbk'):
            raise ValueError('Expected RIFF SoundFont')
        while head := stream.read(8):
            name, size = struct.unpack('<4sI', head)
            if name == b'LIST':
                stream.read(4)
            elif name == b'smpl':
                samples = np.memmap(path, '<i2', 'r', stream.tell(), size // 2)
                stream.seek(size, 1)
            else:
                chunks[name] = stream.read(size)
    headers = list(HEADER.iter_unpack(chunks[b'shdr']))[:-1]
    offsets = [index for index, _ in PAIR.iter_unpack(chunks[b'ibag'])]
    generators = list(PAIR.iter_unpack(chunks[b'igen']))
    zones = [dict(generators[start:end]) for start, end in zip(offsets, offsets[1:])]
    return chunks, samples, headers, zones


def verify(samples, headers, zones, layers, sample_rate=RATE):
    if len(headers) != len(zones) or len(headers) != 60 * layers:
        raise ValueError('Unexpected sample count')
    coverage = np.zeros((128, 128), dtype=int)
    offset = 0
    for index, (header, zone) in enumerate(zip(headers, zones)):
        _, start, end, _, _, rate, pitch, tuning, link, side = header
        partner = headers[index ^ 1]
        if (link != index ^ 1 or side != (2 if index % 2 else 4) or rate != sample_rate
                or (pitch, tuning) != partner[6:8] or end - start != partner[2] - partner[1]
                or zone[53] != index or zone[17] != (500 if index % 2 else 65036)
                or any(zone.get(key) != zones[link].get(key) for key in (43, 44, 38, 48, 52))):
            raise ValueError(f'Invalid stereo pair at {index}')
        if start != offset or end <= start or samples[end:end+46].any():
            raise ValueError(f'Invalid sample or padding at {index}')
        offset = end + 46
        keys, velocity = zone[43], zone[44]
        coverage[keys & 255:(keys >> 8)+1, velocity & 255:(velocity >> 8)+1] += 1
    if offset != len(samples) or not np.all(coverage[21:109, 1:] == 2):
        raise ValueError('Incorrect padding length or key/velocity coverage')


def trim(stereo, pitch, rate, limits):
    limit = int(rate * np.interp(pitch, [21, 48, 78, 108], limits))
    block = rate // 10
    energy = np.mean(stereo[:, :stereo.shape[1]//block*block].reshape(2, -1, block)**2, axis=(0, 2))
    audible = np.flatnonzero(energy > energy.max() * 1e-6)
    length = min(stereo.shape[1], limit, (audible[-1] + 6) * block)
    stereo = stereo[:, :length]
    fade = min(length // 4, rate * 3 // 2)
    stereo[:, -fade:] *= np.cos(np.linspace(0, np.pi/2, fade))**2
    return stereo


def brighten(stereo, rate):
    length = stereo.shape[1]
    size = 1 << (length + 1023).bit_length()
    freq_sq = np.fft.rfftfreq(size, 1/rate)**2
    gain = 10 ** (0.4 * freq_sq / (freq_sq + 2200**2))
    return np.fft.irfft(np.fft.rfft(stereo, size) * gain)[:, :length].astype(np.float32)


def chunk(name, data):
    return struct.pack('<4sI', name, len(data)) + data


def build(source, output):
    if source.resolve() == output.resolve():
        raise ValueError('Output must differ from source')
    chunks, samples, headers, zones = read_bank(source)
    verify(samples, headers, zones, 16)
    channels = []
    for index in range(0, len(headers), 2):
        layer = index // 2 % 16 + 1
        if layer not in LAYERS:
            continue
        pair = headers[index:index+2]
        stereo = np.array([samples[row[1]:row[2]] for row in pair], dtype=np.float32)
        stereo = trim(stereo, pair[0][6], RATE, [9.6, 6.85, 4.7, 2.4])
        for side, wave in enumerate(brighten(stereo, RATE)):
            zone = zones[index + side]
            if layer == 2:
                zone[44] = 1 | (39 << 8)
            elif layer == 6:
                zone[44] = 40 | (50 << 8)
            channels.append((pair[side], zone, wave))
    gain = 32000 / float(max(np.abs(wave).max() for _, _, wave in channels))
    write_bank(output, chunks, channels, BANK, RATE, len(LAYERS), gain)


def write_bank(output, chunks, channels, bank, rate, layers, gain):
    bags, generators, records = bytearray(), bytearray(), bytearray()
    offset = 0
    for sample_id, (row, zone, wave) in enumerate(channels):
        zone[53] = sample_id
        bags.extend(PAIR.pack(len(generators)//4, 0))
        for item in zone.items():
            generators.extend(PAIR.pack(*item))
        end = offset + len(wave)
        records.extend(HEADER.pack(row[0], offset, end, offset+8, end-8, *row[5:8], sample_id ^ 1, row[9]))
        offset = end + 46

    chunks[b'inst'] = chunks[b'inst'][:-2] + struct.pack('<H', len(channels))
    chunks[b'ibag'] = bags + PAIR.pack(len(generators)//4, 0)
    chunks[b'igen'] = generators + bytes(4)
    chunks[b'shdr'] = records + chunks[b'shdr'][-HEADER.size:]
    chunks[b'INAM'] = bank
    info = chunk(b'LIST', b'INFO' + b''.join(chunk(key, chunks[key]) for key in (b'ifil', b'isng', b'INAM')))
    tables = b'phdr pbag pmod pgen inst ibag imod igen shdr'.split()
    pdta = chunk(b'LIST', b'pdta' + b''.join(chunk(key, chunks[key]) for key in tables))
    size = 12 + len(info) + 20 + offset*2 + len(pdta)
    bass = min(len(wave) for row, _, wave in channels if row[6] <= 42) / rate
    print(f'{size:,} bytes, global gain {gain:.8f}, bass min {bass:.2f}s')
    if size > 400_000_000:
        raise ValueError('Bank exceeds size budget')
    output.parent.mkdir(parents=True, exist_ok=True)
    with output.open('wb') as stream:
        stream.write(struct.pack('<4sI4s', b'RIFF', size-8, b'sfbk'))
        stream.write(info)
        stream.write(struct.pack('<4sI8sI', b'LIST', offset*2+12, b'sdtasmpl', offset*2))
        for _, _, wave in channels:
            stream.write(np.rint(wave * gain).astype('<i2').tobytes())
            stream.write(bytes(92))
        stream.write(pdta)
    verify(*read_bank(output)[1:], layers, rate)
    print('Stereo, velocity coverage and zero padding OK')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    build(args.source, args.output)
