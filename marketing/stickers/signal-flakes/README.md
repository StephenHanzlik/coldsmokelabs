# Signal stickers, five flakes

The "signal" sticker (graphite on lime, like the landing page's Start a
trip button) with a thick graphite border, so no lime reaches the edge, and
a big flake. Each of five flake designs comes on lime and on white:
"ColdSmoke Labs." over the top in heavy, tightly tracked type, and
"BACKCOUNTRY TOUR PLANNER" around the bottom in spaced-out mono, all in
graphite `#1c1f22`. Lime is `#d6f25c`.

| Flake | Files | What it is |
|---|---|---|
| Classic | `coldsmoke-sticker-classic-{lime,white}.*` | The Conditions map's SNOTEL flake: straight arms with one V near each tip |
| Double V | `coldsmoke-sticker-double-v-{lime,white}.*` | Two Vs per arm: more crystal, still chunky |
| Dendrite | `coldsmoke-sticker-dendrite-{lime,white}.*` | Three branch pairs per arm at 60°, like real crystals; they knit into a hexagon pattern in the middle |
| Hex core | `coldsmoke-sticker-hex-core-{lime,white}.*` | A hexagon ring at the centre with arms from its corners, each with a V |
| Stellar plate | `coldsmoke-sticker-stellar-plate-{lime,white}.*` | A solid hexagon plate, thin arms, and solid diamond tips |

`coldsmoke-signal-flakes-sheet.png` shows all ten on white.

The PNGs are 2000 × 2000 px with a transparent background (3.3 in across at
600 dpi, 6.7 in at 300 dpi). The SVGs' text is live (the system sans and
mono), so convert it to outlines before sending an SVG to a printer.

To change them, edit the constants and flake functions in
`make_signal_flakes.py`, then render the pages it writes with headless
Chrome, as `../README.md` shows:

```sh
mkdir -p /tmp/signal
python3 -I make_signal_flakes.py . /tmp/signal
```
