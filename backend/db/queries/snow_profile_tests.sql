-- name: CreateSnowProfileTest :one
INSERT INTO snow_profile_tests (trip_id, observation_id, created_by, test_type, recorded_at, latitude, longitude, elevation_m, aspect, slope_angle_deg, results, notes)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
RETURNING *;

-- name: ListSnowProfileTestsByTrip :many
SELECT * FROM snow_profile_tests WHERE trip_id = $1 ORDER BY recorded_at ASC;

-- Edits keep the test's author, creation time, any observation it's tied to,
-- and its time when none is sent. Scoped to the trip, so a test ID from another trip matches nothing.
-- name: UpdateSnowProfileTest :one
UPDATE snow_profile_tests
SET test_type = $3, recorded_at = COALESCE(sqlc.narg(recorded_at), recorded_at), latitude = $4, longitude = $5, elevation_m = $6, aspect = $7, slope_angle_deg = $8, results = $9, notes = $10,
    updated_at = now()
WHERE id = $1 AND trip_id = $2
RETURNING *;

-- name: DeleteSnowProfileTest :execrows
DELETE FROM snow_profile_tests WHERE id = $1 AND trip_id = $2;
