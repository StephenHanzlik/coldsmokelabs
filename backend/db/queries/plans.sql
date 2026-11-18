-- name: GetPlanByTrip :one
SELECT * FROM plans WHERE trip_id = $1;

-- Saves the browser's Plan draft, creating the plan row if needed. A save
-- older than the stored one is ignored (it came from a browser that hadn't
-- synced yet), so the latest edit always wins.
-- name: UpsertPlanDraft :one
INSERT INTO plans (trip_id, draft, draft_saved_at, signed_off_at)
VALUES (@trip_id, @draft, @draft_saved_at, @signed_off_at)
ON CONFLICT (trip_id) DO UPDATE SET
    draft = EXCLUDED.draft,
    draft_saved_at = EXCLUDED.draft_saved_at,
    signed_off_at = EXCLUDED.signed_off_at,
    updated_at = now()
WHERE plans.draft_saved_at <= EXCLUDED.draft_saved_at
RETURNING *;
