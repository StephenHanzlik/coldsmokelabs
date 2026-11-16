-- name: UpsertPlan :one
INSERT INTO plans (trip_id, objectives, route, avalanche_forecast, weather_forecast, hazards, checklist)
VALUES ($1, $2, $3, $4, $5, $6, $7)
ON CONFLICT (trip_id) DO UPDATE SET
    objectives = EXCLUDED.objectives,
    route = EXCLUDED.route,
    avalanche_forecast = EXCLUDED.avalanche_forecast,
    weather_forecast = EXCLUDED.weather_forecast,
    hazards = EXCLUDED.hazards,
    checklist = EXCLUDED.checklist,
    updated_at = now()
RETURNING *;

-- name: GetPlanByTrip :one
SELECT * FROM plans WHERE trip_id = $1;

-- name: SignOffPlan :one
UPDATE plans SET signed_off_at = now()
WHERE trip_id = $1
RETURNING *;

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
WHERE plans.draft_saved_at IS NULL OR plans.draft_saved_at <= EXCLUDED.draft_saved_at
RETURNING *;
