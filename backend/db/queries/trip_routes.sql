-- name: GetTripRoute :one
SELECT * FROM trip_routes WHERE trip_id = $1 AND kind = $2;

-- name: UpsertTripRoute :one
INSERT INTO trip_routes (trip_id, kind, file_name, geojson, elevation_lookup)
VALUES ($1, $2, $3, $4, $5)
ON CONFLICT (trip_id, kind) DO UPDATE SET
    file_name = EXCLUDED.file_name,
    geojson = EXCLUDED.geojson,
    elevation_lookup = EXCLUDED.elevation_lookup,
    updated_at = now()
RETURNING *;

-- name: DeleteTripRoute :exec
DELETE FROM trip_routes WHERE trip_id = $1 AND kind = $2;

-- Finishes a background elevation lookup, but only if the route hasn't been
-- replaced since it started (updated_at still matches). Leaves updated_at
-- alone, so the frontend keeps the same map view.
-- name: FinishTripRouteElevationLookup :execrows
UPDATE trip_routes SET geojson = $3, elevation_lookup = $4
WHERE id = $1 AND updated_at = $2;
