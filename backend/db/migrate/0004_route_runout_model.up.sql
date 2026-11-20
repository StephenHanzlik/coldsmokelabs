-- The model settings a run was made with (internal/runout, Model), when an
-- account in RUNOUT_TUNERS sent its own from the app. NULL is the default
-- model. A stored run is judged stale against the plan under the model it
-- was run with, so a tuned run isn't stale only for being tuned.
ALTER TABLE route_runouts
    ADD COLUMN model JSONB
        CONSTRAINT route_runouts_model_object CHECK (jsonb_typeof(model) = 'object');
