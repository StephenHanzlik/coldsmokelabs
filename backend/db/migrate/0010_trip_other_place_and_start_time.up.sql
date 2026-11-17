-- A trip somewhere the State list doesn't offer (a state with no avalanche
-- center, a province, a country): the planner types it, it's stored here
-- instead of a state, and the trip has no avalanche center.
ALTER TABLE trips ADD COLUMN state_other TEXT
    CONSTRAINT trips_state_other_length CHECK (char_length(state_other) BETWEEN 1 AND 100);
ALTER TABLE trips ADD CONSTRAINT trips_one_place CHECK (state IS NULL OR state_other IS NULL);
ALTER TABLE trips ADD CONSTRAINT trips_other_has_no_center CHECK (state_other IS NULL OR avalanche_center IS NULL);

-- When the day starts, as local clock time ("06:30"), optional. Text rather
-- than TIME: it has no time zone either way, and text reaches the browser as
-- written. Each trip is one day, so end_date is no longer set or shown.
ALTER TABLE trips ADD COLUMN start_time TEXT
    CONSTRAINT trips_start_time_format CHECK (start_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');
