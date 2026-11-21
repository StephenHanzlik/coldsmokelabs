ALTER TABLE trips DROP CONSTRAINT IF EXISTS trips_zone_needs_center;
ALTER TABLE trips DROP CONSTRAINT IF EXISTS trips_avalanche_zone_format;
ALTER TABLE trips DROP COLUMN IF EXISTS avalanche_zone;
