# ColdSmoke Labs flyers

Two one-page flyers in the landing page's look, US Letter (8.5 × 11 in),
each ending with a QR code to coldsmokelabs.io.

| File | What's on it |
|---|---|
| `map-flyer.pdf` | The landing page's pine-tree photo and headline ("Do the thinking before the skin track."), the Red Lady Bowl trip map card with its decision point, and "Plan. Tour. Reflect." beside the QR code |
| `phases-flyer.pdf` | "Plan. Tour. Reflect." with a screenshot for each phase: a wind slab placed on Plan's aspect and elevation rose, a snow profile from Tour, and the Red Lady Bowl trip map for Reflect |

## Printing

- The backgrounds run to the edge. A home printer leaves a white margin, so
  print with Fit to page; a print shop can trim them edge to edge.
- Text, the mark, and the QR code are vector. The screenshots are 300 dpi or
  more at their printed size.
- Check a flyer in Preview, not only in Chrome. Chrome writes blurred shadows
  and see-through layers into a PDF as image patches, and Preview (and
  anything printed from it) draws those as grey boxes. That's why no card
  has a shadow, and why the map flyer's photo and its fades are flattened
  into one image, `source/map-flyer-background.jpg`.

## What's in the pictures

- The screenshots are the app's mock-mode sample data, not anyone's trip:
  the Berthoud Pass sample trip's Conditions section for the rose (taken in
  a 1190 px window, where the rose isn't dwarfed by the form fields) and the
  Loveland Pass sample trip's snow profile.
- The Red Lady Bowl map is the landing page's
  (`marketing/web/source/reflect-map.jpg`): a real recorded track over a
  made-up plan.
- The fine print carries the copyright line from `frontend/src/api/legal.ts`,
  the map credits (OpenFreeMap and OpenStreetMap), the photo credit, and the
  landing page's note that this is an independent tool and not a forecast.
  The copyright line is typed into each page, so update it when the year
  turns or `legal.ts` changes.

## Changing them

`source/` holds a page per flyer (`map-flyer.html` and `phases-flyer.html`),
their shared `base.css`, the two screenshots, and
`map-flyer-background.html`, the page `map-flyer-background.jpg` is rendered
from. The mark, the QR code, and the fine print are inline in each page.
Open a page in Chrome to see the sheet.

`make_flyers.sh` rebuilds both PDFs with headless Chrome. It's macOS only,
since it uses `sips` for the background JPEG, which it re-renders first from
`marketing/web/source/hero-pine-trees.jpg`.

```sh
sh marketing/flyers/make_flyers.sh
OUT=/tmp/flyers sh marketing/flyers/make_flyers.sh   # write the PDFs elsewhere
```
