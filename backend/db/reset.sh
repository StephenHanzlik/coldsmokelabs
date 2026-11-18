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

: "${DB_URL:?set DB_URL to the database URL}"
here=$(cd "$(dirname "$0")" && pwd)

# The host only, never the user or password.
host=$(printf '%s' "$DB_URL" | sed -E 's#^[a-z]+://([^@/]*@)?([^:/?]+).*#\2#')
if [ "${CONFIRM:-}" != "$host" ]; then
	echo "This wipes every row in the database on $host." >&2
	echo "To go ahead, run it again with CONFIRM=$host" >&2
	exit 1
fi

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
