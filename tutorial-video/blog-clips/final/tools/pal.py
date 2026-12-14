"""Add fixed colours to an ffmpeg palettegen palette (a 16x16 RGBA PNG), so small accents survive a small palette.

Usage: python3 pal.py IN.png OUT.png RRGGBB [RRGGBB ...]
       python3 pal.py IN.png            (print the palette)
The fixed colours replace palette slots that are unused (exact repeats of an earlier slot), or failing
that the slots closest to another colour already in the palette. The transparent slot is kept.
"""
import struct
import sys
import zlib


def read_png(path):
    data = open(path, "rb").read()
    assert data[:8] == b"\x89PNG\r\n\x1a\n"
    pos, idat, w = 8, b"", 0
    while pos < len(data):
        n, kind = struct.unpack(">I4s", data[pos:pos + 8])
        body = data[pos + 8:pos + 8 + n]
        if kind == b"IHDR":
            w, h, depth, ctype = struct.unpack(">IIBB", body[:10])
            assert depth == 8 and ctype in (2, 6), (depth, ctype)
            bpp = 4 if ctype == 6 else 3
        elif kind == b"IDAT":
            idat += body
        pos += 12 + n
    raw, stride, rows, prev = zlib.decompress(idat), w * bpp, [], bytearray(w * bpp)
    for y in range(h):
        f, line = raw[y * (stride + 1)], bytearray(raw[y * (stride + 1) + 1:(y + 1) * (stride + 1)])
        for i in range(stride):
            a = line[i - bpp] if i >= bpp else 0
            b, c = prev[i], prev[i - bpp] if i >= bpp else 0
            if f == 1: line[i] = (line[i] + a) & 255
            elif f == 2: line[i] = (line[i] + b) & 255
            elif f == 3: line[i] = (line[i] + (a + b) // 2) & 255
            elif f == 4:
                p = a + b - c
                pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                line[i] = (line[i] + (a if pa <= pb and pa <= pc else b if pb <= pc else c)) & 255
        rows.append(bytes(line)); prev = line
    px = b"".join(rows)
    return [tuple(px[i:i + bpp]) + ((255,) if bpp == 3 else ()) for i in range(0, len(px), bpp)], w, h


def write_png(path, px, w, h):
    raw = b"".join(b"\x00" + bytes(v for p in px[y * w:(y + 1) * w] for v in p) for y in range(h))
    chunk = lambda k, b: struct.pack(">I", len(b)) + k + b + struct.pack(">I", zlib.crc32(k + b) & 0xffffffff)
    open(path, "wb").write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0))
                           + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))


px, w, h = read_png(sys.argv[1])
if len(sys.argv) == 2:
    print(" ".join("%02x%02x%02x/%d" % p for p in px)); sys.exit()
fixed = [tuple(int(c[i:i + 2], 16) for i in (0, 2, 4)) + (255,) for c in sys.argv[3:]]
dist = lambda p, q: sum((x - y) ** 2 for x, y in zip(p[:3], q[:3]))
seen, free = set(), []
for i, p in enumerate(px):
    if p[3] == 0: continue
    (free.append(i) if p in seen else seen.add(p))
if len(free) < len(fixed):   # no spare slots: give up the colours with the nearest neighbour
    solid = [i for i, p in enumerate(px) if p[3] and i not in free]
    near = sorted(solid, key=lambda i: min(dist(px[i], px[j]) for j in solid if j != i))
    free += near[:len(fixed) - len(free)]
for i, c in zip(free, fixed):
    px[i] = c
write_png(sys.argv[2], px, w, h)
print(f"{len(fixed)} fixed colours into {sys.argv[2]}")
