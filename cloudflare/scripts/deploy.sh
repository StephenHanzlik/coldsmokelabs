#!/usr/bin/env bash
# Deploys one environment: applies backend/db/migrate to its database, builds
# the frontend, and runs wrangler deploy. `npm run deploy` (production) and
# `npm run deploy:innovate` run it.
#
#   production  coldsmokelabs.io           NEON_DATABASE_URL
#   innovate    innovate.coldsmokelabs.io  INNOVATE_DATABASE_URL
#
# Migrations go in before the backend that needs them, so a deploy never
# runs new code on an old schema. If a migration fails, nothing is deployed
# and the old backend keeps serving. That makes every migration run, for a
# minute or so, under the old backend too, so keep them additive: new tables,
# nullable columns, and constraints the existing rows pass. sqlc lists its
# columns, so the old backend ignores new ones.
#
# Each deploy must come from origin/main with a clean tree, so both databases
# only ever see migrations that are on main, in main's order. Innovate takes
# a change first; production follows once it works there. ALLOW_BRANCH=1
# lets Innovate deploy another commit, for a branch with no migrations.
#
# Needs golang-migrate (brew install golang-migrate). Nothing here ever
# prints a connection string, even inside an error.
set -euo pipefail

env=${1:-}
case "$env" in
production) url_var=NEON_DATABASE_URL wrangler_env='' ;;
innovate) url_var=INNOVATE_DATABASE_URL wrangler_env=innovate ;;
*)
	echo "usage: scripts/deploy.sh production|innovate" >&2
	exit 1
	;;
esac

here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"

command -v migrate >/dev/null || { echo "deploy: golang-migrate isn't installed (brew install golang-migrate)" >&2; exit 1; }
url=${!url_var:-}
[ -n "$url" ] || { echo "deploy: $url_var isn't set, so $env can't be migrated. Nothing was deployed." >&2; exit 1; }

# The commit must be origin/main's, unless Innovate is told otherwise.
git -C "$root" fetch -q origin main
head=$(git -C "$root" rev-parse HEAD)
main=$(git -C "$root" rev-parse origin/main)
if [ -n "$(git -C "$root" status --porcelain)" ] || [ "$head" != "$main" ]; then
	if [ "$env" = innovate ] && [ "${ALLOW_BRANCH:-}" = 1 ]; then
		if ! git -C "$root" diff --quiet "$main" HEAD -- backend/db/migrate; then
			echo "deploy: this commit changes backend/db/migrate. Merge it to main before it reaches a database." >&2
			exit 1
		fi
		echo "deploy: deploying $(git -C "$root" rev-parse --short HEAD), not origin/main (ALLOW_BRANCH=1)."
	else
		echo "deploy: check out origin/main ($(git -C "$root" rev-parse --short origin/main)) with a clean tree first." >&2
		exit 1
	fi
fi

hide() { sed -E 's#postgres(ql)?://[^[:space:]]+#<database>#g'; }
echo "deploy: migrating $env"
migrate -path "$root/backend/db/migrate" -database "$url" up 2>&1 | hide
echo "deploy: $env's database is at version $(migrate -path "$root/backend/db/migrate" -database "$url" version 2>&1 | hide)"

echo "deploy: building the frontend"
npm --prefix "$root/frontend" run build

echo "deploy: deploying $env"
cd "$here/.."
npx wrangler deploy --env="$wrangler_env"

# A deploy that changes the backend image replaces its container. If a
# migration went in with no backend change, restart the container by hand
# (redeploy after any backend change), since its pooled connections keep
# statements prepared against the old tables.
