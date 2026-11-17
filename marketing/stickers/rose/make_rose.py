"""Writes the ColdSmoke Labs rose stickers as SVG, plus an HTML page per
sticker and a sheet, for rendering PNGs with headless Chrome.

The aspect-elevation rose from the app's Plan form (eight aspects around,
three elevation bands from above treeline in the middle to below treeline
outside), drawn big enough to fill the sticker, in the signal stickers'
style: a thick graphite border, the name over the top, and the tagline
around the bottom, with only a narrow gap between the lettering and the
rose. The rose is graphite line work on white except the lit cells, N
through E above and near treeline, which take one of the forecast roses'
colours; the band the lettering sits in takes the same colour.

Usage: python3 -I make_rose.py OUT_DIR RENDER_DIR
"""
import math
import sys

OUT, RENDER = sys.argv[1], sys.argv[2]

GRAPHITE = "#1c1f22"
WHITE = "#ffffff"
COLOURS = {"lime": "#d6f25c", "sky": "#5fb8e6", "sand": "#d9b37a", "rose": "#e59a9a"}
SANS = "-apple-system, BlinkMacSystemFont, 'Helvetica Neue', Helvetica, Arial, sans-serif"
MONO = "ui-monospace, 'SF Mono', SFMono-Regular, Menlo, Consolas, monospace"

C = 500
R_DISC = 498
BORDER = 44
NAME_BASELINE = 394  # over the top; the caps run out to just inside the border
TAG_BASELINE = 432  # under the bottom; the caps run in toward the rose
ROSE_R = 364  # a narrow gap under each line of lettering
RINGS = [0, ROSE_R / 3, ROSE_R * 2 / 3, ROSE_R]  # above, near, and below treeline, from the centre out
LINE = 14
ASPECTS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"]
BANDS = ["above", "near", "below"]
# The lit cells: N through E (the NE wedge spans north-northeast) above and near treeline.
LIT = {(a, b) for a in ("N", "NE", "E") for b in ("above", "near")}


def n(v):
    return f"{v:.2f}".rstrip("0").rstrip(".")


def point(r, deg):
    a = math.radians(deg)
    return C + r * math.sin(a), C - r * math.cos(a)


def sector(r0, r1, a0, a1):
    x0, y0 = point(r1, a0)
    x1, y1 = point(r1, a1)
    if r0 == 0:
        return f"M{n(C)} {n(C)}L{n(x0)} {n(y0)}A{n(r1)} {n(r1)} 0 0 1 {n(x1)} {n(y1)}Z"
    x2, y2 = point(r0, a1)
    x3, y3 = point(r0, a0)
    return f"M{n(x0)} {n(y0)}A{n(r1)} {n(r1)} 0 0 1 {n(x1)} {n(y1)}L{n(x2)} {n(y2)}A{n(r0)} {n(r0)} 0 0 0 {n(x3)} {n(y3)}Z"


def rose(colour):
    cells = []
    for i, aspect in enumerate(ASPECTS):
        a0, a1 = i * 45 - 22.5, i * 45 + 22.5
        for b, band in enumerate(BANDS):
            fill = colour if (aspect, band) in LIT else WHITE
            cells.append(f'<path d="{sector(RINGS[b], RINGS[b + 1], a0, a1)}" fill="{fill}" stroke="{GRAPHITE}" stroke-width="{LINE}" stroke-linejoin="round"/>')
    outer = f'<circle cx="{C}" cy="{C}" r="{n(ROSE_R)}" fill="none" stroke="{GRAPHITE}" stroke-width="{LINE + 4}"/>'
    return "".join(cells) + outer


def sticker(key, colour):
    top = f"M{C - NAME_BASELINE} {C}A{NAME_BASELINE} {NAME_BASELINE} 0 0 1 {C + NAME_BASELINE} {C}"
    bottom = f"M{C - TAG_BASELINE} {C}A{TAG_BASELINE} {TAG_BASELINE} 0 0 0 {C + TAG_BASELINE} {C}"
    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000" width="1000" height="1000">
  <title>ColdSmoke Labs</title>
  <defs><path id="top-{key}" d="{top}"/><path id="bottom-{key}" d="{bottom}"/></defs>
  <circle cx="{C}" cy="{C}" r="{R_DISC}" fill="{GRAPHITE}"/>
  <circle cx="{C}" cy="{C}" r="{R_DISC - BORDER}" fill="{colour}"/>
  {rose(colour)}
  <text font-family="{SANS}" font-weight="800" font-size="72" letter-spacing="-2" fill="{GRAPHITE}">
    <textPath href="#top-{key}" startOffset="50%" text-anchor="middle">ColdSmoke Labs.</textPath>
  </text>
  <text font-family="{MONO}" font-weight="700" font-size="29" letter-spacing="7" fill="{GRAPHITE}">
    <textPath href="#bottom-{key}" startOffset="50%" text-anchor="middle">BACKCOUNTRY TOUR PLANNING</textPath>
  </text>
</svg>
"""


figures = []
for name, colour in COLOURS.items():
    key = f"rose-{name}"
    svg = sticker(key, colour)
    with open(f"{OUT}/coldsmoke-sticker-{key}.svg", "w") as f:
        f.write(svg)
    with open(f"{RENDER}/{key}.html", "w") as f:
        f.write(
            '<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:transparent}'
            "svg{display:block;width:2000px;height:2000px}</style>" + svg
        )
    figures.append(f"<figure>{svg}<figcaption>{name.capitalize()}</figcaption></figure>")

with open(f"{RENDER}/rose-sheet.html", "w") as f:
    f.write(
        '<!doctype html><meta charset="utf-8"><style>'
        "html,body{margin:0;background:#fff}body{display:flex;gap:36px;padding:40px;font:600 22px/1.3 -apple-system,Helvetica,Arial,sans-serif;color:#1c1f22}"
        "figure{margin:0;text-align:center}svg{width:420px;height:420px;display:block;margin-bottom:12px}</style>"
        + "".join(figures)
    )
print("ok")
