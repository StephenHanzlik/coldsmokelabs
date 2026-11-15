-- Routes drawn in a mapping tool often have no elevations. The browser fills
-- them in from the terrain tiles before saving; a line that still arrives
-- without them is filled in by the backend after the save, and this tracks
-- that. Null: the route arrived with elevations, so nothing was needed.
ALTER TABLE trip_routes
    ADD COLUMN elevation_lookup TEXT
        CHECK (elevation_lookup IN ('pending', 'done', 'failed'));
