#!/bin/sh
# Renders reddit-post.png (2160 x 2700, Reddit's 4:5 at 2x) from
# source/reddit-post.html with headless Chrome. Run capture.mjs first to
# refresh the screenshots in source/.
#
#   sh marketing/reddit/make_image.sh
set -eu
here=$(cd "$(dirname "$0")" && pwd)
chrome="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
"$chrome" --headless=new --hide-scrollbars --force-device-scale-factor=2 \
  --window-size=1080,1350 --screenshot="$here/reddit-post.png" \
  "file://$here/source/reddit-post.html" 2>/dev/null
