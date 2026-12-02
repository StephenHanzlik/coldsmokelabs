# Reddit launch image

`reddit-post.png` is the image for the r/backcountry launch post: 2160 ×
2700, Reddit's 4:5 portrait at 2x, in graphite, lime, and paper. It shows
Red Lady Bowl's trip map up close (the GPS track over the planned route,
from the summit to TEST-01, every pin's label in full, no slope shading),
then one card each for Plan (the problem roses, avalanche center, danger,
and party), Tour (a snow profile and the ECT), and Reflect (the decision
points and the lesson learned).

## What's in it

Everything comes from the demo's sample data, with edits for a stable day
that `capture.mjs` makes in the capture browser's copy of the demo. The
repo's demo data is unchanged.

- Red Lady Bowl's TEST-01 reads `ECTN 22 down 35 cm` (`ECT_RESULT`).
- The demo's one snow profile (on the Loveland Pass trip) gets simple,
  well-bonded layers with no layer of concern (`STABLE_LAYERS`). The image
  doesn't name the trip.
- OBS-01 reads "Wind loading in bowl" (`OBS_NOTES`), and AREA-01
  "Wind-loaded upper bowl" (`AREA_TITLE`).
- CHK-01 moves to where the GPS track crosses 11,300 ft on its northern
  line, as "Regroup after skiing one at a time" (`CHECK_IN`).

The date (Mar 10, 2025), the Reflect card's text, and the Plan card's
figures are written into `source/reddit-post.html`, not read from the demo.
The fine print says the trip is a sample, gives the map credits, and repeats
the landing page's not-a-forecast note.

## Rebuilding it

1. Serve the frontend in mock mode:
   `(cd frontend && VITE_MOCK_API=1 npx vite --port 5190 --strictPort)`.
2. Capture the screenshots into `source/`:
   `BASE=http://localhost:5190 node marketing/reddit/capture.mjs`.
   It drives headless Chrome over the DevTools protocol with Node's own
   WebSocket, so it needs Node 22 or later and no npm packages. It makes
   the Reflect map twice the image's size before it loads (so it fits the
   route one zoom level closer), shows the pin labels in full at 16 px, and
   saves only the part of the map the image uses (`MAP_PART`).
3. Render the image: `sh marketing/reddit/make_image.sh`.

The layout is `source/reddit-post.html`, with the site's tokens and the map
key in `source/base.css`; open it in Chrome to see it. Its crops are tuned
to the screenshots' sizes, so a change to the app's layout may need them
moved.
