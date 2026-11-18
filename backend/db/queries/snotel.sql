-- name: UpsertSnotelStation :batchexec
INSERT INTO snotel_stations (triplet, station_id, name, state, elevation_ft, latitude, longitude, data_time_zone, last_seen_at)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now())
ON CONFLICT (triplet) DO UPDATE SET
    station_id = EXCLUDED.station_id,
    name = EXCLUDED.name,
    state = EXCLUDED.state,
    elevation_ft = EXCLUDED.elevation_ft,
    latitude = EXCLUDED.latitude,
    longitude = EXCLUDED.longitude,
    data_time_zone = EXCLUDED.data_time_zone,
    last_seen_at = now();

-- Stations AWDB listed in the last week.
-- name: ListActiveSnotelStations :many
SELECT * FROM snotel_stations
WHERE last_seen_at > now() - interval '7 days'
ORDER BY triplet;

-- A missing value never replaces a stored one, so a partial answer from AWDB
-- can't blank an hour; and an unchanged hour isn't rewritten.
-- name: UpsertSnotelReading :batchexec
INSERT INTO snotel_readings (triplet, observed_at, swe_in, snow_depth_in, air_temp_f, precip_in)
VALUES ($1, $2, $3, $4, $5, $6)
ON CONFLICT (triplet, observed_at) DO UPDATE SET
    swe_in = coalesce(EXCLUDED.swe_in, snotel_readings.swe_in),
    snow_depth_in = coalesce(EXCLUDED.snow_depth_in, snotel_readings.snow_depth_in),
    air_temp_f = coalesce(EXCLUDED.air_temp_f, snotel_readings.air_temp_f),
    precip_in = coalesce(EXCLUDED.precip_in, snotel_readings.precip_in)
WHERE (snotel_readings.swe_in, snotel_readings.snow_depth_in, snotel_readings.air_temp_f, snotel_readings.precip_in)
    IS DISTINCT FROM (
        coalesce(EXCLUDED.swe_in, snotel_readings.swe_in),
        coalesce(EXCLUDED.snow_depth_in, snotel_readings.snow_depth_in),
        coalesce(EXCLUDED.air_temp_f, snotel_readings.air_temp_f),
        coalesce(EXCLUDED.precip_in, snotel_readings.precip_in));

-- name: ListSnotelReadingsSince :many
SELECT * FROM snotel_readings
WHERE triplet = ANY(@triplets::text[]) AND observed_at >= @since
ORDER BY triplet, observed_at;

-- name: DeleteSnotelReadingsBefore :execrows
DELETE FROM snotel_readings WHERE observed_at < $1;

-- A run left 'running' by a process that died (a container put to sleep
-- mid-run) is marked failed, so it doesn't block the next one forever.
-- name: AbandonStaleSnotelSyncRuns :exec
UPDATE snotel_sync_runs SET status = 'failed', finished_at = @now, error = 'abandoned'
WHERE status = 'running' AND started_at < @cutoff;

-- Claims the next run. Returns no row while another is running (the partial
-- unique index on status = 'running').
-- name: StartSnotelSyncRun :one
INSERT INTO snotel_sync_runs (started_at, stations_refreshed) VALUES ($1, $2)
ON CONFLICT DO NOTHING
RETURNING id;

-- name: FinishSnotelSyncRun :exec
UPDATE snotel_sync_runs
SET status = $2, finished_at = $3, stations = $4, readings = $5, error = $6
WHERE id = $1;

-- name: LatestSnotelSyncRun :one
SELECT * FROM snotel_sync_runs WHERE status <> 'running' ORDER BY started_at DESC, id DESC LIMIT 1;

-- name: LatestSuccessfulSnotelSyncRun :one
SELECT * FROM snotel_sync_runs WHERE status = 'done' ORDER BY started_at DESC, id DESC LIMIT 1;

-- name: LatestStationRefresh :one
SELECT * FROM snotel_sync_runs WHERE status = 'done' AND stations_refreshed ORDER BY started_at DESC, id DESC LIMIT 1;

-- name: DeleteSnotelSyncRunsBefore :exec
DELETE FROM snotel_sync_runs WHERE started_at < $1 AND status <> 'running';
