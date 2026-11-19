-- name: CreateObservation :one
INSERT INTO observations (trip_id, created_by, observation_type, observed_at, latitude, longitude, elevation_m, notes, data)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
RETURNING *;

-- name: ListObservationsByTrip :many
SELECT * FROM observations WHERE trip_id = $1 ORDER BY observed_at ASC;

-- name: GetObservation :one
SELECT * FROM observations WHERE id = $1;

-- Edits keep the entry's author and creation time, and its time when none is
-- sent. Scoped to the trip, so an entry ID from another trip matches nothing.
-- name: UpdateObservation :one
UPDATE observations
SET observation_type = $3, observed_at = COALESCE(sqlc.narg(observed_at), observed_at), latitude = $4, longitude = $5, elevation_m = $6, notes = $7, data = $8,
    updated_at = now()
WHERE id = $1 AND trip_id = $2
RETURNING *;

-- name: DeleteObservation :execrows
DELETE FROM observations WHERE id = $1 AND trip_id = $2;
