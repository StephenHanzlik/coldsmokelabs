-- Shared, submitted trips, newest share first; only one author's when
-- author is set. Plans and trips still in Tour stay private even if shared.
-- name: ListSharedTrips :many
SELECT t.id, t.title, t.state, t.state_other, t.avalanche_center, t.status, t.start_date, t.start_time, t.end_date,
       s.number, s.shared_at, s.zone, s.danger, s.party, s.problems, s.excerpt,
       u.id AS author_id, u.username AS author_username, u.is_test AS author_is_test,
       a.updated_at AS author_avatar_updated_at
FROM trip_shares s
JOIN trips t ON t.id = s.trip_id
JOIN users u ON u.id = t.owner_id
LEFT JOIN user_avatars a ON a.user_id = u.id
WHERE t.status = 'submitted'
  AND (sqlc.narg(author)::text IS NULL OR u.username = sqlc.narg(author))
ORDER BY s.shared_at DESC, s.number DESC
LIMIT 200;

-- name: ListRoutesForTrips :many
SELECT * FROM trip_routes WHERE trip_id = ANY(@trip_ids::uuid[]);

-- name: ListObservationsForTrips :many
SELECT * FROM observations WHERE trip_id = ANY(@trip_ids::uuid[]) ORDER BY observed_at;

-- name: ListSnowTestsForTrips :many
SELECT * FROM snow_profile_tests WHERE trip_id = ANY(@trip_ids::uuid[]) ORDER BY recorded_at;

-- What anyone signed in can see about a user: never the email.
-- name: GetPublicProfile :one
SELECT u.id, u.username, u.city, u.state, u.created_at, u.is_test,
       a.updated_at AS avatar_updated_at,
       (SELECT count(*) FROM trip_shares s JOIN trips t ON t.id = s.trip_id
        WHERE t.owner_id = u.id AND t.status = 'submitted') AS shared_trips
FROM users u
LEFT JOIN user_avatars a ON a.user_id = u.id
WHERE u.username = $1;

-- name: GetAvatarByUsername :one
SELECT a.* FROM user_avatars a JOIN users u ON u.id = a.user_id WHERE u.username = $1;
