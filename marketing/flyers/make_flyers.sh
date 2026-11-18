#!/bin/sh
# Rebuilds map-flyer.pdf and phases-flyer.pdf from source/ with headless
# Chrome. macOS only (sips makes the background JPEG). Writes next to this
# script, or into $OUT if it's set.
#
#   sh marketing/flyers/make_flyers.sh
set -eu

here=$(cd "$(dirname "$0")" && pwd)
src="$here/source"
out="${OUT:-$here}"
chrome="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

# The map flyer's background: the photo, its darkened top, and its fade into
# the page, flattened to one 300 dpi image (8.5 x 11 in at 2550 x 3300 px).
# A PDF that keeps them as see-through layers shows a grey box in Preview.
"$chrome" --headless=new --hide-scrollbars --force-device-scale-factor=3.125 \
  --window-size=816,1056 --screenshot="$tmp/background.png" \
  "file://$src/map-flyer-background.html"
sips -s format jpeg -s formatOptions 92 "$tmp/background.png" --out "$src/map-flyer-background.jpg" >/dev/null

for f in map-flyer phases-flyer; do
  "$chrome" --headless=new --no-pdf-header-footer --print-to-pdf="$out/$f.pdf" \
    "file://$src/$f.html"
done
