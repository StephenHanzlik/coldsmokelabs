-- Removes every test account (users.is_test) and everything they made:
-- their trips (with plans, routes, field records, reflections, and shares),
-- sessions, and avatars. Real accounts and their trips are never touched.
--   make test-data-remove                                  (local Docker database)
--   make db-unseed DB_URL=…                                (staging or production)
BEGIN;
DELETE FROM trips WHERE owner_id IN (SELECT id FROM users WHERE is_test);
DELETE FROM users WHERE is_test;
COMMIT;
