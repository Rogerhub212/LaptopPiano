#!/usr/bin/env python3
"""Cut a SoundFont (.sf2) down to a few presets, keeping only the samples they use.

    python3 tools/subset_sf2.py GeneralUser-GS.sf2 assets/piano.sf2 0:0

Each `bank:program` argument is one preset to keep. Used to ship just the grand piano
from GeneralUser GS instead of the whole 32 MB bank.
"""
import struct
import sys

REC = {"phdr": 38, "pbag": 4, "pmod": 10, "pgen": 4, "inst": 22,
       "ibag": 4, "imod": 10, "igen": 4, "shdr": 46}
GEN_INSTRUMENT = 41
GEN_SAMPLE_ID = 53


def chunks(data, start, end):
    pos = start
    while pos < end:
        cid = data[pos:pos + 4].decode("latin1")
        size = struct.unpack_from("<I", data, pos + 4)[0]
        yield cid, pos + 8, size
        pos += 8 + size + (size & 1)


def read(path):
    data = open(path, "rb").read()
    assert data[:4] == b"RIFF" and data[8:12] == b"sfbk", "not a SoundFont"
    lists = {}
    for cid, off, size in chunks(data, 12, len(data)):
        if cid == "LIST":
            lists[data[off:off + 4].decode()] = (off + 4, off + size)
    info = data[lists["INFO"][0] - 4 - 8: lists["INFO"][1]]
    sdta = dict((c, data[o:o + s]) for c, o, s in chunks(data, *lists["sdta"]))
    pdta = {}
    for c, o, s in chunks(data, *lists["pdta"]):
        n = REC[c]
        pdta[c] = [data[o + i:o + i + n] for i in range(0, s, n)]
    return info, sdta["smpl"], pdta


def u16(rec, off):
    return struct.unpack_from("<H", rec, off)[0]


def subset(pdta, smpl, keep):
    phdr, pbag, pmod, pgen = pdta["phdr"], pdta["pbag"], pdta["pmod"], pdta["pgen"]
    inst, ibag, imod, igen, shdr = pdta["inst"], pdta["ibag"], pdta["imod"], pdta["igen"], pdta["shdr"]

    out = {k: [] for k in REC}
    inst_map, sample_map = {}, {}
    new_smpl = bytearray()

    def add_sample(i):
        if i in sample_map:
            return sample_map[i]
        sample_map[i] = len(out["shdr"])
        rec = bytearray(shdr[i])
        start, end, ls, le = struct.unpack_from("<4I", rec, 20)
        new_start = len(new_smpl) // 2
        new_smpl.extend(smpl[start * 2:end * 2])
        new_smpl.extend(b"\0" * 92)  # 46 zero samples after each sample, as the spec asks
        d = new_start - start
        struct.pack_into("<4I", rec, 20, new_start, end + d, ls + d, le + d)
        out["shdr"].append(rec)
        link, typ = struct.unpack_from("<HH", rec, 42)
        if typ & 0x7 in (2, 4, 8) and link < len(shdr) - 1:
            new_link = add_sample(link)
            struct.pack_into("<H", out["shdr"][sample_map[i]], 42, new_link)
        return sample_map[i]

    def add_instrument(i):
        if i in inst_map:
            return inst_map[i]
        inst_map[i] = len(out["inst"])
        rec = bytearray(inst[i])
        struct.pack_into("<H", rec, 20, len(out["ibag"]))
        out["inst"].append(rec)
        for b in range(u16(inst[i], 20), u16(inst[i + 1], 20)):
            out["ibag"].append(struct.pack("<HH", len(out["igen"]), len(out["imod"])))
            for g in range(u16(ibag[b], 0), u16(ibag[b + 1], 0)):
                rec = bytearray(igen[g])
                if u16(rec, 0) == GEN_SAMPLE_ID:
                    struct.pack_into("<H", rec, 2, add_sample(u16(rec, 2)))
                out["igen"].append(rec)
            out["imod"].extend(imod[u16(ibag[b], 2):u16(ibag[b + 1], 2)])
        return inst_map[i]

    for p in range(len(phdr) - 1):
        program, bank = struct.unpack_from("<HH", phdr[p], 20)
        if (bank, program) not in keep:
            continue
        rec = bytearray(phdr[p])
        struct.pack_into("<H", rec, 24, len(out["pbag"]))
        out["phdr"].append(rec)
        for b in range(u16(phdr[p], 24), u16(phdr[p + 1], 24)):
            out["pbag"].append(struct.pack("<HH", len(out["pgen"]), len(out["pmod"])))
            for g in range(u16(pbag[b], 0), u16(pbag[b + 1], 0)):
                rec = bytearray(pgen[g])
                if u16(rec, 0) == GEN_INSTRUMENT:
                    struct.pack_into("<H", rec, 2, add_instrument(u16(rec, 2)))
                out["pgen"].append(rec)
            out["pmod"].extend(pmod[u16(pbag[b], 2):u16(pbag[b + 1], 2)])
    if not out["phdr"]:
        sys.exit("none of the requested presets exist")

    # Terminal records.
    out["phdr"].append(b"EOP".ljust(20, b"\0") + struct.pack("<HHHIII", 0, 0, len(out["pbag"]), 0, 0, 0))
    out["pbag"].append(struct.pack("<HH", len(out["pgen"]), len(out["pmod"])))
    out["pmod"].append(b"\0" * 10)
    out["pgen"].append(b"\0" * 4)
    out["inst"].append(b"EOI".ljust(20, b"\0") + struct.pack("<H", len(out["ibag"])))
    out["ibag"].append(struct.pack("<HH", len(out["igen"]), len(out["imod"])))
    out["imod"].append(b"\0" * 10)
    out["igen"].append(b"\0" * 4)
    out["shdr"].append(b"EOS".ljust(46, b"\0"))
    return out, bytes(new_smpl)


def chunk(cid, payload):
    pad = b"\0" if len(payload) & 1 else b""
    return cid.encode() + struct.pack("<I", len(payload)) + payload + pad


def write(path, info, smpl, pdta):
    sdta = chunk("LIST", b"sdta" + chunk("smpl", smpl))
    pd = b"pdta" + b"".join(chunk(k, b"".join(pdta[k])) for k in REC)
    body = b"sfbk" + info + sdta + chunk("LIST", pd)
    open(path, "wb").write(b"RIFF" + struct.pack("<I", len(body)) + body)


def main():
    src, dst, *presets = sys.argv[1:]
    keep = {tuple(int(x) for x in p.split(":")) for p in presets}
    info, smpl, pdta = read(src)
    out, new_smpl = subset(pdta, smpl, keep)
    write(dst, info, new_smpl, out)
    print(f"{len(out['phdr']) - 1} presets, {len(out['inst']) - 1} instruments, "
          f"{len(out['shdr']) - 1} samples, {len(new_smpl) / 1e6:.1f} MB of audio")


if __name__ == "__main__":
    main()
