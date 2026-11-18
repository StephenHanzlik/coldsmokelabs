# Mega sheet: every flake, both looks, ten colours

`coldsmoke-stickers-mega-sheet.png` puts the five flakes from
`../signal-flakes/` into both sticker looks, in ten colours: 100 stickers,
each labelled with a code to pick it by. The tagline reads "BACKCOUNTRY TOUR
PLANNING".

A code is **look + colour + flake**. For example, `G3D` is graphite, sand,
and dendrite; `S10P` is signal, sun, and stellar plate.

| Look | |
|---|---|
| `G` Graphite | The original sticker: a graphite disc, with the flake and a thin ring in colour, a white name with a lime period, and a muted tagline |
| `S` Signal | The signal-flakes sticker: a colour disc inside a thick graphite border, with everything in graphite |

| # | Colour | | # | Colour |
|---|---|---|---|---|
| 1 | Lime `#d6f25c` | | 6 | Glacier `#9fdcec` |
| 2 | Sky `#5fb8e6` | | 7 | Mint `#7fd8b0` |
| 3 | Sand `#d9b37a` | | 8 | Lavender `#b9a8f2` |
| 4 | Rose `#e59a9a` | | 9 | Blaze `#ff8a3d` |
| 5 | Snow `#f4f6f7` | | 10 | Sun `#ffd447` |

Colours 1 to 4 are the forecast roses' problem colours; 5 to 10 are new.

| Letter | Flake |
|---|---|
| `C` | Classic |
| `V` | Double V |
| `D` | Dendrite |
| `H` | Hex core |
| `P` | Stellar plate |

## Rendering

```sh
mkdir -p /tmp/mega
python3 -I make_mega_sheet.py /tmp/mega
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new \
  --hide-scrollbars --window-size=3160,3440 \
  --screenshot=coldsmoke-stickers-mega-sheet.png file:///tmp/mega/mega-sheet.html
```

To export the ones you pick, pass their codes: `python3 -I make_mega_sheet.py
/tmp/mega G3D S1C` also writes `coldsmoke-sticker-G3D.svg` and a 2000 px
`G3D.html` page for each, to render as `../README.md` shows.
