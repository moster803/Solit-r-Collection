"""Shrinks the rendered app icons in public/icons/ in place (run after render-icons.mjs).

Run from app/:  python3 design/quantize-icons.py   (Pillow and NumPy)

Each PNG becomes a 256-colour palette PNG of the same size: median-cut colours with a light
ordered (Bayer 8 x 8) dither for the opaque pixels, so the background gradient shows no bands and
the file stays small (Floyd-Steinberg noise compresses badly); up to 32 colours with alpha for the
anti-aliased rounded corners (tRNS); one fully transparent entry. About 113 KB for all four
instead of about 290 KB (tests/unit/polish.test.ts keeps them under 140 KB).
"""
import sys
import numpy as np
from PIL import Image

AMP = 3.0  # dither amplitude in 8-bit levels


def bayer(n):
    m = np.array([[0]])
    while m.shape[0] < n:
        m = np.block([[4 * m, 4 * m + 2], [4 * m + 3, 4 * m + 1]])
    return (m + 0.5) / m.size - 0.5


def quantise(src, dst, edge_colours=32, amp=None):
    amp = AMP if amp is None else amp
    im = Image.open(src).convert('RGBA')
    px = np.asarray(im).copy()
    a = px[..., 3]
    edge = (a > 0) & (a < 255)
    transparent = a == 0
    n_edge = min(edge_colours, int(edge.sum())) if edge.any() else 0
    n_opaque = 256 - n_edge - (1 if transparent.any() else 0)
    rgb = Image.fromarray(px[..., :3], 'RGB')
    pal_img = rgb.quantize(n_opaque, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
    h, w = a.shape
    b = bayer(8)
    off = np.tile(b, (h // 8 + 1, w // 8 + 1))[:h, :w, None] * amp
    jit = np.clip(px[..., :3].astype(np.float64) + off, 0, 255).round().astype(np.uint8)
    idx = np.asarray(Image.fromarray(jit, 'RGB').quantize(palette=pal_img, dither=Image.Dither.NONE)).astype(np.int32)
    palette = [tuple(c) for c in np.array(pal_img.getpalette()[: 3 * n_opaque]).reshape(-1, 3)]
    alphas = [255] * n_opaque
    if n_edge:
        e = px[edge]
        strip = Image.fromarray(e.reshape(1, -1, 4), 'RGBA').quantize(n_edge, method=Image.Quantize.FASTOCTREE)
        epal = np.array(strip.getpalette(rawmode='RGBA')[: 4 * n_edge]).reshape(-1, 4)
        base = len(palette)
        for c in epal:
            palette.append(tuple(c[:3]))
            alphas.append(int(c[3]))
        idx[edge] = base + np.asarray(strip).reshape(-1)
    if transparent.any():
        idx[transparent] = len(palette)
        palette.append((0, 0, 0))
        alphas.append(0)
    out = Image.fromarray(idx.astype(np.uint8), 'P')
    flat = [int(v) for c in palette for v in c]
    out.putpalette(flat + [0] * (768 - len(flat)))
    if any(x < 255 for x in alphas):
        out.save(dst, optimize=True, transparency=bytes(alphas))
    else:
        out.save(dst, optimize=True)


if __name__ == '__main__':
    import os

    icons = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'icons')
    for name in sys.argv[1:] or ['icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png']:
        path = os.path.join(icons, name)
        before = os.path.getsize(path)
        quantise(path, path)
        print(f'{name}: {before} -> {os.path.getsize(path)} bytes')
