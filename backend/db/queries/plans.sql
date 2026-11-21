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

-- name: GetPlanSnapshot :one
SELECT * FROM plan_snapshots WHERE trip_id = $1;

-- Replaces the snapshot taken at a sign-off.
-- name: UpsertPlanSnapshot :exec
INSERT INTO plan_snapshots (trip_id, snapshot, taken_at)
VALUES (@trip_id, @snapshot, @taken_at)
ON CONFLICT (trip_id) DO UPDATE SET
    snapshot = EXCLUDED.snapshot,
    taken_at = EXCLUDED.taken_at;

-- Clears the sign-off, unlocking the plan. Answers no rows if it wasn't signed off.
-- name: ReopenPlan :one
UPDATE plans SET signed_off_at = NULL, updated_at = now()
WHERE trip_id = $1 AND signed_off_at IS NOT NULL
RETURNING *;

-- name: InsertPlanEvent :exec
INSERT INTO plan_events (trip_id, kind, note)
VALUES (@trip_id, @kind, @note);

-- name: ListPlanEvents :many
SELECT * FROM plan_events WHERE trip_id = $1 ORDER BY created_at, id;
