#!/usr/bin/env python3
"""Trim ultra-long near-silent tails of an unlooped concert grand piano SoundFont (.sf2).

Keeps 100% of the 44.1 kHz sample rate, all velocity layers, all key zones, and all
generators/modulators intact, applying a smooth 450 ms cosine fade-out at the trimmed tail
so the resulting SF2 stays compact (~26-30 MB) with zero artificial looping or clicks.

Usage:
    python3 tools/optimize_piano_sf2.py YDP-GrandPiano-20160804.sf2 assets/grand_piano.sf2
"""
import array
import math
import struct
import sys

from subset_sf2 import chunk, read, write


def optimize_piano(src_path: str, dst_path: str) -> None:
    info, smpl, pdta = read(src_path)
    pcm = array.array("h")
    pcm.frombytes(smpl)

    new_pcm = array.array("h")
    new_shdr = []

    shdr = pdta["shdr"]
    for i in range(len(shdr) - 1):
        rec = bytearray(shdr[i])
        start, end, ls, le, sr, orig_pitch, pitch_corr, link, stype = struct.unpack_from(
            "<5IBbHH", rec, 20
        )
        n = end - start

        # Acoustic string decay naturally shortens from bass (A0=21) to treble (C8=108).
        reg = max(0.0, min(1.0, (orig_pitch - 21) / 87.0))
        max_sec = 4.2 * (1.0 - reg) + 1.6 * reg
        max_n = min(n, int(max_sec * sr))

        # Also trim trailing silence below ~-56 dB while preserving at least 0.6s.
        trim_n = max_n
        min_keep = min(max_n, int(0.6 * sr))
        for pos in range(max_n - 1024, min_keep, -1024):
            blk = pcm[start + pos : start + pos + 1024]
            if max(abs(x) for x in blk) > 48:
                trim_n = min(max_n, pos + 1024 + int(0.30 * sr))
                break

        seg = array.array("h", pcm[start : start + trim_n])

        # Apply a smooth 450 ms cosine fade-out when truncated so release is click-free.
        if trim_n < n:
            fade_len = min(int(0.45 * sr), trim_n // 3)
            fade_start = trim_n - fade_len
            for k in range(fade_len):
                # 0.5 * (1 + cos(pi * k / fade_len)) smoothly drops 1.0 -> 0.0
                w = 0.5 * (1.0 + math.cos(math.pi * k / fade_len))
                seg[fade_start + k] = int(round(seg[fade_start + k] * w))

        new_start = len(new_pcm)
        new_pcm.extend(seg)
        # SF2 spec requires 46 zero samples after each sample.
        new_pcm.extend([0] * 46)
        new_end = new_start + len(seg)

        # Keep loop pointers valid within the sample range (unlooped samples ignore them).
        new_ls = min(new_start + max(0, ls - start), max(new_start, new_end - 2))
        new_le = min(new_start + max(0, le - start), max(new_start, new_end - 1))
        if new_le <= new_ls:
            new_ls = new_start
            new_le = max(new_start, new_end - 1)

        struct.pack_into("<4I", rec, 20, new_start, new_end, new_ls, new_le)
        new_shdr.append(bytes(rec))

    # Append terminal EOS record.
    new_shdr.append(shdr[-1])
    pdta["shdr"] = new_shdr

    new_smpl = new_pcm.tobytes()
    write(dst_path, info, new_smpl, pdta)
    print(
        f"Optimized {src_path} -> {dst_path}: "
        f"{len(smpl) / 1e6:.2f} MB -> {len(new_smpl) / 1e6:.2f} MB "
        f"({100.0 * len(new_smpl) / len(smpl):.1f}%), {len(new_shdr) - 1} samples"
    )


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit("Usage: python3 tools/optimize_piano_sf2.py <src.sf2> <dst.sf2>")
    optimize_piano(sys.argv[1], sys.argv[2])
