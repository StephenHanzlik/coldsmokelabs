#!/bin/sh
# The avalanche path services keep identical copies of the code that isn't
# the engine: the request, the filters, the release rules, and the paths
# (flowpy-service/app/pipeline.py). Fails if a copy differs. Run by
# `make check-shared`, `make flowpy-test`, `make avaframe-test`, and
# `make com1dfa-test`.
#
# com1dfa-service/ shares the app files and the DEM and terrain tests, but
# not test_filters.py: those tests lean on the alpha angle's reach (at 40
# degrees nothing gets to the route), which com1DFA's simulated flow doesn't
# follow.
set -eu
cd "$(dirname "$0")/.."

APP="app/dem.py app/model.py app/paths.py app/pipeline.py app/release.py app/route.py app/terrain.py"
TESTS="tests/conftest.py tests/test_dem.py tests/test_terrain.py"

status=0
check() {
  for f in $3; do
    if ! cmp -s "$1/$f" "$2/$f"; then
      echo "$1/$f and $2/$f differ: copy the change to every service" >&2
      status=1
    fi
  done
}
check flowpy-service avaframework-service "$APP $TESTS tests/test_filters.py"
check flowpy-service com1dfa-service "$APP $TESTS"
exit $status
