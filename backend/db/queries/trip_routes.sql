-- name: GetTripRoute :one
SELECT * FROM trip_routes WHERE trip_id = $1;

-- name: UpsertTripRoute :one
INSERT INTO trip_routes (trip_id, file_name, geojson)
VALUES ($1, $2, $3)
ON CONFLICT (trip_id) DO UPDATE SET
    file_name = EXCLUDED.file_name,
    geojson = EXCLUDED.geojson,
    updated_at = now()
RETURNING *;

-- name: DeleteTripRoute :exec
DELETE FROM trip_routes WHERE trip_id = $1;
