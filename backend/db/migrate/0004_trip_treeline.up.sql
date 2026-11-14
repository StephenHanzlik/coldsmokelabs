-- The trip's near-treeline elevation band, in meters. Below the low edge is
-- below treeline; above the high edge is above treeline. Null means the trip
-- uses the frontend's rough default for its state.
ALTER TABLE trips
    ADD COLUMN treeline_low_m DOUBLE PRECISION,
    ADD COLUMN treeline_high_m DOUBLE PRECISION,
    ADD CONSTRAINT trips_treeline_band CHECK (
        (treeline_low_m IS NULL AND treeline_high_m IS NULL)
        OR (treeline_low_m IS NOT NULL AND treeline_high_m IS NOT NULL
            AND treeline_low_m >= 0 AND treeline_low_m < treeline_high_m)
    );
