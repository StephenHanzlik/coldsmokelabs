-- A trip's route maps, imported from GPX, KML, or GeoJSON files: the route
-- planned in a mapping tool (Plan) and the track recorded on the tour
-- (Debrief). The frontend parses each file and sends its lines and waypoints
-- as a GeoJSON FeatureCollection. At most one route of each kind per trip.
CREATE TYPE route_kind AS ENUM ('planned', 'recorded');

CREATE TABLE trip_routes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    trip_id UUID NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    kind route_kind NOT NULL,
    file_name TEXT NOT NULL,
    geojson JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (trip_id, kind)
);
