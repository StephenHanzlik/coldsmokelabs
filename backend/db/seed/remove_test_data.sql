-- Removes every test account (users.is_test) and everything they made. Every
-- reference to users cascades, so this takes their trips (with plans, routes,
-- field records, reflections, and shares), their entries and memberships on
-- anyone else's trips, their sessions, and their avatars. Real accounts and
-- their trips are never touched.
--   make test-data-remove          (local Docker database)
--   make db-unseed DB_URL=…        (staging or production)
DELETE FROM users WHERE is_test;
