#!/bin/sh
# The two avalanche path services keep identical copies of the code that
# isn't the engine: the request, the filters, the release rules, and the
# paths (flowpy-service/app/pipeline.py). Fails if a copy differs. Run by
# `make check-shared`, `make flowpy-test`, and `make avaframe-test`.
set -eu
cd "$(dirname "$0")/.."

status=0
for f in app/dem.py app/model.py app/paths.py app/pipeline.py app/release.py app/route.py app/terrain.py \
  tests/conftest.py tests/test_dem.py tests/test_filters.py tests/test_terrain.py; do
  if ! cmp -s "flowpy-service/$f" "avaframework-service/$f"; then
    echo "flowpy-service/$f and avaframework-service/$f differ: copy the change to both" >&2
    status=1
  fi
done
exit $status
