-- The Plan form as the browser edits it, saved with the trip. The form's
-- fields haven't been mapped onto plans' own columns yet, so the whole draft
-- is kept as one JSON document (frontend/src/api/planForm.ts, PlanningForm).
-- The browser keeps a copy and syncs it: whichever was saved later wins.
-- signed_off_at already exists and records the sign-off.
ALTER TABLE plans
    ADD COLUMN draft JSONB,
    ADD COLUMN draft_saved_at TIMESTAMPTZ;
