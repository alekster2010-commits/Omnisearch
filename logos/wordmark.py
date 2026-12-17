# Извлекает контуры слова "mniSearch" (без буквы O) и метрики O из шрифта.
# Знак (O-корона) подставляется вместо буквы O, поэтому O в путь не входит.
import json
import sys

from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.boundsPen import BoundsPen
from fontTools.misc.transform import Transform

SRC = "/tmp/svgr/Manrope-Variable.ttf"
OUT = "/tmp/svgr/word2.json"
TEXT = "mniSearch"
O_CHAR = "O"
SIZE = 50.0

font = TTFont(SRC)
if "fvar" in font:
    instantiateVariableFont(font, {"wght": 600}, inplace=True)

upem = font["head"].unitsPerEm
s = SIZE / upem
cmap = font.getBestCmap()
glyphset = font.getGlyphSet()
hmtx = font["hmtx"]

parts = []
x = 0.0
for ch in TEXT:
    gname = cmap[ord(ch)]
    pen = SVGPathPen(glyphset, ntos=lambda v: f"{v:.2f}")
    glyphset[gname].draw(TransformPen(pen, Transform(s, 0, 0, -s, x, 0)))
    d = pen.getCommands()
    if d:
        parts.append(d)
    x += hmtx[gname][0] * s

d = "".join(parts)


class Bounds:
    def __init__(self):
        self.x1 = self.y1 = float("inf")
        self.x2 = self.y2 = float("-inf")

    def moveTo(self, p):
        self._add(p)

    def lineTo(self, p):
        self._add(p)

    def curveTo(self, *pts):
        for p in pts:
            self._add(p)

    def qCurveTo(self, *pts):
        for p in pts:
            if p is not None:
                self._add(p)

    def closePath(self):
        pass

    def endPath(self):
        pass

    def _add(self, p):
        px, py = p
        self.x1 = min(self.x1, px)
        self.y1 = min(self.y1, py)
        self.x2 = max(self.x2, px)
        self.y2 = max(self.y2, py)


def bounds_of(ch, offset=0.0):
    gname = cmap[ord(ch)]
    b = Bounds()
    glyphset[gname].draw(TransformPen(b, Transform(s, 0, 0, -s, offset, 0)))
    return b


b = bounds_of(TEXT[0])
x = 0.0
for ch in TEXT:
    b = bounds_of(ch, x)
    x += hmtx[cmap[ord(ch)]][0] * s
# пересчитываем общий bbox по всем глифам
all_b = Bounds()
x = 0.0
for ch in TEXT:
    gname = cmap[ord(ch)]
    glyphset[gname].draw(TransformPen(all_b, Transform(s, 0, 0, -s, x, 0)))
    x += hmtx[gname][0] * s

o = bounds_of(O_CHAR)

if "NaN" in d or "inf" in d.lower():
    print("ERROR: bad path data", file=sys.stderr)
    sys.exit(1)

payload = {
    "d": d,
    "x1": all_b.x1,
    "y1": all_b.y1,
    "x2": all_b.x2,
    "y2": all_b.y2,
    "advance": x,
    "o": {
        "x1": o.x1,
        "y1": o.y1,
        "x2": o.x2,
        "y2": o.y2,
        "advance": hmtx[cmap[ord(O_CHAR)]][0] * s,
    },
}
json.dump(payload, open(OUT, "w"))
print(
    "rest:", OUT,
    "bbox", round(all_b.x1, 2), round(all_b.y1, 2), round(all_b.x2, 2), round(all_b.y2, 2),
    "| O bbox", round(o.x1, 2), round(o.y1, 2), round(o.x2, 2), round(o.y2, 2),
    "adv", round(payload["o"]["advance"], 2),
)
