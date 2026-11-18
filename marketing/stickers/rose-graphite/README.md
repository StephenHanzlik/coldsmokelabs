# Graphite rose stickers

The aspect-elevation rose from `../rose/`, lettered like the G1 flake
sticker (see `../mega/`): a graphite band with "ColdSmoke Labs" in white
with the wordmark's lime period, and "BACKCOUNTRY TOUR PLANNING" in muted
grey `#a9afb3`. The rose is graphite line work on white, lit in lime
`#d6f25c` at N, NE, and E in all three elevation bands (above, near, and
below treeline). The files in `../rose/` are unchanged.

The options differ only in their edges:

| Option | Files | Edge |
|---|---|---|
| A Ring | `coldsmoke-sticker-rose-graphite-a.*` | Graphite to the edge, with a thin lime ring inside it, like G1 |
| B Lime edge | `coldsmoke-sticker-rose-graphite-b.*` | A thin lime strip around the outside |
| C White edge | `coldsmoke-sticker-rose-graphite-c.*` | A thin white strip around the outside, and a lime ring hugging the rose |
| D Lime edge + rose ring | `coldsmoke-sticker-rose-graphite-d.*` | B's lime strip and C's ring around the rose |
| E Dark rose | `coldsmoke-sticker-rose-graphite-e.*` | A's ring, with the unlit cells in a lighter graphite and grey lines |

`coldsmoke-rose-graphite-sheet.png` shows all five side by side.

The PNGs are 2000 × 2000 px with a transparent background (3.3 in across at
600 dpi, 6.7 in at 300 dpi). The SVGs' text is live (the system sans and
mono), so convert it to outlines before sending an SVG to a printer.

To change them, edit `make_rose_graphite.py`, then render the pages it
writes with headless Chrome, as `../README.md` shows:

```sh
mkdir -p /tmp/rose-graphite
python3 -I make_rose_graphite.py . /tmp/rose-graphite
```
