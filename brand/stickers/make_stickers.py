"""Writes the ColdSmoke Labs snowflake stickers as SVG, plus an HTML page per
sticker for rendering PNGs with headless Chrome.

Usage: python3 -I make_stickers.py OUT_DIR RENDER_DIR
"""
import math
import sys

OUT, RENDER = sys.argv[1], sys.argv[2]

GRAPHITE = "#1c1f22"
# The forecast roses' problem colours, which the avatar monograms use too.
COLOURS = {"lime": "#d6f25c", "sky": "#5fb8e6", "sand": "#d9b37a", "rose": "#e59a9a"}
FONT = "-apple-system, BlinkMacSystemFont, 'Helvetica Neue', Helvetica, Arial, sans-serif"

C = 500  # centre of a 1000 x 1000 sticker
R_DISC = 498  # the coloured disc: the whole sticker
BORDER = 16  # the thin graphite border, drawn inside the disc's edge
TEXT_BASELINE = 392  # the name's baseline over the top; its caps run out toward the border
TAG_BASELINE = 438  # the tagline's baseline under the bottom; its caps run in toward the centre
FLAKE_R = 300  # the flake's arms: big enough to fill the card, clear of the lettering
FLAKE_STROKE = 70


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


def sticker(fill):
    # The name runs clockwise over the top and the tagline anticlockwise
    # under the bottom, so both read left to right, upright.
    arc = f"M{C - TEXT_BASELINE} {C}A{TEXT_BASELINE} {TEXT_BASELINE} 0 0 1 {C + TEXT_BASELINE} {C}"
    tag_arc = f"M{C - TAG_BASELINE} {C}A{TAG_BASELINE} {TAG_BASELINE} 0 0 0 {C + TAG_BASELINE} {C}"
    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000" width="1000" height="1000">
  <title>ColdSmoke Labs</title>
  <defs><path id="name-arc" d="{arc}"/><path id="tag-arc" d="{tag_arc}"/></defs>
  <circle cx="{C}" cy="{C}" r="{R_DISC}" fill="{fill}"/>
  <circle cx="{C}" cy="{C}" r="{R_DISC - BORDER / 2}" fill="none" stroke="{GRAPHITE}" stroke-width="{BORDER}"/>
  <path d="{flake_path(C, C, FLAKE_R)}" fill="none" stroke="{GRAPHITE}" stroke-width="{FLAKE_STROKE}" stroke-linecap="round" stroke-linejoin="round"/>
  <text font-family="{FONT}" font-weight="700" font-size="76" letter-spacing="3" fill="{GRAPHITE}">
    <textPath href="#name-arc" startOffset="50%" text-anchor="middle">ColdSmoke Labs</textPath>
  </text>
  <text font-family="{FONT}" font-weight="700" font-size="44" letter-spacing="4" fill="{GRAPHITE}">
    <textPath href="#tag-arc" startOffset="50%" text-anchor="middle">Backcountry Tour Planner</textPath>
  </text>
</svg>
"""


def page(svg, size):
    # A bare page the size of the sticker, transparent around it.
    return f"""<!doctype html><meta charset="utf-8">
<style>html,body{{margin:0;background:transparent}}svg{{display:block;width:{size}px;height:{size}px}}</style>
{svg}"""


for name, fill in COLOURS.items():
    svg = sticker(fill)
    with open(f"{OUT}/coldsmoke-sticker-{name}.svg", "w") as f:
        f.write(svg)
    with open(f"{RENDER}/{name}.html", "w") as f:
        f.write(page(svg, 2000))

# All four side by side, for a quick look.
sheet = "".join(
    '<div style="width:500px;height:500px">'
    + sticker(fill).replace("name-arc", f"name-arc-{name}").replace("tag-arc", f"tag-arc-{name}")
    + "</div>"
    for name, fill in COLOURS.items()
)
with open(f"{RENDER}/sheet.html", "w") as f:
    f.write(
        '<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:transparent}'
        "body{display:flex;gap:40px;padding:40px}svg{width:500px;height:500px;display:block}</style>" + sheet
    )
print("ok")
