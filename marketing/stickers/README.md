# ColdSmoke Labs snowflake stickers

Round stickers for laptops, bottles, and marketing, in the landing page's
look: a graphite disc like the top bar and the hero card, a big snowflake
(the Conditions map's SNOTEL flake, scaled up) in full colour with a thin
ring to match, "ColdSmoke Labs" over the top in the hero headline's heavy,
tightly tracked white type with the wordmark's lime period, and
"BACKCOUNTRY TOUR PLANNER" around the bottom in spaced-out mono, like the
hero card's sheet line.

| File | Look |
|---|---|
| `coldsmoke-sticker-lime.*` | Graphite, lime flake and ring (`#d6f25c`) |
| `coldsmoke-sticker-sky.*` | Graphite, sky flake and ring (`#5fb8e6`) |
| `coldsmoke-sticker-sand.*` | Graphite, sand flake and ring (`#d9b37a`) |
| `coldsmoke-sticker-rose.*` | Graphite, rose flake and ring (`#e59a9a`) |
| `coldsmoke-sticker-signal.*` | Turned over: graphite on lime, like the Start a trip button |
| `coldsmoke-stickers-sheet.png` | All five side by side, for a quick look |

The flake colours are the forecast roses' problem colours, which the avatar
monograms use too; graphite is `#1c1f22`, and the tagline on graphite is the
overview's muted grey `#a9afb3`.

## Using them

- **PNG** (2000 × 2000 px, transparent outside the circle): 3.3 in across at
  600 dpi, or 6.7 in at 300 dpi. Most sticker printers take these as they
  are.
- **SVG** (vector, any size): the name and tagline are live text, in the
  system sans and mono (SF Pro and SF Mono on a Mac; Helvetica, Arial, and
  Menlo elsewhere). Before sending an SVG to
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
