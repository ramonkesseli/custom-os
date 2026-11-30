#!/usr/bin/env python3
"""
Custom OS — Kuratierte Material-3 Dark-Mode Wallpaper-Kollektion
Erzeugt 6 hochauflösende (1920x1080) Mesh-Gradient-Wallpaper mit unterschiedlichen
Farbpaletten, damit Matugen für jedes Wallpaper ein eigenes Material-3-Theme baut.
"""
import math
import os
import struct
import zlib

WALL_DIR = os.path.expanduser("~/Pictures/Wallpapers")
os.makedirs(WALL_DIR, exist_ok=True)

THEMES = [
    (
        "01-midnight-indigo.png",
        (13, 15, 26),
        [(0.20, 0.25, (64, 92, 210), 0.55), (0.80, 0.72, (124, 72, 214), 0.52), (0.55, 0.15, (42, 138, 198), 0.35)],
    ),
    (
        "02-emerald-aurora.png",
        (10, 20, 18),
        [(0.22, 0.30, (24, 158, 122), 0.58), (0.78, 0.68, (32, 118, 168), 0.50), (0.60, 0.18, (88, 192, 132), 0.32)],
    ),
    (
        "03-sunset-amber.png",
        (24, 14, 14),
        [(0.25, 0.32, (214, 108, 48), 0.56), (0.78, 0.70, (172, 54, 88), 0.52), (0.52, 0.15, (230, 164, 72), 0.32)],
    ),
    (
        "04-ocean-teal.png",
        (9, 18, 24),
        [(0.18, 0.70, (22, 142, 168), 0.58), (0.82, 0.28, (36, 92, 182), 0.52), (0.50, 0.50, (48, 186, 178), 0.28)],
    ),
    (
        "05-violet-nebula.png",
        (18, 12, 26),
        [(0.28, 0.28, (158, 66, 212), 0.58), (0.75, 0.72, (206, 68, 136), 0.48), (0.68, 0.22, (74, 82, 198), 0.36)],
    ),
    (
        "06-crimson-obsidian.png",
        (18, 12, 15),
        [(0.24, 0.65, (192, 46, 72), 0.54), (0.76, 0.30, (128, 42, 104), 0.50), (0.50, 0.20, (224, 96, 86), 0.28)],
    ),
]


def png_chunk(chunk_type: bytes, data: bytes) -> bytes:
    return struct.pack(">I", len(data)) + chunk_type + data + struct.pack(">I", zlib.crc32(chunk_type + data) & 0xFFFFFFFF)


def render_wallpaper(filename: str, base_rgb, orbs, w: int = 960, h: int = 540):
    path = os.path.join(WALL_DIR, filename)
    if os.path.exists(path):
        return

    br, bg, bb = base_rgb
    rows = bytearray()
    for y in range(h):
        rows.append(0)
        ny = y / h
        for x in range(w):
            nx = x / w
            r, g, b = float(br), float(bg), float(bb)
            for ox, oy, (cr, cg, cb), radius in orbs:
                dx = (nx - ox) * 1.6
                dy = ny - oy
                dist2 = dx * dx + dy * dy
                influence = math.exp(-dist2 / (radius * radius))
                r += (cr - br) * influence * 0.72
                g += (cg - bg) * influence * 0.72
                b += (cb - bb) * influence * 0.72
            rows.append(max(0, min(255, int(r))))
            rows.append(max(0, min(255, int(g))))
            rows.append(max(0, min(255, int(b))))

    raw = zlib.compress(bytes(rows), 6)
    ihdr = struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)
    png = b"\x89PNG\r\n\x1a\n" + png_chunk(b"IHDR", ihdr) + png_chunk(b"IDAT", raw) + png_chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(png)
    print(f"[Wallpaper] Erstellt: {path}")


if __name__ == "__main__":
    for fname, base, orbs in THEMES:
        render_wallpaper(fname, base, orbs)
