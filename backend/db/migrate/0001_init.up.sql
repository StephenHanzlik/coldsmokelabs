-- The whole schema, as of the clean start before launch (November 2026).
-- Earlier migrations were folded into this one when every database was
-- reset; later changes go in 0002 onward. sqlc reads this directory for its
-- types (sqlc.yaml), so there's no separate schema file to keep in sync.
--
-- A trip runs through Plan, Tour, and Reflect: a plan (the Plan form),
-- a field record (observations and snow profile tests), a reflection, the
-- route files, and, once it's submitted, an optional share to Community.
--
-- Conventions, so later tables fit in:
-- - Needs PostgreSQL 18 (uuidv7), as in production, Docker Compose, and the
--   Go tests. Row ids are UUIDv7: time-ordered, so new rows land at the end
--   of each index instead of all over it.
-- - Whatever a user made goes when the user does: every reference to users
--   is ON DELETE CASCADE, so deleting an account (DeleteUser) or the test
--   accounts (db/seed) is one DELETE FROM users.
-- - A trip's one-of-a-kind parts (plans, reflections, and trip_shares) are
--   keyed by trip_id.
-- - The constraints repeat the backend's own checks (internal/httpapi), so
--   a row that's in the database is one the API would have accepted. JSONB
--   columns hold the genuinely variable parts, with their top-level shape
--   checked here and the rest left to the code that reads them.
-- - The enums can gain values (ALTER TYPE ... ADD VALUE); taking one away
--   means a new type.

-- Plan, Tour, Reflect, and Submitted in the app; 'submitted' is where a trip ends.
CREATE TYPE trip_status AS ENUM ('plan', 'tour', 'reflect', 'submitted');
CREATE TYPE observation_type AS ENUM ('weather', 'terrain', 'avalanche', 'red_flag', 'general');
CREATE TYPE snow_test_type AS ENUM ('compression_test', 'extended_column_test', 'propagation_saw_test', 'pit_profile', 'other');
CREATE TYPE route_kind AS ENUM ('planned', 'recorded');

-- ---------------------------------------------------------------------------
-- Accounts

-- Emails and usernames are stored lowercased, so UNIQUE is case-insensitive.
-- The backend tells a taken email from a taken username by these two
-- constraints' names (internal/httpapi/auth.go). password_hash is an
-- Argon2id PHC string, never the password; null means the account can't
-- sign in with a password (the seeded community test accounts). state is
-- one of the 50, as on a trip.
CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT uuidv7(),
    email TEXT NOT NULL
        CONSTRAINT users_email_key UNIQUE
        CONSTRAINT users_email_lower CHECK (email = lower(email) AND char_length(email) <= 254),
    username TEXT NOT NULL
        CONSTRAINT users_username_key UNIQUE
        CONSTRAINT users_username_format CHECK (username ~ '^[a-z0-9][a-z0-9_-]{2,29}$'),
    password_hash TEXT,
    city TEXT CHECK (char_length(city) BETWEEN 1 AND 100),
    state TEXT
        CHECK (state IN (
            'AL','AK','AZ','AR','CA','CO','CT','DE','FL','GA',
            'HI','ID','IL','IN','IA','KS','KY','LA','ME','MD',
            'MA','MI','MN','MS','MO','MT','NE','NV','NH','NJ',
            'NM','NY','NC','ND','OH','OK','OR','PA','RI','SC',
            'SD','TN','TX','UT','VT','VA','WA','WV','WI','WY'
        )),
    -- A seeded test account (db/seed/test_data.sql), badged in the app and
    -- removable in one statement; never set by the API.
    is_test BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- A signed-in browser. The cookie holds a random token; only its SHA-256 is
-- stored, so a copy of this table can't be used to sign in as anyone.
CREATE TABLE sessions (
    token_hash BYTEA PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_sessions_user ON sessions(user_id);
CREATE INDEX idx_sessions_expires ON sessions(expires_at);

-- A one-time code emailed to an address, for creating an account (signup)
-- or resetting a password (password_reset). Only the SHA-256 of the code is
-- stored, and one code per address and purpose is live: asking again
-- replaces it. A sign-up row holds the account to create once the code is
-- entered (the password already Argon2id-hashed); no users row exists until
-- then. Keyed by address rather than user, so DeleteUser removes an
-- account's codes itself.
CREATE TABLE email_codes (
    purpose TEXT NOT NULL CHECK (purpose IN ('signup', 'password_reset')),
    email TEXT NOT NULL
        CHECK (email = lower(email) AND char_length(email) <= 254),
    code_hash BYTEA NOT NULL,
    username TEXT CHECK (username ~ '^[a-z0-9][a-z0-9_-]{2,29}$'),
    password_hash TEXT,
    -- Codes tried against this row, right or wrong.
    attempts INT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (purpose, email),
    CONSTRAINT email_codes_signup_account CHECK (
        (purpose = 'signup') = (username IS NOT NULL AND password_hash IS NOT NULL)
    )
);

-- A profile photo, cropped, resized, and re-encoded by the backend (which
-- also drops any EXIF data, GPS position included). Kept out of users so
-- profile reads stay small.
CREATE TABLE user_avatars (
    user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    content_type TEXT NOT NULL CHECK (content_type IN ('image/jpeg', 'image/png')),
    data BYTEA NOT NULL CHECK (octet_length(data) <= 2097152),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Trips

-- One trip is one day. Its place is either a state (and optionally one of
-- the avalanche centers covering it) or, for somewhere the State list
-- doesn't offer, a typed state_other with no center: exactly one of the two.
CREATE TABLE trips (
    id UUID PRIMARY KEY DEFAULT uuidv7(),
    owner_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL
        CONSTRAINT trips_title_length CHECK (char_length(title) BETWEEN 1 AND 120),
    status trip_status NOT NULL DEFAULT 'plan',
    state TEXT
        CHECK (state IN (
            'AL','AK','AZ','AR','CA','CO','CT','DE','FL','GA',
            'HI','ID','IL','IN','IA','KS','KY','LA','ME','MD',
            'MA','MI','MN','MS','MO','MT','NE','NV','NH','NJ',
            'NM','NY','NC','ND','OH','OK','OR','PA','RI','SC',
            'SD','TN','TX','UT','VT','VA','WA','WV','WI','WY'
        )),
    state_other TEXT
        CONSTRAINT trips_state_other_length CHECK (char_length(state_other) BETWEEN 1 AND 100),
    -- The center's id in internal/httpapi/avalanche_centers.json (caic,
    -- nwac, ...); null for none (the planner chose N/A). The backend checks
    -- the id and that the center covers the state; this only keeps it
    -- id-shaped, so a new center doesn't need a migration.
    avalanche_center TEXT
        CONSTRAINT trips_avalanche_center_format CHECK (avalanche_center ~ '^[a-z]{2,12}$'),
    start_date DATE,
    -- Local clock time the day starts ("06:30"), optional. Text rather than
    -- TIME: it has no time zone either way, and text reaches the browser as
    -- written.
    start_time TEXT
        CONSTRAINT trips_start_time_format CHECK (start_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT trips_one_place CHECK ((state IS NULL) <> (state_other IS NULL)),
    CONSTRAINT trips_other_has_no_center CHECK (state_other IS NULL OR avalanche_center IS NULL)
);
-- A user's trips, newest first (ListTripsForUser).
CREATE INDEX idx_trips_owner ON trips(owner_id, created_at DESC);

-- Someone other than the owner who can open the trip (requireTripAccess).
-- Nothing adds members through the API yet.
CREATE TABLE trip_members (
    trip_id UUID NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (trip_id, user_id)
);
CREATE INDEX idx_trip_members_user ON trip_members(user_id);

-- The Plan form as the browser edits it (frontend/src/api/planForm.ts,
-- PlanningForm), kept whole as one JSON object. The browser keeps its own
-- copy and syncs it: whichever was saved later (draft_saved_at) wins.
-- signed_off_at is when the plan was signed off, moving the trip to Tour.
CREATE TABLE plans (
    trip_id UUID PRIMARY KEY REFERENCES trips(id) ON DELETE CASCADE,
    draft JSONB NOT NULL
        CONSTRAINT plans_draft_object CHECK (jsonb_typeof(draft) = 'object'),
    draft_saved_at TIMESTAMPTZ NOT NULL,
    signed_off_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- A trip's route maps, from GPX, KML, or GeoJSON files or drawn in Plan: the
-- planned route and the recorded track, at most one of each. Stored as the
-- GeoJSON FeatureCollection the browser sends, which the backend checks
-- feature by feature (routes.go).
CREATE TABLE trip_routes (
    id UUID PRIMARY KEY DEFAULT uuidv7(),
    trip_id UUID NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    kind route_kind NOT NULL,
    file_name TEXT NOT NULL
        CONSTRAINT trip_routes_file_name_length CHECK (char_length(file_name) BETWEEN 1 AND 255),
    geojson JSONB NOT NULL
        CONSTRAINT trip_routes_geojson_collection CHECK (geojson ->> 'type' = 'FeatureCollection'),
    -- The server's elevation fill for a line saved without elevations (the
    -- browser normally fills them in first): 'pending', 'done', or 'failed';
    -- null when none was needed.
    elevation_lookup TEXT CHECK (elevation_lookup IN ('pending', 'done', 'failed')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (trip_id, kind)
);

-- ---------------------------------------------------------------------------
-- The field record (Tour)
--
-- An entry's place is an optional point, both coordinates or neither, and an
-- elevation in metres. Entries can be edited, so each keeps updated_at. The
-- (trip_id, time) indexes serve each trip's record in order; the created_by
-- indexes serve deleting an account.

CREATE TABLE observations (
    id UUID PRIMARY KEY DEFAULT uuidv7(),
    trip_id UUID NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    created_by UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    observation_type observation_type NOT NULL,
    observed_at TIMESTAMPTZ NOT NULL,
    latitude DOUBLE PRECISION CHECK (latitude BETWEEN -90 AND 90),
    longitude DOUBLE PRECISION CHECK (longitude BETWEEN -180 AND 180),
    elevation_m DOUBLE PRECISION CHECK (elevation_m BETWEEN -500 AND 9000),
    notes TEXT,
    -- The entry's own extras: a field note's kind, for one.
    data JSONB NOT NULL DEFAULT '{}'
        CONSTRAINT observations_data_object CHECK (jsonb_typeof(data) = 'object'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT observations_point CHECK ((latitude IS NULL) = (longitude IS NULL))
);
CREATE INDEX idx_observations_trip ON observations(trip_id, observed_at);
CREATE INDEX idx_observations_created_by ON observations(created_by);

-- A snow profile test, optionally tied to an observation on the same trip
-- (the backend checks that). results holds the test's own payload: a
-- result line, or a pit's layers.
CREATE TABLE snow_profile_tests (
    id UUID PRIMARY KEY DEFAULT uuidv7(),
    trip_id UUID NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    observation_id UUID REFERENCES observations(id) ON DELETE SET NULL,
    created_by UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    test_type snow_test_type NOT NULL,
    recorded_at TIMESTAMPTZ NOT NULL,
    latitude DOUBLE PRECISION CHECK (latitude BETWEEN -90 AND 90),
    longitude DOUBLE PRECISION CHECK (longitude BETWEEN -180 AND 180),
    elevation_m DOUBLE PRECISION CHECK (elevation_m BETWEEN -500 AND 9000),
    aspect TEXT CHECK (aspect IN ('N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW')),
    slope_angle_deg DOUBLE PRECISION CHECK (slope_angle_deg BETWEEN 0 AND 90),
    results JSONB NOT NULL DEFAULT '{}'
        CONSTRAINT snow_profile_tests_results_object CHECK (jsonb_typeof(results) = 'object'),
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT snow_profile_tests_point CHECK ((latitude IS NULL) = (longitude IS NULL))
);
CREATE INDEX idx_snow_tests_trip ON snow_profile_tests(trip_id, recorded_at);
CREATE INDEX idx_snow_tests_created_by ON snow_profile_tests(created_by);
-- For ON DELETE SET NULL when an observation goes; few tests have one.
CREATE INDEX idx_snow_tests_observation ON snow_profile_tests(observation_id) WHERE observation_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- Reflect and Community

-- decision_reflections: [{"id", "decision", "reflection", "entry_ids"}], the
-- entry ids pointing into the field record (frontend/src/api/types.ts).
CREATE TABLE reflections (
    trip_id UUID PRIMARY KEY REFERENCES trips(id) ON DELETE CASCADE,
    summary TEXT,
    decision_reflections JSONB NOT NULL DEFAULT '[]'
        CONSTRAINT reflections_decisions_array CHECK (jsonb_typeof(decision_reflections) = 'array'),
    lessons_learned TEXT,
    submitted_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- A submitted trip shared to Community. The route, field record, and
-- reflection are read live from their own tables; this row holds the summary
-- the browser assembled from the plan when it was shared (the plan form is a
-- JSON draft the server doesn't read). number gives each share its code,
-- C-0001 onward; making a trip private deletes the row.
CREATE TABLE trip_shares (
    trip_id UUID PRIMARY KEY REFERENCES trips(id) ON DELETE CASCADE,
    number INT NOT NULL GENERATED ALWAYS AS IDENTITY UNIQUE,
    shared_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    -- The day's forecast danger from Plan's Conditions section, 1 (Low) to 5
    -- (Extreme); null when the plan has none.
    danger_level SMALLINT CHECK (danger_level BETWEEN 1 AND 5),
    -- Party size only, never names.
    party INT CHECK (party BETWEEN 1 AND 50),
    -- [{"type": "Wind slab", "cells": ["N:ALP", ...]}], as on the forecast roses
    problems JSONB NOT NULL DEFAULT '[]'
        CONSTRAINT trip_shares_problems_array CHECK (jsonb_typeof(problems) = 'array'),
    excerpt TEXT NOT NULL DEFAULT '' CHECK (char_length(excerpt) <= 2000)
);
-- Community, newest share first (ListSharedTrips).
CREATE INDEX idx_trip_shares_shared_at ON trip_shares(shared_at DESC, number DESC);
