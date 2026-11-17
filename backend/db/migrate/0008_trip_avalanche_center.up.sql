-- The avalanche center for a trip's area, by its id in
-- internal/httpapi/avalanche_centers.json (caic, nwac, ...). Null means none:
-- the planner chose N/A, or the trip predates this column. The backend checks
-- the id, and that the center covers the trip's state; the constraint here
-- only keeps it id-shaped, so a new center doesn't need a migration.
ALTER TABLE trips ADD COLUMN avalanche_center TEXT
    CONSTRAINT trips_avalanche_center_format CHECK (avalanche_center ~ '^[a-z]{2,12}$');
