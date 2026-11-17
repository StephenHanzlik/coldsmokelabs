-- name: UpsertReflection :one
INSERT INTO reflections (trip_id, summary, decision_reflections, lessons_learned)
VALUES ($1, $2, $3, $4)
ON CONFLICT (trip_id) DO UPDATE SET
    summary = EXCLUDED.summary,
    decision_reflections = EXCLUDED.decision_reflections,
    lessons_learned = EXCLUDED.lessons_learned,
    updated_at = now()
RETURNING *;

-- name: GetReflectionByTrip :one
SELECT * FROM reflections WHERE trip_id = $1;

-- name: SubmitReflection :one
UPDATE reflections SET submitted_at = now()
WHERE trip_id = $1
RETURNING *;
