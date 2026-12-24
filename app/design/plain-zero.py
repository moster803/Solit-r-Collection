"""Gives the Großdruck rank font a plain zero (Atkinson Hyperlegible Next has only a slashed one).

Usage: python3 plain-zero.py <in.woff2> <out.woff2>      (needs fonttools and brotli)

The font has no alternate zero, but its "0" is an oval with TWO half counters, separated by the
slash. This replaces the two halves with one full counter through the same extremes; the outer
shape, the stem widths and the advance width stay as they are. On a card "0" only ever follows
"1", so nothing can be mistaken for an O. Run it after pyftsubset, see src/assets/fonts/README.md.
"""

import sys

from fontTools.pens.recordingPen import RecordingPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont

# the counter's right half, bottom to top (from the original lower half counter, mirrored); on-curve last
RIGHT = [[(369, 108), (426, 156), (457, 257), (457, 336)], [(457, 413), (426, 513), (369, 561), (332, 561)]]
AXIS = 332  # the glyph is symmetric about x = 332


def main(src: str, dst: str) -> None:
    font = TTFont(src, recalcTimestamp=False)
    glyphs = font.getGlyphSet()
    pen = RecordingPen()
    glyphs["zero"].draw(pen)
    contours, cur = [], []
    for op in pen.value:
        cur.append(op)
        if op[0] == "closePath":
            contours.append(cur)
            cur = []
    if len(contours) != 3:
        sys.exit(f"expected an oval and two half counters, found {len(contours)} contours")
    out = TTGlyphPen(None)
    for op, args in contours[0]:
        getattr(out, op)(*args)
    left = [[(2 * AXIS - x, y) for x, y in seg] for seg in RIGHT]
    out.moveTo((AXIS, 108))
    out.qCurveTo(*RIGHT[0])
    out.qCurveTo(*RIGHT[1])
    # back down the left side: the same points in reverse
    out.qCurveTo(*left[1][-2::-1], left[0][-1])
    out.qCurveTo(*left[0][-2::-1], (AXIS, 108))
    out.closePath()
    width, lsb = font["hmtx"]["zero"]
    font["glyf"]["zero"] = out.glyph()
    font["hmtx"]["zero"] = (width, lsb)
    font.flavor = "woff2"
    font.save(dst)


main(*sys.argv[1:3])
