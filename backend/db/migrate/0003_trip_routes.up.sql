-- A trip's route map, imported from a GPX, KML, or GeoJSON file drawn in a
-- mapping tool. The frontend parses the file and sends its line and waypoints
-- as a GeoJSON FeatureCollection. One route per trip for now.
CREATE TABLE trip_routes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    trip_id UUID NOT NULL UNIQUE REFERENCES trips(id) ON DELETE CASCADE,
    file_name TEXT NOT NULL,
    geojson JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
