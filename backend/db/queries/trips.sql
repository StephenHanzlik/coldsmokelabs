-- name: CreateTrip :one
INSERT INTO trips (owner_id, title, state, state_other, start_date, start_time, avalanche_center)
VALUES ($1, $2, $3, $4, $5, $6, $7)
RETURNING *;

-- The trips a user can see: ones they own, and ones they're a member of.
-- name: ListTripsForUser :many
SELECT * FROM trips
WHERE owner_id = $1
   OR id IN (SELECT trip_id FROM trip_members WHERE user_id = $1)
ORDER BY created_at DESC;

-- name: GetTrip :one
SELECT * FROM trips WHERE id = $1;

-- One trip, only if the user owns it or is a member of it.
-- name: GetTripForUser :one
SELECT * FROM trips
WHERE id = @id
  AND (owner_id = @user_id
       OR EXISTS (SELECT 1 FROM trip_members m WHERE m.trip_id = @id AND m.user_id = @user_id));

-- A trip's details: everything New trip asks for. The status, owner, and
-- members change elsewhere.
-- name: UpdateTripDetails :one
UPDATE trips SET
    title = $2,
    state = $3,
    state_other = $4,
    start_date = $5,
    start_time = $6,
    avalanche_center = $7,
    updated_at = now()
WHERE id = $1
RETURNING *;

-- name: UpdateTripStatus :one
UPDATE trips SET status = $2, updated_at = now()
WHERE id = $1
RETURNING *;

-- Removing a trip takes its plan, members, field record, routes, and reflection
-- with it (ON DELETE CASCADE throughout the schema).
-- name: DeleteTrip :execrows
DELETE FROM trips WHERE id = $1;
