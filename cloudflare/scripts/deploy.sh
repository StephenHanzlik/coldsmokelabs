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
# Workers Builds (WORKERS_CI=1) deploys Innovate on every merge to main: the
# coldsmokelabs-innovate Worker is connected to the repository with root
# directory cloudflare and deploy command `npm run deploy:innovate`, and
# INNOVATE_DATABASE_URL as a build secret. On Builds the script deploys only
# Innovate and only from main, so production stays a deploy by hand from
# this machine (its Worker must have no Builds connection).
#
# Needs golang-migrate (brew install golang-migrate); on Builds, which has
# none, it downloads a pinned release and checks its checksum. Nothing here
# ever prints a connection string, even inside an error.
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
ci=${WORKERS_CI:-}

url=${!url_var:-}
[ -n "$url" ] || { echo "deploy: $url_var isn't set, so $env can't be migrated. Nothing was deployed." >&2; exit 1; }

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

if [ "$ci" = 1 ]; then
	# Builds checks out the pushed commit, so the branch it names stands in
	# for the origin/main check below.
	if [ "$env" != innovate ]; then
		echo "deploy: Workers Builds deploys only Innovate. Deploy production by hand. Nothing was deployed." >&2
		exit 1
	fi
	if [ "${WORKERS_CI_BRANCH:-}" != main ]; then
		echo "deploy: branch ${WORKERS_CI_BRANCH:-unknown}, not main. Nothing was deployed." >&2
		exit 1
	fi
	if ! command -v migrate >/dev/null; then
		# golang-migrate, checked against the release's sha256sum.txt.
		version=v4.17.1
		case "$(uname -s)-$(uname -m)" in
		Linux-x86_64) asset=migrate.linux-amd64.tar.gz sum=ddb3fe2c5f7a3a87b0fbcd451f56b5630208dc0a897ea3c73b2084431f166112 ;;
		Linux-aarch64) asset=migrate.linux-arm64.tar.gz sum=a8dea925d9a59361a63062a3220885cf91b9a9c9dff5b14073bd7d49985c2a43 ;;
		*)
			echo "deploy: no golang-migrate build for $(uname -s)-$(uname -m)." >&2
			exit 1
			;;
		esac
		curl -fsSL -o "$tmp/$asset" "https://github.com/golang-migrate/migrate/releases/download/$version/$asset"
		echo "$sum  $tmp/$asset" | sha256sum -c --quiet -
		tar -xzf "$tmp/$asset" -C "$tmp" migrate
		PATH="$tmp:$PATH"
	fi
	echo "deploy: Workers Builds, ${WORKERS_CI_COMMIT_SHA:-this commit} on main"
fi

command -v migrate >/dev/null || { echo "deploy: golang-migrate isn't installed (brew install golang-migrate)" >&2; exit 1; }

# The commit must be origin/main's, unless Innovate is told otherwise.
if [ "$ci" != 1 ]; then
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
fi

# The Worker is bundled from cloudflare/node_modules, so a hand deploy
# installs exactly the lockfile first. A checkout's own copy can lag the
# lockfile by months: one with @cloudflare/containers 0.0.13 (no outbound
# interception) once shipped a Worker whose backend couldn't reach Flow-Py
# ("lookup flowpy.internal: no such host"). Builds installs it fresh itself.
# This runs before the migrations, so a failed install deploys nothing.
if [ "$ci" != 1 ]; then
	echo "deploy: installing cloudflare/'s packages from the lockfile"
	npm --prefix "$here/.." ci --no-audit --no-fund
fi

hide() { sed -E 's#postgres(ql)?://[^[:space:]]+#<database>#g'; }
echo "deploy: migrating $env"
migrate -path "$root/backend/db/migrate" -database "$url" up 2>&1 | hide
echo "deploy: $env's database is at version $(migrate -path "$root/backend/db/migrate" -database "$url" version 2>&1 | hide)"

echo "deploy: building the frontend"
# Builds installs only cloudflare/'s packages, the root directory's.
if [ "$ci" = 1 ]; then npm --prefix "$root/frontend" ci; fi
npm --prefix "$root/frontend" run build

echo "deploy: deploying $env"
cd "$here/.."
npx wrangler deploy --env="$wrangler_env"

# A deploy that changes the backend image replaces its container. If a
# migration went in with no backend change, restart the container by hand
# (redeploy after any backend change), since its pooled connections keep
# statements prepared against the old tables.
