-- name: GetRouteRunout :one
SELECT * FROM route_runouts WHERE trip_id = $1;

-- Starts a run, replacing the trip's last one.
-- name: StartRouteRunout :one
INSERT INTO route_runouts (trip_id, input_hash, model, status, started_at)
VALUES (@trip_id, @input_hash, sqlc.narg('model'), 'pending', now())
ON CONFLICT (trip_id) DO UPDATE SET
    input_hash = EXCLUDED.input_hash,
    model = EXCLUDED.model,
    status = 'pending',
    result = NULL,
    error = NULL,
    started_at = EXCLUDED.started_at,
    finished_at = NULL,
    updated_at = now()
RETURNING *;

-- Records a run's outcome, unless a later run has replaced it (the hash
-- and start time no longer match).
-- name: FinishRouteRunout :execrows
UPDATE route_runouts SET
    status = @status,
    result = @result,
    error = @error,
    finished_at = now(),
    updated_at = now()
WHERE trip_id = @trip_id AND input_hash = @input_hash AND started_at = @started_at AND status = 'pending';
