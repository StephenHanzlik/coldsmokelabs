"""Writes the mega sheet: every flake design in both sticker looks, in ten
colours, each labelled with a short code to reference it by.

The two looks:

- G (graphite): the original sticker. A graphite disc, the flake and a thin
  ring in colour, the name in white with the wordmark's lime period, and the
  tagline in muted grey.
- S (signal): the signal-flakes sticker. A colour disc inside a thick
  graphite border, with the flake, name, and tagline all in graphite.

A code is look, colour number, and flake letter: G3D is graphite, sand,
dendrite. Each row of the sheet is one colour, G on the left and S on the
right, so the two looks sit side by side.

Usage: python3 -I make_mega_sheet.py RENDER_DIR [CODE ...]

Writes RENDER_DIR/mega-sheet.html (render it with headless Chrome, as
README.md shows), and an SVG plus a 2000 px HTML page for each CODE given,
for exporting the ones picked.
"""
import math
import sys

RENDER, PICKS = sys.argv[1], sys.argv[2:]

GRAPHITE = "#1c1f22"
WHITE = "#ffffff"
LIME = "#d6f25c"
MUTED = "#a9afb3"
SANS = "-apple-system, BlinkMacSystemFont, 'Helvetica Neue', Helvetica, Arial, sans-serif"
MONO = "ui-monospace, 'SF Mono', SFMono-Regular, Menlo, Consolas, monospace"

# Numbered in sheet order. The first four are the forecast roses' problem
# colours (the brand set); the rest are new.
COLOURS = [
    ("Lime", LIME),
    ("Sky", "#5fb8e6"),
    ("Sand", "#d9b37a"),
    ("Rose", "#e59a9a"),
    ("Snow", "#f4f6f7"),
    ("Glacier", "#9fdcec"),
    ("Mint", "#7fd8b0"),
    ("Lavender", "#b9a8f2"),
    ("Blaze", "#ff8a3d"),
    ("Sun", "#ffd447"),
]

C = 500
R_DISC = 498
BASE_R = 316  # the flake size the stroke widths below were drawn at


def n(v):
    return f"{v:.2f}".rstrip("0").rstrip(".")


def arm_angles():
    return [math.pi / 3 * i - math.pi / 2 for i in range(6)]


def line(x1, y1, x2, y2):
    return f"M{n(x1)} {n(y1)}L{n(x2)} {n(y2)}"


def tip(a, r):
    return C + math.cos(a) * r, C + math.sin(a) * r


def branches(a, r, at, length, spread):
    bx, by = tip(a, r * at)
    return "".join(
        line(bx, by, bx + math.cos(a + s * spread) * r * length, by + math.sin(a + s * spread) * r * length) for s in (-1, 1)
    )


# Each flake returns (stroked path, filled path, stroke width at BASE_R);
# the geometry matches ../signal-flakes/make_signal_flakes.py.
def classic(r):
    return "".join(line(C, C, *tip(a, r)) + branches(a, r, 0.6, 0.32, math.pi / 4) for a in arm_angles()), "", 64


def double_v(r):
    d = "".join(
        line(C, C, *tip(a, r)) + branches(a, r, 0.42, 0.28, math.pi / 4) + branches(a, r, 0.72, 0.22, math.pi / 4)
        for a in arm_angles()
    )
    return d, "", 52


def dendrite(r):
    d = "".join(
        line(C, C, *tip(a, r))
        + branches(a, r, 0.34, 0.32, math.pi / 3)
        + branches(a, r, 0.58, 0.25, math.pi / 3)
        + branches(a, r, 0.8, 0.15, math.pi / 3)
        for a in arm_angles()
    )
    return d, "", 42


def hex_core(r):
    h = r * 0.3
    d = "M" + "L".join(f"{n(x)} {n(y)}" for x, y in (tip(a, h) for a in arm_angles())) + "Z"
    d += "".join(line(*tip(a, h), *tip(a, r)) + branches(a, r, 0.7, 0.26, math.pi / 4) for a in arm_angles())
    return d, "", 54


def stellar_plate(r):
    plate = r * 0.34
    fill = "M" + "L".join(f"{n(x)} {n(y)}" for x, y in (tip(a + math.pi / 6, plate) for a in arm_angles())) + "Z"
    d = ""
    for a in arm_angles():
        ca, sa = math.cos(a), math.sin(a)
        d += line(C, C, *tip(a, r * 0.72))
        near, far, mid, half = 0.66 * r, 1.0 * r, 0.83 * r, 0.13 * r
        px, py = -sa, ca
        fill += (
            f"M{n(C + ca * near)} {n(C + sa * near)}"
            f"L{n(C + ca * mid + px * half)} {n(C + sa * mid + py * half)}"
            f"L{n(C + ca * far)} {n(C + sa * far)}"
            f"L{n(C + ca * mid - px * half)} {n(C + sa * mid - py * half)}Z"
        )
    return d, fill, 46


# Letter: (name, flake)
FLAKES = {
    "C": ("Classic", classic),
    "V": ("Double V", double_v),
    "D": ("Dendrite", dendrite),
    "H": ("Hex core", hex_core),
    "P": ("Stellar plate", stellar_plate),
}

# Look: (name, flake radius, name baseline, tagline baseline, name size, tagline size)
LOOKS = {
    "G": ("Graphite", 300, 378, 428, 80, 33),
    "S": ("Signal", 316, 384, 418, 76, 31),
}


def flake_els(flake, r, colour):
    stroke, fill, width = flake(r)
    out = (
        f'<path d="{stroke}" fill="none" stroke="{colour}" stroke-width="{n(width * r / BASE_R)}" '
        'stroke-linecap="round" stroke-linejoin="round"/>'
    )
    if fill:
        out += f'<path d="{fill}" fill="{colour}" stroke="{colour}" stroke-width="10" stroke-linejoin="round"/>'
    return out


def sticker(code):
    look, num, letter = code[0], int(code[1:-1]), code[-1]
    _, colour = COLOURS[num - 1]
    _, r, name_r, tag_r, name_size, tag_size = LOOKS[look]
    _, flake = FLAKES[letter]
    top = f"M{C - name_r} {C}A{name_r} {name_r} 0 0 1 {C + name_r} {C}"
    bottom = f"M{C - tag_r} {C}A{tag_r} {tag_r} 0 0 0 {C + tag_r} {C}"
    if look == "G":
        body = (
            f'<circle cx="{C}" cy="{C}" r="{R_DISC}" fill="{GRAPHITE}"/>'
            f'<circle cx="{C}" cy="{C}" r="466" fill="none" stroke="{colour}" stroke-width="10"/>'
            + flake_els(flake, r, colour)
        )
        name_fill, period, tag_fill, tag_weight = WHITE, LIME, MUTED, 600
    else:
        body = (
            f'<circle cx="{C}" cy="{C}" r="{R_DISC}" fill="{GRAPHITE}"/>'
            f'<circle cx="{C}" cy="{C}" r="{R_DISC - 44}" fill="{colour}"/>'
            + flake_els(flake, r, GRAPHITE)
        )
        name_fill, period, tag_fill, tag_weight = GRAPHITE, GRAPHITE, GRAPHITE, 700
    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000" width="1000" height="1000">
  <title>ColdSmoke Labs {code}</title>
  <defs><path id="top-{code}" d="{top}"/><path id="bottom-{code}" d="{bottom}"/></defs>
  {body}
  <text font-family="{SANS}" font-weight="800" font-size="{name_size}" letter-spacing="-2" fill="{name_fill}">
    <textPath href="#top-{code}" startOffset="50%" text-anchor="middle">ColdSmoke Labs<tspan fill="{period}">.</tspan></textPath>
  </text>
  <text font-family="{MONO}" font-weight="{tag_weight}" font-size="{tag_size}" letter-spacing="7" fill="{tag_fill}">
    <textPath href="#bottom-{code}" startOffset="50%" text-anchor="middle">BACKCOUNTRY TOUR PLANNING</textPath>
  </text>
</svg>
"""


def describe(code):
    return f"{LOOKS[code[0]][0]} · {COLOURS[int(code[1:-1]) - 1][0]} · {FLAKES[code[-1]][0]}"


# The sheet: a header row of flakes, then one row per colour.
head = '<div></div>' + '<div></div>'.join(
    "".join(f'<div class="col"><b>{look}·{letter}</b>{LOOKS[look][0]} · {name}</div>' for letter, (name, _) in FLAKES.items())
    for look in LOOKS
)
rows = []
for i, (cname, hexv) in enumerate(COLOURS, 1):
    cells = f'<div class="rowhead"><i style="background:{hexv}"></i><b>{i}</b>{cname}<small>{hexv}</small></div>'
    for k, look in enumerate(LOOKS):
        if k:
            cells += "<div></div>"  # the gap between the two looks
        for letter in FLAKES:
            code = f"{look}{i}{letter}"
            cells += f'<figure>{sticker(code)}<figcaption><b>{code}</b></figcaption></figure>'
    rows.append(cells)

legend = (
    "Code = look + colour + flake. "
    "<b>G</b> graphite disc, colour flake · <b>S</b> signal: colour disc, graphite border. "
    "Flakes: " + ", ".join(f"<b>{k}</b> {v[0]}" for k, v in FLAKES.items()) + "."
)

with open(f"{RENDER}/mega-sheet.html", "w") as f:
    f.write(
        '<!doctype html><meta charset="utf-8"><style>'
        f"html,body{{margin:0;background:#fff}}body{{width:max-content;padding:48px 56px;font:500 20px/1.3 -apple-system,Helvetica,Arial,sans-serif;color:{GRAPHITE}}}"
        "h1{font-size:44px;font-weight:800;letter-spacing:-1px;margin:0 0 6px}"
        ".legend{font-size:20px;color:#4a5157;margin:0 0 28px}"
        ".grid{display:grid;grid-template-columns:150px repeat(5,260px) 24px repeat(5,260px);column-gap:20px;row-gap:22px;align-items:center}"
        ".col{text-align:center;font-size:17px;color:#4a5157;padding-bottom:4px;border-bottom:3px solid #1c1f22}"
        ".col b{display:block;font-size:24px;color:#1c1f22}"
        ".rowhead{font-size:20px}.rowhead b{display:block;font-size:40px;font-weight:800;line-height:1}"
        ".rowhead i{display:block;width:44px;height:44px;border-radius:50%;border:3px solid #1c1f22;margin-bottom:8px}"
        ".rowhead small{display:block;font:500 15px ui-monospace,Menlo,monospace;color:#6b7378}"
        "figure{margin:0;text-align:center}svg{width:260px;height:260px;display:block}"
        "figcaption{margin-top:6px;font:700 24px ui-monospace,'SF Mono',Menlo,monospace;letter-spacing:1px}"
        f'</style><h1>ColdSmoke Labs stickers: every flake, both looks, ten colours</h1><p class="legend">{legend}</p>'
        f'<div class="grid">{head}{"".join(rows)}</div>'
    )

for code in PICKS:
    svg = sticker(code)
    with open(f"{RENDER}/coldsmoke-sticker-{code}.svg", "w") as f:
        f.write(svg)
    with open(f"{RENDER}/{code}.html", "w") as f:
        f.write(
            '<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:transparent}'
            "svg{display:block;width:2000px;height:2000px}</style>" + svg
        )
    print(code, describe(code))
print("ok")
