"""Writes the ColdSmoke Labs snowflake stickers as SVG, plus an HTML page per
sticker for rendering PNGs with headless Chrome.

They borrow the landing page's look: a graphite disc like the top bar and
the hero card, a big snowflake in one of the forecast roses' colours with a
thin ring to match, the name in the hero headline's heavy, tightly tracked
white type with the wordmark's lime period, and the tagline in spaced-out
mono like the hero card's sheet line. The "signal" sticker turns it over:
graphite on the lime of the Start a trip button.

Usage: python3 -I make_stickers.py OUT_DIR RENDER_DIR
"""
import math
import sys

OUT, RENDER = sys.argv[1], sys.argv[2]

GRAPHITE = "#1c1f22"
WHITE = "#ffffff"
LIME = "#d6f25c"  # the signal colour, and the wordmark's period
MUTED = "#a9afb3"  # secondary text on graphite (overview-muted)

# name: (disc, flake and ring, name, period, tagline)
STICKERS = {
    "lime": (GRAPHITE, LIME, WHITE, LIME, MUTED),
    "sky": (GRAPHITE, "#5fb8e6", WHITE, LIME, MUTED),
    "sand": (GRAPHITE, "#d9b37a", WHITE, LIME, MUTED),
    "rose": (GRAPHITE, "#e59a9a", WHITE, LIME, MUTED),
    "signal": (LIME, GRAPHITE, GRAPHITE, GRAPHITE, GRAPHITE),
}

SANS = "-apple-system, BlinkMacSystemFont, 'Helvetica Neue', Helvetica, Arial, sans-serif"
MONO = "ui-monospace, 'SF Mono', SFMono-Regular, Menlo, Consolas, monospace"

C = 500  # centre of a 1000 x 1000 sticker
R_DISC = 498
RING_R = 466  # the thin colour ring, inside the disc's edge
RING_W = 10
NAME_BASELINE = 392  # over the top; the caps run out toward the ring
TAG_BASELINE = 428  # under the bottom; the caps run in toward the centre
FLAKE_R = 262
FLAKE_STROKE = 62


def n(v):
    return f"{v:.2f}".rstrip("0").rstrip(".")


def flake_path(cx, cy, r):
    """The map marker's six-armed flake: straight arms, each with a small V
    branching back from 60% of the way out."""
    d = []
    for i in range(6):
        a = math.pi / 3 * i - math.pi / 2
        dx, dy = math.cos(a), math.sin(a)
        d.append(f"M{n(cx)} {n(cy)}L{n(cx + dx * r)} {n(cy + dy * r)}")
        bx, by = cx + dx * r * 0.6, cy + dy * r * 0.6
        for side in (-1, 1):
            b = a + side * math.pi / 4
            d.append(f"M{n(bx)} {n(by)}L{n(bx + math.cos(b) * r * 0.32)} {n(by + math.sin(b) * r * 0.32)}")
    return "".join(d)


def sticker(key, disc, accent, name, period, tag):
    # The name runs clockwise over the top and the tagline anticlockwise
    # under the bottom, so both read left to right, upright.
    top = f"M{C - NAME_BASELINE} {C}A{NAME_BASELINE} {NAME_BASELINE} 0 0 1 {C + NAME_BASELINE} {C}"
    bottom = f"M{C - TAG_BASELINE} {C}A{TAG_BASELINE} {TAG_BASELINE} 0 0 0 {C + TAG_BASELINE} {C}"
    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000" width="1000" height="1000">
  <title>ColdSmoke Labs</title>
  <defs><path id="top-{key}" d="{top}"/><path id="bottom-{key}" d="{bottom}"/></defs>
  <circle cx="{C}" cy="{C}" r="{R_DISC}" fill="{disc}"/>
  <circle cx="{C}" cy="{C}" r="{RING_R}" fill="none" stroke="{accent}" stroke-width="{RING_W}"/>
  <path d="{flake_path(C, C, FLAKE_R)}" fill="none" stroke="{accent}" stroke-width="{FLAKE_STROKE}" stroke-linecap="round" stroke-linejoin="round"/>
  <text font-family="{SANS}" font-weight="800" font-size="80" letter-spacing="-2" fill="{name}">
    <textPath href="#top-{key}" startOffset="50%" text-anchor="middle">ColdSmoke Labs<tspan fill="{period}">.</tspan></textPath>
  </text>
  <text font-family="{MONO}" font-weight="600" font-size="33" letter-spacing="7" fill="{tag}">
    <textPath href="#bottom-{key}" startOffset="50%" text-anchor="middle">BACKCOUNTRY TOUR PLANNER</textPath>
  </text>
</svg>
"""


def page(svg, size):
    # A bare page the size of the sticker, transparent around it.
    return f"""<!doctype html><meta charset="utf-8">
<style>html,body{{margin:0;background:transparent}}svg{{display:block;width:{size}px;height:{size}px}}</style>
{svg}"""


svgs = {key: sticker(key, *colours) for key, colours in STICKERS.items()}
for key, svg in svgs.items():
    with open(f"{OUT}/coldsmoke-sticker-{key}.svg", "w") as f:
        f.write(svg)
    with open(f"{RENDER}/{key}.html", "w") as f:
        f.write(page(svg, 2000))

# All of them side by side, for a quick look.
with open(f"{RENDER}/sheet.html", "w") as f:
    f.write(
        '<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:transparent}'
        "body{display:flex;gap:40px;padding:40px}svg{width:400px;height:400px;display:block}</style>"
        + "".join(svgs.values())
    )
print("ok")
