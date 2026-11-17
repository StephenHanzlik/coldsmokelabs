# Rose stickers

The aspect-elevation rose from the app's Plan form, big enough to fill the
sticker: eight aspects around, three elevation bands from above treeline in
the middle to below treeline outside. It's graphite line work on white,
with the lit cells (N through E, above and near treeline; the NE wedge
covers north-northeast) in one of the forecast roses' colours. The band
around the rose takes the same colour, with "ColdSmoke Labs." over the top
in heavy, tightly tracked type and "BACKCOUNTRY TOUR PLANNING" around the
bottom in spaced-out mono, all in graphite `#1c1f22` inside a thick graphite
border.

| File | Colour |
|---|---|
| `coldsmoke-sticker-rose-lime.*` | Lime `#d6f25c` |
| `coldsmoke-sticker-rose-sky.*` | Sky `#5fb8e6` |
| `coldsmoke-sticker-rose-sand.*` | Sand `#d9b37a` |
| `coldsmoke-sticker-rose-rose.*` | Rose `#e59a9a` |

`coldsmoke-rose-sheet.png` shows all four on white.

The PNGs are 2000 × 2000 px with a transparent background (3.3 in across at
600 dpi, 6.7 in at 300 dpi). The SVGs' text is live (the system sans and
mono), so convert it to outlines before sending an SVG to a printer.

To change them, edit the constants in `make_rose.py` (which cells are lit,
the colours, sizes, and lettering), then render the pages it writes with
headless Chrome, as `../README.md` shows:

```sh
mkdir -p /tmp/rose
python3 -I make_rose.py . /tmp/rose
```
