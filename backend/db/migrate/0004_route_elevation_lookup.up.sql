-- Routes drawn in a mapping tool often have no elevations. The backend looks
-- them up from USGS after the route is saved; this tracks that lookup.
-- Null: the file had elevations, or there was nothing to look up.
ALTER TABLE trip_routes
    ADD COLUMN elevation_lookup TEXT
        CHECK (elevation_lookup IN ('pending', 'done', 'failed'));
