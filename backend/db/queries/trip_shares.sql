-- name: GetTripShare :one
SELECT * FROM trip_shares WHERE trip_id = $1;

-- Shares a trip, or refreshes the summary of one already shared. A refresh
-- keeps the share's code. It keeps when it was shared too, unless restamp is
-- set: a trip set to share before it's debriefed goes on Community when the
-- debrief is submitted, so its share time is the last save before then.
-- name: UpsertTripShare :one
INSERT INTO trip_shares (trip_id, zone, danger, party, problems, excerpt)
VALUES (@trip_id, @zone, @danger, @party, @problems, @excerpt)
ON CONFLICT (trip_id) DO UPDATE SET
    zone = EXCLUDED.zone,
    danger = EXCLUDED.danger,
    party = EXCLUDED.party,
    problems = EXCLUDED.problems,
    excerpt = EXCLUDED.excerpt,
    shared_at = CASE WHEN @restamp::boolean THEN now() ELSE trip_shares.shared_at END
RETURNING *;

-- Makes a trip private again. Sharing it later gives it a new code.
-- name: DeleteTripShare :exec
DELETE FROM trip_shares WHERE trip_id = $1;
