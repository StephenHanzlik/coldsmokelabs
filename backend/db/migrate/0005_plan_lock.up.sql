-- What the group read when it signed off a plan: the danger rating, the
-- center's ratings, and the route's weather, as the browser assembled them.
-- Written once per sign-off, then never fetched again, so the record shows
-- what the group saw. A new sign-off after a reopen replaces it.
CREATE TABLE plan_snapshots (
    trip_id UUID PRIMARY KEY REFERENCES trips(id) ON DELETE CASCADE,
    snapshot JSONB NOT NULL
        CONSTRAINT plan_snapshots_object CHECK (jsonb_typeof(snapshot) = 'object'),
    taken_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- A light log of the plan's sign-offs and reopenings, newest last. A
-- signed-off plan is locked; reopening it is the only way to change it.
CREATE TABLE plan_events (
    id UUID PRIMARY KEY DEFAULT uuidv7(),
    trip_id UUID NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    kind TEXT NOT NULL
        CONSTRAINT plan_events_kind CHECK (kind IN ('signed_off', 'reopened')),
    note TEXT NOT NULL DEFAULT ''
        CONSTRAINT plan_events_note_length CHECK (char_length(note) <= 500),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX plan_events_trip ON plan_events (trip_id, created_at);
