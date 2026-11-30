#!/usr/bin/env python3
"""Build a Windows .ico from PNG files, the way Windows' resource compiler expects.

Sizes below 256 px are stored as classic 32-bit BMP/DIB entries (BGRA pixels plus
an AND mask). Only the 256 px entry is PNG-compressed. rc.exe handles that
layout everywhere, whereas PNG-compressed small sizes are not accepted by every
resource compiler version.

    make_ico.py out.ico 16.png 24.png 32.png 48.png 64.png 256.png

Stdlib only; decodes the source PNGs itself (8-bit RGBA / RGB, non-interlaced).
"""

from __future__ import annotations

import struct
import sys
import zlib
from pathlib import Path


def read_png(path: Path) -> tuple[int, int, bytes]:
    """Returns (width, height, rgba bytes)."""
    data = path.read_bytes()
    if data[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError(f"{path} is not a PNG")
    pos, idat, width, height, bit_depth, color_type, interlace = 8, b"", 0, 0, 0, 0, 0
    while pos < len(data):
        length, kind = struct.unpack(">I4s", data[pos : pos + 8])
        chunk = data[pos + 8 : pos + 8 + length]
        pos += 12 + length
        if kind == b"IHDR":
            width, height, bit_depth, color_type, _, _, interlace = struct.unpack(">IIBBBBB", chunk)
        elif kind == b"IDAT":
            idat += chunk
    if bit_depth != 8 or color_type not in (2, 6) or interlace:
        raise ValueError(f"{path}: need 8-bit RGB/RGBA, non-interlaced (got depth={bit_depth} type={color_type})")
    channels = 4 if color_type == 6 else 3
    stride = width * channels
    raw = zlib.decompress(idat)
    out = bytearray()
    prev = bytearray(stride)
    i = 0
    for _ in range(height):
        ftype = raw[i]
        line = bytearray(raw[i + 1 : i + 1 + stride])
        i += 1 + stride
        for x in range(stride):
            a = line[x - channels] if x >= channels else 0
            b = prev[x]
            c = prev[x - channels] if x >= channels else 0
            if ftype == 1:
                line[x] = (line[x] + a) & 0xFF
            elif ftype == 2:
                line[x] = (line[x] + b) & 0xFF
            elif ftype == 3:
                line[x] = (line[x] + ((a + b) >> 1)) & 0xFF
            elif ftype == 4:
                p = a + b - c
                pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                pred = a if pa <= pb and pa <= pc else (b if pb <= pc else c)
                line[x] = (line[x] + pred) & 0xFF
        out += line
        prev = line
    if channels == 3:
        rgba = bytearray()
        for p in range(0, len(out), 3):
            rgba += out[p : p + 3] + b"\xff"
        out = rgba
    return width, height, bytes(out)


def dib_entry(width: int, height: int, rgba: bytes) -> bytes:
    """A 32-bit BGRA DIB (bottom-up) followed by the 1-bit AND mask, as stored inside an .ico."""
    header = struct.pack("<IiiHHIIiiII", 40, width, height * 2, 1, 32, 0, 0, 0, 0, 0, 0)
    pixels = bytearray()
    for y in range(height - 1, -1, -1):
        row = rgba[y * width * 4 : (y + 1) * width * 4]
        for x in range(width):
            r, g, b, a = row[x * 4 : x * 4 + 4]
            pixels += bytes((b, g, r, a))
    mask_stride = ((width + 31) // 32) * 4
    mask = bytes(mask_stride * height)  # all zero: alpha channel carries transparency
    return header + bytes(pixels) + mask


def build(out: Path, pngs: list[Path]) -> None:
    entries = []
    for png in pngs:
        w, h, rgba = read_png(png)
        if w != h:
            raise ValueError(f"{png} must be square")
        payload = png.read_bytes() if w >= 256 else dib_entry(w, h, rgba)
        entries.append((w, h, payload))
    entries.sort(key=lambda e: e[0])
    offset = 6 + 16 * len(entries)
    directory = b""
    for w, h, payload in entries:
        directory += struct.pack("<BBBBHHII", w % 256, h % 256, 0, 0, 1, 32, len(payload), offset)
        offset += len(payload)
    out.write_bytes(struct.pack("<HHH", 0, 1, len(entries)) + directory + b"".join(e[2] for e in entries))


if __name__ == "__main__":
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    build(Path(sys.argv[1]), [Path(p) for p in sys.argv[2:]])
