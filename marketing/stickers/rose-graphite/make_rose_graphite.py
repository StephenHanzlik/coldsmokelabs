"""Writes the graphite rose stickers: the aspect-elevation rose from
../rose/, lettered like the G1 flake sticker. The band around the rose is
graphite, with "ColdSmoke Labs" in white with the wordmark's lime period
and the tagline in the overview's muted grey. The rose is graphite line work
on white, lit in lime at N, NE, and E in all three elevation bands.

The options differ only in their edges, so they can be compared side by
side:

- A: Ring. Graphite to the edge, with a thin lime ring inside it, like G1.
- B: Lime edge. A thin lime strip around the outside of the graphite.
- C: White edge. A thin white strip around the outside, like a die-cut
  margin, with a lime ring hugging the rose.
- D: Lime edge + rose ring. B's lime strip and C's lime ring around the
  rose.
- E: Dark rose. A's ring, with the unlit cells in a lighter graphite and the
  lines in grey, so only the lit cells stand out.

Usage: python3 -I make_rose_graphite.py OUT_DIR RENDER_DIR

Writes coldsmoke-sticker-rose-graphite-{a..e}.svg to OUT_DIR, and a 2000 px
page per sticker plus sheet.html to RENDER_DIR, for headless Chrome.
"""
import math
import sys

OUT, RENDER = sys.argv[1], sys.argv[2]

GRAPHITE = "#1c1f22"
GRAPHITE_2 = "#2b3035"  # the dark rose's unlit cells
WHITE = "#ffffff"
LIME = "#d6f25c"
MUTED = "#a9afb3"
SANS = "-apple-system, BlinkMacSystemFont, 'Helvetica Neue', Helvetica, Arial, sans-serif"
MONO = "ui-monospace, 'SF Mono', SFMono-Regular, Menlo, Consolas, monospace"

C = 500
R_DISC = 498
NAME_BASELINE = 392
TAG_BASELINE = 430
ROSE_R = 340
RINGS = [0, ROSE_R / 3, ROSE_R * 2 / 3, ROSE_R]  # above, near, and below treeline, from the centre out
LINE = 14
ASPECTS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"]
BANDS = ["above", "near", "below"]
LIT = {(a, b) for a in ("N", "NE", "E") for b in BANDS}

# key: (name, outer strip colour or None, lime ring inside the edge,
#       lime ring around the rose, dark rose)
OPTIONS = {
    "a": ("Ring", None, True, False, False),
    "b": ("Lime edge", LIME, False, False, False),
    "c": ("White edge", WHITE, False, True, False),
    "d": ("Lime edge + rose ring", LIME, False, True, False),
    "e": ("Dark rose", None, True, False, True),
}
STRIP = 14  # the outer strip's width
EDGE_RING_R = 468
EDGE_RING_W = 10
ROSE_RING_GAP = 12  # graphite between the rose and the ring around it
ROSE_RING_W = 8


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


def rose(dark):
    unlit, line = (GRAPHITE_2, MUTED) if dark else (WHITE, GRAPHITE)
    cells = []
    for i, aspect in enumerate(ASPECTS):
        a0, a1 = i * 45 - 22.5, i * 45 + 22.5
        for b, band in enumerate(BANDS):
            fill = LIME if (aspect, band) in LIT else unlit
            cells.append(
                f'<path d="{sector(RINGS[b], RINGS[b + 1], a0, a1)}" fill="{fill}" stroke="{line}" '
                f'stroke-width="{LINE}" stroke-linejoin="round"/>'
            )
    # The rose's outside edge: graphite into the band, or grey on the dark rose.
    cells.append(f'<circle cx="{C}" cy="{C}" r="{n(ROSE_R)}" fill="none" stroke="{line}" stroke-width="{LINE + 4}"/>')
    return "".join(cells)


def sticker(key):
    _, strip, edge_ring, rose_ring, dark = OPTIONS[key]
    top = f"M{C - NAME_BASELINE} {C}A{NAME_BASELINE} {NAME_BASELINE} 0 0 1 {C + NAME_BASELINE} {C}"
    bottom = f"M{C - TAG_BASELINE} {C}A{TAG_BASELINE} {TAG_BASELINE} 0 0 0 {C + TAG_BASELINE} {C}"
    body = ""
    if strip:
        body += f'<circle cx="{C}" cy="{C}" r="{R_DISC}" fill="{strip}"/>'
        body += f'<circle cx="{C}" cy="{C}" r="{R_DISC - STRIP}" fill="{GRAPHITE}"/>'
    else:
        body += f'<circle cx="{C}" cy="{C}" r="{R_DISC}" fill="{GRAPHITE}"/>'
    if edge_ring:
        body += f'<circle cx="{C}" cy="{C}" r="{EDGE_RING_R}" fill="none" stroke="{LIME}" stroke-width="{EDGE_RING_W}"/>'
    if rose_ring:
        r = ROSE_R + (LINE + 4) / 2 + ROSE_RING_GAP + ROSE_RING_W / 2
        body += f'<circle cx="{C}" cy="{C}" r="{n(r)}" fill="none" stroke="{LIME}" stroke-width="{ROSE_RING_W}"/>'
    body += rose(dark)
    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000" width="1000" height="1000">
  <title>ColdSmoke Labs</title>
  <defs><path id="top-rg-{key}" d="{top}"/><path id="bottom-rg-{key}" d="{bottom}"/></defs>
  {body}
  <text font-family="{SANS}" font-weight="800" font-size="76" letter-spacing="-2" fill="{WHITE}">
    <textPath href="#top-rg-{key}" startOffset="50%" text-anchor="middle">ColdSmoke Labs<tspan fill="{LIME}">.</tspan></textPath>
  </text>
  <text font-family="{MONO}" font-weight="600" font-size="31" letter-spacing="7" fill="{MUTED}">
    <textPath href="#bottom-rg-{key}" startOffset="50%" text-anchor="middle">BACKCOUNTRY TOUR PLANNING</textPath>
  </text>
</svg>
"""


figures = []
for key, (name, *_) in OPTIONS.items():
    svg = sticker(key)
    with open(f"{OUT}/coldsmoke-sticker-rose-graphite-{key}.svg", "w") as f:
        f.write(svg)
    with open(f"{RENDER}/{key}.html", "w") as f:
        f.write(
            '<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:transparent}'
            "svg{display:block;width:2000px;height:2000px}</style>" + svg
        )
    figures.append(f"<figure>{svg}<figcaption><b>{key.upper()}</b> {name}</figcaption></figure>")

with open(f"{RENDER}/sheet.html", "w") as f:
    f.write(
        '<!doctype html><meta charset="utf-8"><style>'
        f"html,body{{margin:0;background:#fff}}body{{display:flex;gap:40px;padding:40px;font:600 24px/1.3 -apple-system,Helvetica,Arial,sans-serif;color:{GRAPHITE}}}"
        "figure{margin:0;text-align:center}svg{width:440px;height:440px;display:block;margin-bottom:14px}"
        "figcaption b{font:800 30px ui-monospace,'SF Mono',Menlo,monospace;margin-right:6px}</style>"
        + "".join(figures)
    )
print("ok")
