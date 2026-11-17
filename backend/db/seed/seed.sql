-- Fixed-UUID demo user that owned every trip before accounts existed. It has
-- no password, so nobody can sign in as it; `make dev-claim-demo-trips`
-- moves its trips to an account you've created.
INSERT INTO users (id, email, username)
VALUES ('00000000-0000-0000-0000-000000000001', 'demo@coldsmokelabs.local', 'demo')
ON CONFLICT (id) DO NOTHING;
