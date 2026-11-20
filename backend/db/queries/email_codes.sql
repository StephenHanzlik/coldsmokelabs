-- Replaces any earlier code for this address and purpose, and its count of
-- tries.
-- name: UpsertEmailCode :exec
INSERT INTO email_codes (purpose, email, code_hash, username, password_hash, product_news, expires_at)
VALUES ($1, $2, $3, $4, $5, $6, $7)
ON CONFLICT (purpose, email) DO UPDATE SET
    code_hash = EXCLUDED.code_hash,
    username = EXCLUDED.username,
    password_hash = EXCLUDED.password_hash,
    product_news = EXCLUDED.product_news,
    attempts = 0,
    created_at = now(),
    expires_at = EXCLUDED.expires_at;

-- name: GetEmailCode :one
SELECT * FROM email_codes
WHERE purpose = $1 AND email = $2 AND expires_at > now();

-- Counts one try against a live code that has tries left; no row means
-- there's nothing to try (none sent, expired, or out of tries). Counting
-- before comparing keeps concurrent guesses within the limit.
-- name: ClaimEmailCodeAttempt :one
UPDATE email_codes SET attempts = attempts + 1
WHERE purpose = $1 AND email = $2 AND expires_at > now() AND attempts < sqlc.arg(max_attempts)::int
RETURNING attempts;

-- Uses up the code if it matches, so it works once.
-- name: ConsumeEmailCode :one
DELETE FROM email_codes
WHERE purpose = $1 AND email = $2 AND code_hash = $3 AND expires_at > now()
RETURNING *;

-- name: DeleteEmailCode :exec
DELETE FROM email_codes WHERE purpose = $1 AND email = $2;

-- name: DeleteExpiredEmailCodes :exec
DELETE FROM email_codes WHERE expires_at <= now();
