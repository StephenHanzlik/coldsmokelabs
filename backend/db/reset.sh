#!/bin/sh
# Wipes a database and rebuilds it from db/migrate, optionally with the test
# data (db/seed/test_data.sql). Everything in its public schema goes: every
# account, trip, and session, and the migration history.
#
#   DB_URL=postgres://... CONFIRM=<the URL's host> SEED=1 backend/db/reset.sh
#
# CONFIRM must repeat the database's host, so a reset can't land on the
# wrong database by a stale variable. Run through `make db-reset`. Needs psql
# and golang-migrate (brew install libpq golang-migrate). Restart the backend
# afterwards: its pooled connections hold statements prepared against the
# old tables.
set -eu

here=$(cd "$(dirname "$0")" && pwd)

# Everything that could stop the rebuild is checked before anything is
# wiped, so a missing tool can't leave an empty database behind.
for tool in psql migrate; do
	command -v "$tool" >/dev/null 2>&1 || { echo "$tool is not installed (brew install libpq golang-migrate)" >&2; exit 1; }
done
[ -n "${DB_URL:-}" ] || { echo "set DB_URL to the database URL" >&2; exit 1; }
case "$DB_URL" in
	postgres://* | postgresql://*) ;;
	# Never echoed: a keyword=value string carries the password in the clear.
	*) echo "DB_URL must be a postgres:// URL" >&2; exit 1 ;;
esac
[ -f "$here/migrate/0001_init.up.sql" ] || { echo "no migrations in $here/migrate" >&2; exit 1; }

# The host only, never the user or password: the authority is everything up
# to the first / or ?, and the host follows its last @.
authority=${DB_URL#*://}
authority=${authority%%[/?]*}
host=${authority##*@}
case "$host" in
	\[*\]*) host="${host%%\]*}]" ;; # an IPv6 address, [::1]
	*) host=${host%%:*} ;;
esac
if [ -z "$host" ]; then
	echo "DB_URL has no host" >&2
	exit 1
fi
if [ "${CONFIRM:-}" != "$host" ]; then
	echo "This wipes every row in the database on $host." >&2
	echo "To go ahead, run it again with CONFIRM=$host" >&2
	exit 1
fi
psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -c 'SELECT 1' >/dev/null

echo "Wiping $host ..."
psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -c 'DROP SCHEMA public CASCADE; CREATE SCHEMA public;'

echo "Migrating ..."
migrate -path "$here/migrate" -database "$DB_URL" up

if [ -n "${SEED:-}" ]; then
	echo "Seeding the test data ..."
	psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -f "$here/seed/test_data.sql"
fi

migrate -path "$here/migrate" -database "$DB_URL" version
echo "Done. Restart the backend that uses this database."
