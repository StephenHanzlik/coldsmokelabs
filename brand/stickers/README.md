# ColdSmoke Labs snowflake stickers

Round stickers for laptops, bottles, and marketing: one colour edge to
edge, a thin graphite border, and in graphite inside it, a big, bold
version of the six-armed snowflake from the Conditions map's SNOTEL marker
filling most of the card, "ColdSmoke Labs" curved across the top, and
"Backcountry Tour Planner" curved around the bottom. There's no white
anywhere; the border is the die-cut edge.

| File | Colour |
|---|---|
| `coldsmoke-sticker-lime.*` | Signal lime `#d6f25c` |
| `coldsmoke-sticker-sky.*` | Problem sky `#5fb8e6` |
| `coldsmoke-sticker-sand.*` | Problem sand `#d9b37a` |
| `coldsmoke-sticker-rose.*` | Problem rose `#e59a9a` |
| `coldsmoke-stickers-sheet.png` | All four side by side, for a quick look |

The four colours are the forecast roses' problem colours, which the avatar
monograms use too, and the border, lettering, and flake are graphite `#1c1f22`,
as the avatars put a graphite letter on the same colours.

## Using them

- **PNG** (2000 × 2000 px, transparent outside the circle): 3.3 in across at
  600 dpi, or 6.7 in at 300 dpi. Most sticker printers take these as they
  are.
- **SVG** (vector, any size): the name is live text in the system sans
  (SF Pro on a Mac, Helvetica or Arial elsewhere). Before sending an SVG to
  a printer, open it in a vector editor and convert the text to outlines, so
  it prints in the font you see.

## Changing them

`make_stickers.py` writes the SVGs and an HTML page per sticker; the PNGs
were rendered from those pages with headless Chrome. Sizes, colours, and the
flake's weight are constants at the top of the script.

```sh
mkdir -p /tmp/stickers
python3 -I make_stickers.py . /tmp/stickers
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new \
  --hide-scrollbars --default-background-color=00000000 --window-size=2000,2000 \
  --screenshot=coldsmoke-sticker-lime.png file:///tmp/stickers/lime.html
```
