"""Writes the signal stickers in five flake designs, each on lime and on
white inside a thick graphite border, as SVG, plus an HTML page per sticker
and a sheet of all ten on white, for rendering PNGs with headless Chrome.

Usage: python3 -I make_signal_flakes.py OUT_DIR RENDER_DIR
"""
import math
import sys

OUT, RENDER = sys.argv[1], sys.argv[2]

GRAPHITE = "#1c1f22"
LIME = "#d6f25c"
WHITE = "#ffffff"
SANS = "-apple-system, BlinkMacSystemFont, 'Helvetica Neue', Helvetica, Arial, sans-serif"
MONO = "ui-monospace, 'SF Mono', SFMono-Regular, Menlo, Consolas, monospace"

C = 500
R_DISC = 498
BORDER = 44  # the graphite border, inside the disc's edge
NAME_BASELINE = 384
TAG_BASELINE = 418
FLAKE_R = 316


def n(v):
    return f"{v:.2f}".rstrip("0").rstrip(".")


def arm_angles():
    return [math.pi / 3 * i - math.pi / 2 for i in range(6)]


def line(x1, y1, x2, y2):
    return f"M{n(x1)} {n(y1)}L{n(x2)} {n(y2)}"


def branches(a, r, at, length, spread):
    """A pair of branches off the arm at angle a, from `at` of the way out."""
    bx, by = C + math.cos(a) * r * at, C + math.sin(a) * r * at
    return "".join(
        line(bx, by, bx + math.cos(a + s * spread) * r * length, by + math.sin(a + s * spread) * r * length) for s in (-1, 1)
    )


def classic(r):
    """Today's flake: straight arms with one small V near each tip."""
    d = "".join(line(C, C, C + math.cos(a) * r, C + math.sin(a) * r) + branches(a, r, 0.6, 0.32, math.pi / 4) for a in arm_angles())
    return d, "", 64


def double_v(r):
    """Two Vs on each arm, the inner one wider: more crystal, still bold."""
    d = "".join(
        line(C, C, C + math.cos(a) * r, C + math.sin(a) * r)
        + branches(a, r, 0.42, 0.28, math.pi / 4)
        + branches(a, r, 0.72, 0.22, math.pi / 4)
        for a in arm_angles()
    )
    return d, "", 52


def dendrite(r):
    """A stellar dendrite: three branch pairs per arm, shortening toward the
    tip, at the 60 degrees real crystals grow at."""
    d = "".join(
        line(C, C, C + math.cos(a) * r, C + math.sin(a) * r)
        + branches(a, r, 0.34, 0.32, math.pi / 3)
        + branches(a, r, 0.58, 0.25, math.pi / 3)
        + branches(a, r, 0.8, 0.15, math.pi / 3)
        for a in arm_angles()
    )
    return d, "", 42


def hex_core(r):
    """A hexagon ring at the centre with arms growing from its corners, each
    with a V near the tip."""
    h = r * 0.3
    pts = [(C + math.cos(a) * h, C + math.sin(a) * h) for a in arm_angles()]
    d = "M" + "L".join(f"{n(x)} {n(y)}" for x, y in pts) + "Z"
    d += "".join(
        line(C + math.cos(a) * h, C + math.sin(a) * h, C + math.cos(a) * r, C + math.sin(a) * r)
        + branches(a, r, 0.7, 0.26, math.pi / 4)
        for a in arm_angles()
    )
    return d, "", 54


def stellar_plate(r):
    """Chunky and geometric: a solid hexagon plate, short thick arms, and a
    solid diamond at each tip."""
    plate = r * 0.34
    pts = [(C + math.cos(a + math.pi / 6) * plate, C + math.sin(a + math.pi / 6) * plate) for a in arm_angles()]
    fill = "M" + "L".join(f"{n(x)} {n(y)}" for x, y in pts) + "Z"
    d = ""
    for a in arm_angles():
        ca, sa = math.cos(a), math.sin(a)
        d += line(C, C, C + ca * r * 0.72, C + sa * r * 0.72)
        # The diamond: from 0.66 to 1.0 of the way out, 0.26 r wide.
        near, far, mid, half = 0.66 * r, 1.0 * r, 0.83 * r, 0.13 * r
        px, py = -sa, ca
        fill += (
            f"M{n(C + ca * near)} {n(C + sa * near)}"
            f"L{n(C + ca * mid + px * half)} {n(C + sa * mid + py * half)}"
            f"L{n(C + ca * far)} {n(C + sa * far)}"
            f"L{n(C + ca * mid - px * half)} {n(C + sa * mid - py * half)}Z"
        )
    return d, fill, 46


FLAKES = {
    "classic": ("Classic", classic),
    "double-v": ("Double V", double_v),
    "dendrite": ("Dendrite", dendrite),
    "hex-core": ("Hex core", hex_core),
    "stellar-plate": ("Stellar plate", stellar_plate),
}
DISCS = {"lime": LIME, "white": WHITE}


def sticker(key, flake, disc):
    stroke, fill, width = flake(FLAKE_R)
    top = f"M{C - NAME_BASELINE} {C}A{NAME_BASELINE} {NAME_BASELINE} 0 0 1 {C + NAME_BASELINE} {C}"
    bottom = f"M{C - TAG_BASELINE} {C}A{TAG_BASELINE} {TAG_BASELINE} 0 0 0 {C + TAG_BASELINE} {C}"
    fill_el = f'<path d="{fill}" fill="{GRAPHITE}" stroke="{GRAPHITE}" stroke-width="10" stroke-linejoin="round"/>' if fill else ""
    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000" width="1000" height="1000">
  <title>ColdSmoke Labs</title>
  <defs><path id="top-{key}" d="{top}"/><path id="bottom-{key}" d="{bottom}"/></defs>
  <circle cx="{C}" cy="{C}" r="{R_DISC}" fill="{GRAPHITE}"/>
  <circle cx="{C}" cy="{C}" r="{R_DISC - BORDER}" fill="{disc}"/>
  <path d="{stroke}" fill="none" stroke="{GRAPHITE}" stroke-width="{width}" stroke-linecap="round" stroke-linejoin="round"/>
  {fill_el}
  <text font-family="{SANS}" font-weight="800" font-size="76" letter-spacing="-2" fill="{GRAPHITE}">
    <textPath href="#top-{key}" startOffset="50%" text-anchor="middle">ColdSmoke Labs.</textPath>
  </text>
  <text font-family="{MONO}" font-weight="700" font-size="31" letter-spacing="7" fill="{GRAPHITE}">
    <textPath href="#bottom-{key}" startOffset="50%" text-anchor="middle">BACKCOUNTRY TOUR PLANNER</textPath>
  </text>
</svg>
"""


cells = []
for disc_key, disc in DISCS.items():
    row = []
    for flake_key, (label, flake) in FLAKES.items():
        key = f"{flake_key}-{disc_key}"
        svg = sticker(key, flake, disc)
        with open(f"{OUT}/coldsmoke-sticker-{key}.svg", "w") as f:
            f.write(svg)
        with open(f"{RENDER}/{key}.html", "w") as f:
            f.write(
                '<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:transparent}'
                "svg{display:block;width:2000px;height:2000px}</style>" + svg
            )
        row.append(f'<figure>{svg}<figcaption>{label} · {disc_key}</figcaption></figure>')
    cells.append('<div class="row">' + "".join(row) + "</div>")

with open(f"{RENDER}/mock-sheet.html", "w") as f:
    f.write(
        '<!doctype html><meta charset="utf-8"><style>'
        "html,body{margin:0;background:#fff}body{padding:40px;font:600 22px/1.3 -apple-system,Helvetica,Arial,sans-serif;color:#1c1f22}"
        ".row{display:flex;gap:36px;margin-bottom:36px}figure{margin:0;text-align:center}"
        "svg{width:360px;height:360px;display:block;margin-bottom:12px}</style>" + "".join(cells)
    )
print("ok")
