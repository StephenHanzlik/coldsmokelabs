-- Moves the demo user's trips, and the entries on them, to the account with
-- :email. Run through psql with ON_ERROR_STOP, -v email=..., and -v demo=...
-- (see the Makefile's dev-claim-demo-trips). If no account has that email,
-- \gset fails ("no rows returned") and nothing changes.
BEGIN;
SELECT id AS new_owner FROM users WHERE email = lower(:'email') \gset
UPDATE observations SET created_by = :'new_owner'
    WHERE created_by = :'demo' AND trip_id IN (SELECT id FROM trips WHERE owner_id = :'demo');
UPDATE snow_profile_tests SET created_by = :'new_owner'
    WHERE created_by = :'demo' AND trip_id IN (SELECT id FROM trips WHERE owner_id = :'demo');
UPDATE trips SET owner_id = :'new_owner', updated_at = now() WHERE owner_id = :'demo';
COMMIT;
