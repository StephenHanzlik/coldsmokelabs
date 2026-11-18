-- Our own copy of NRCS SNOTEL, kept by the backend's sync job
-- (internal/snotel/sync.go) when SNOTEL_SYNC_ENABLED is on, so the Conditions
-- page reads stations from here instead of asking AWDB for every view.
-- Numbered 0014 to leave 0013 to the email sign-up branch.

-- Every SNOTEL station AWDB lists as active. A station that drops off the
-- list keeps its row (and readings) but stops showing once last_seen_at goes
-- a week old.
CREATE TABLE snotel_stations (
    triplet TEXT PRIMARY KEY,            -- "335:CO:SNTL"
    station_id TEXT NOT NULL,
    name TEXT NOT NULL,
    state TEXT NOT NULL,
    elevation_ft DOUBLE PRECISION,
    latitude DOUBLE PRECISION NOT NULL,
    longitude DOUBLE PRECISION NOT NULL,
    -- Hours from UTC, standard time all year: AWDB's hourly dates are in it.
    data_time_zone DOUBLE PRECISION,
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- One station's hourly values, as AWDB reports them (inches and °F). Any can
-- be null: sensors fail, and some sites don't measure depth. Kept for 30 days.
CREATE TABLE snotel_readings (
    triplet TEXT NOT NULL REFERENCES snotel_stations(triplet) ON DELETE CASCADE,
    observed_at TIMESTAMPTZ NOT NULL,
    swe_in DOUBLE PRECISION,             -- WTEQ
    snow_depth_in DOUBLE PRECISION,      -- SNWD
    air_temp_f DOUBLE PRECISION,         -- TOBS
    precip_in DOUBLE PRECISION,          -- PREC, accumulated over the water year
    PRIMARY KEY (triplet, observed_at)
);
CREATE INDEX idx_snotel_readings_observed_at ON snotel_readings(observed_at);

-- Each run of the sync job. At most one runs at a time (the partial unique
-- index), and the latest finished one sets when the next is due.
CREATE TABLE snotel_sync_runs (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    finished_at TIMESTAMPTZ,
    status TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'done', 'failed')),
    stations_refreshed BOOLEAN NOT NULL DEFAULT false,
    stations INT,
    readings INT,
    error TEXT
);
CREATE UNIQUE INDEX idx_snotel_sync_runs_one_running ON snotel_sync_runs((true)) WHERE status = 'running';
CREATE INDEX idx_snotel_sync_runs_started_at ON snotel_sync_runs(started_at DESC);
