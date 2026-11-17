-- Community: trips people have shared, and accounts marked as test data.
--
-- is_test marks seeded test accounts (backend/db/seed/test_data.sql), so they
-- can be labelled in the app and removed in one statement from any
-- environment. Nothing in the API sets it.
ALTER TABLE users ADD COLUMN is_test BOOLEAN NOT NULL DEFAULT false;

-- A trip shared to the Community tab. The route, field record, and reflection are
-- read live from their own tables; this row holds the summary the browser
-- assembled from the plan when the trip was shared (the plan form is still
-- saved in the browser, so the server can't build it). number gives each
-- share its code, C-0001 onward.
CREATE TABLE trip_shares (
    trip_id UUID PRIMARY KEY REFERENCES trips(id) ON DELETE CASCADE,
    number INT GENERATED ALWAYS AS IDENTITY UNIQUE,
    shared_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    zone TEXT NOT NULL DEFAULT '' CHECK (char_length(zone) <= 100),
    danger TEXT NOT NULL DEFAULT '' CHECK (char_length(danger) <= 60),
    party INT CHECK (party BETWEEN 1 AND 50),
    -- [{"type": "Wind slab", "cells": ["N:ALP", ...]}], as on the forecast roses
    problems JSONB NOT NULL DEFAULT '[]',
    excerpt TEXT NOT NULL DEFAULT '' CHECK (char_length(excerpt) <= 2000)
);
CREATE INDEX idx_trip_shares_shared_at ON trip_shares(shared_at DESC);
