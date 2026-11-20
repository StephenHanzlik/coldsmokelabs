-- The avalanche paths over a trip's planned route, from the Flow-Py service
-- (flowpy-service/). One row per trip: its latest run.
--
-- input_hash is the SHA-256 of what the run was asked: the route's lines,
-- the release areas and alpha angles made from the plan's avalanche
-- problems, and the model's version (internal/runout). A request that
-- matches a finished run is answered from it. result is the service's
-- answer, kept whole. The plan's terrain exposure isn't part of the hash:
-- its rules are applied each time the result is read, so changing it needs
-- no new run.
--
-- status is 'pending' while the run is out, then 'done' with a result or
-- 'failed' with an error: 'too_large' (the route and its margin cover too
-- much ground), 'no_elevation_data' (outside the elevation data), or
-- 'failed' (anything else).
CREATE TABLE route_runouts (
    trip_id UUID PRIMARY KEY REFERENCES trips(id) ON DELETE CASCADE,
    input_hash TEXT NOT NULL
        CONSTRAINT route_runouts_input_hash_sha256 CHECK (input_hash ~ '^[0-9a-f]{64}$'),
    status TEXT NOT NULL
        CONSTRAINT route_runouts_status CHECK (status IN ('pending', 'done', 'failed')),
    result JSONB
        CONSTRAINT route_runouts_result_object CHECK (jsonb_typeof(result) = 'object'),
    error TEXT
        CONSTRAINT route_runouts_error CHECK (error IN ('too_large', 'no_elevation_data', 'failed')),
    started_at TIMESTAMPTZ NOT NULL,
    finished_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT route_runouts_done_has_result CHECK ((status = 'done') = (result IS NOT NULL)),
    CONSTRAINT route_runouts_failed_has_error CHECK ((status = 'failed') = (error IS NOT NULL))
);
