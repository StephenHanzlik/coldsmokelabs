ALTER TABLE trips
    DROP CONSTRAINT IF EXISTS trips_treeline_band,
    DROP COLUMN IF EXISTS treeline_low_m,
    DROP COLUMN IF EXISTS treeline_high_m;
