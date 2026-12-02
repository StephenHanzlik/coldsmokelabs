# Marketing

Art for stickers, merch, and promotion. None of it ships with the app.

- `stickers/`: round ColdSmoke Labs stickers. The landing-page set
  (graphite discs with a full-colour flake) is at the top level, and the
  signal set (graphite on lime or white, in five flake designs) is in
  `stickers/signal-flakes/`, and the aspect-elevation rose stickers are in
  `stickers/rose/`. Each folder's README covers its files, colours,
  printing, and the script that makes them.
- `flyers/`: two printable Letter flyers, `map-flyer.pdf` and
  `phases-flyer.pdf`, with the pages and script that make them. The README
  covers printing and why nothing on them has a shadow.
- `web/`: the full-size sources for the landing page's images, and
  `make_web_images.mjs`, which writes the WebP versions the page serves, the
  link-preview card (`og-image.jpg`), and the favicons into
  `frontend/public/`. Unlike the rest of this folder, its output ships.
  Rerun it after changing a source or the mark.
- `reddit/`: the 4:5 image for the r/backcountry launch post, built from
  the demo's sample trips, with the capture script and the page that
  composes it.
