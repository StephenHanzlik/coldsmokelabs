-- The forecast zone a trip is in, within its avalanche center (the zone's
-- id from the center's feed). Optional: the Conditions ratings need it, and
-- a trip without one is asked for it. Needs a center; the backend checks
-- the id against the center's zones only as far as its shape.
ALTER TABLE trips ADD COLUMN avalanche_zone TEXT;
ALTER TABLE trips ADD CONSTRAINT trips_avalanche_zone_format
    CHECK (avalanche_zone ~ '^[A-Za-z0-9_-]{1,64}$');
ALTER TABLE trips ADD CONSTRAINT trips_zone_needs_center
    CHECK (avalanche_zone IS NULL OR avalanche_center IS NOT NULL);
