-- Current full schema snapshot, used by sqlc for type generation.
-- Must be kept in sync with db/migrate/*.up.sql (the source of truth applied to real databases).

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Plan, Tour, Reflect, and Submitted in the app; 'submitted' is where a trip ends.
CREATE TYPE trip_status AS ENUM ('plan', 'tour', 'reflect', 'submitted');
CREATE TYPE observation_type AS ENUM ('weather', 'terrain', 'avalanche', 'red_flag', 'general');
CREATE TYPE snow_test_type AS ENUM ('compression_test', 'extended_column_test', 'propagation_saw_test', 'pit_profile', 'other');
CREATE TYPE route_kind AS ENUM ('planned', 'recorded');

-- Emails and usernames are stored lowercased, so UNIQUE is case-insensitive.
-- password_hash is an Argon2id PHC string, never the password; null means the
-- user can't sign in (the seeded demo user).
CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email TEXT NOT NULL UNIQUE
        CONSTRAINT users_email_lower CHECK (email = lower(email) AND char_length(email) <= 254),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    username TEXT NOT NULL
        CONSTRAINT users_username_key UNIQUE
        CONSTRAINT users_username_format CHECK (username ~ '^[a-z0-9][a-z0-9_-]{2,29}$'),
    password_hash TEXT,
    city TEXT CHECK (char_length(city) BETWEEN 1 AND 100),
    state CHAR(2)
        CHECK (state IN (
            'AL','AK','AZ','AR','CA','CO','CT','DE','FL','GA',
            'HI','ID','IL','IN','IA','KS','KY','LA','ME','MD',
            'MA','MI','MN','MS','MO','MT','NE','NV','NH','NJ',
            'NM','NY','NC','ND','OH','OK','OR','PA','RI','SC',
            'SD','TN','TX','UT','VT','VA','WA','WV','WI','WY'
        )),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    -- Seeded test account (db/seed/test_data.sql); never set by the API.
    is_test BOOLEAN NOT NULL DEFAULT false
);

-- A signed-in browser. The cookie holds a random token; only its SHA-256 is
-- stored here.
CREATE TABLE sessions (
    token_hash BYTEA PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL
);

-- A profile photo, cropped, resized, and re-encoded (EXIF dropped) by the
-- backend before it's stored.
CREATE TABLE user_avatars (
    user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    content_type TEXT NOT NULL CHECK (content_type IN ('image/jpeg', 'image/png')),
    data BYTEA NOT NULL CHECK (octet_length(data) <= 2097152),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE trips (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID NOT NULL REFERENCES users(id),
    title TEXT NOT NULL,
    state CHAR(2)
        CHECK (state IN (
            'AL','AK','AZ','AR','CA','CO','CT','DE','FL','GA',
            'HI','ID','IL','IN','IA','KS','KY','LA','ME','MD',
            'MA','MI','MN','MS','MO','MT','NE','NV','NH','NJ',
            'NM','NY','NC','ND','OH','OK','OR','PA','RI','SC',
            'SD','TN','TX','UT','VT','VA','WA','WV','WI','WY'
        )),
    status trip_status NOT NULL DEFAULT 'plan',
    start_date DATE,
    end_date DATE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    -- The avalanche center for the trip's area (avalanche_centers.json
    -- in internal/httpapi); null for none. Added in 0008.
    avalanche_center TEXT
        CONSTRAINT trips_avalanche_center_format CHECK (avalanche_center ~ '^[a-z]{2,12}$'),
    -- Typed in place of a state when the planner chooses Other; such a trip
    -- has no avalanche center. Added in 0010.
    state_other TEXT
        CONSTRAINT trips_state_other_length CHECK (char_length(state_other) BETWEEN 1 AND 100),
    -- Local clock time the day starts ("06:30"), optional. Each trip is one
    -- day: end_date is no longer set or shown. Added in 0010.
    start_time TEXT
        CONSTRAINT trips_start_time_format CHECK (start_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
    CONSTRAINT trips_one_place CHECK (state IS NULL OR state_other IS NULL),
    CONSTRAINT trips_other_has_no_center CHECK (state_other IS NULL OR avalanche_center IS NULL)
);

CREATE TABLE trip_members (
    trip_id UUID NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id),
    role TEXT NOT NULL DEFAULT 'member',
    PRIMARY KEY (trip_id, user_id)
);

CREATE TABLE plans (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    trip_id UUID NOT NULL UNIQUE REFERENCES trips(id) ON DELETE CASCADE,
    objectives TEXT,
    route TEXT,
    avalanche_forecast JSONB NOT NULL DEFAULT '{}',
    weather_forecast JSONB NOT NULL DEFAULT '{}',
    hazards JSONB NOT NULL DEFAULT '[]',
    checklist JSONB NOT NULL DEFAULT '[]',
    signed_off_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    -- The Plan form as the browser edits it (planForm.ts), and when it was
    -- last saved; the browser syncs its own copy against this.
    draft JSONB,
    draft_saved_at TIMESTAMPTZ
);

CREATE TABLE observations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    trip_id UUID NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    created_by UUID NOT NULL REFERENCES users(id),
    observation_type observation_type NOT NULL,
    observed_at TIMESTAMPTZ NOT NULL,
    latitude DOUBLE PRECISION,
    longitude DOUBLE PRECISION,
    elevation_m DOUBLE PRECISION,
    notes TEXT,
    data JSONB NOT NULL DEFAULT '{}',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE snow_profile_tests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    trip_id UUID NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    observation_id UUID REFERENCES observations(id) ON DELETE SET NULL,
    created_by UUID NOT NULL REFERENCES users(id),
    test_type snow_test_type NOT NULL,
    recorded_at TIMESTAMPTZ NOT NULL,
    latitude DOUBLE PRECISION,
    longitude DOUBLE PRECISION,
    elevation_m DOUBLE PRECISION,
    aspect TEXT,
    slope_angle_deg DOUBLE PRECISION,
    results JSONB NOT NULL DEFAULT '{}',
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE reflections (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    trip_id UUID NOT NULL UNIQUE REFERENCES trips(id) ON DELETE CASCADE,
    summary TEXT,
    decision_reflections JSONB NOT NULL DEFAULT '[]',
    lessons_learned TEXT,
    submitted_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- A trip's route maps, imported from GPX, KML, or GeoJSON files: the planned
-- route (Plan) and the recorded track (Reflect), at most one of each. Stored
-- as the GeoJSON FeatureCollection the frontend parses from the file.
CREATE TABLE trip_routes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    trip_id UUID NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    kind route_kind NOT NULL,
    file_name TEXT NOT NULL,
    geojson JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    -- Server-side elevation fill for a line saved without elevations (the
    -- browser normally fills them in first): 'pending', 'done', or 'failed';
    -- null when none was needed.
    elevation_lookup TEXT CHECK (elevation_lookup IN ('pending', 'done', 'failed')),
    UNIQUE (trip_id, kind)
);

CREATE INDEX idx_trips_owner ON trips(owner_id);
CREATE INDEX idx_observations_trip ON observations(trip_id);
CREATE INDEX idx_snow_tests_trip ON snow_profile_tests(trip_id);
CREATE INDEX idx_sessions_user ON sessions(user_id);
CREATE INDEX idx_sessions_expires ON sessions(expires_at);

-- A trip shared to the Community tab: the summary the browser assembled from
-- the plan when it was shared. Route, field record, and reflection are read live.
CREATE TABLE trip_shares (
    trip_id UUID PRIMARY KEY REFERENCES trips(id) ON DELETE CASCADE,
    number INT GENERATED ALWAYS AS IDENTITY UNIQUE,
    shared_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    -- The forecast danger for the day as the planner recorded it in Plan 2.0,
    -- e.g. "3 · Considerable"; blank when the plan has none.
    danger TEXT NOT NULL DEFAULT '' CHECK (char_length(danger) <= 60),
    party INT CHECK (party BETWEEN 1 AND 50),
    problems JSONB NOT NULL DEFAULT '[]',
    excerpt TEXT NOT NULL DEFAULT '' CHECK (char_length(excerpt) <= 2000)
);
CREATE INDEX idx_trip_shares_shared_at ON trip_shares(shared_at DESC);

-- Our own copy of NRCS SNOTEL, kept by the sync job (internal/snotel/sync.go).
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
