-- name: CreateUser :one
INSERT INTO users (email, username, password_hash, product_news_at)
VALUES ($1, $2, $3, CASE WHEN sqlc.arg(product_news)::bool THEN now() END)
RETURNING *;

-- name: GetUser :one
SELECT * FROM users WHERE id = $1;

-- name: GetUserByEmail :one
SELECT * FROM users WHERE email = $1;

-- name: GetProfile :one
SELECT u.id, u.email, u.username, u.city, u.state, u.product_news_at, u.created_at, u.updated_at,
       a.updated_at AS avatar_updated_at
FROM users u
LEFT JOIN user_avatars a ON a.user_id = u.id
WHERE u.id = $1;

-- name: UpdateProfile :exec
UPDATE users SET username = $2, city = $3, state = $4, updated_at = now()
WHERE id = $1;

-- Turns product news on or off. Turning it on again keeps the time it was
-- first turned on.
-- name: SetProductNews :exec
UPDATE users SET
    product_news_at = CASE WHEN sqlc.arg(subscribed)::bool THEN COALESCE(product_news_at, now()) END,
    updated_at = now()
WHERE id = sqlc.arg(id);

-- name: UpdateUserEmail :exec
UPDATE users SET email = $2, updated_at = now()
WHERE id = $1;

-- name: UpdateUserPasswordHash :exec
UPDATE users SET password_hash = $2, updated_at = now()
WHERE id = $1;

-- name: UpsertAvatar :exec
INSERT INTO user_avatars (user_id, content_type, data)
VALUES ($1, $2, $3)
ON CONFLICT (user_id) DO UPDATE SET
    content_type = EXCLUDED.content_type,
    data = EXCLUDED.data,
    updated_at = now();

-- name: GetAvatar :one
SELECT * FROM user_avatars WHERE user_id = $1;

-- name: DeleteAvatar :exec
DELETE FROM user_avatars WHERE user_id = $1;

-- name: UsernameTaken :one
SELECT EXISTS (SELECT 1 FROM users WHERE username = $1);

-- Deletes an account and everything it made, in one statement so it can
-- never half-finish. Every reference to users is ON DELETE CASCADE, so the
-- trips it owns (and everything under them, Community shares included), its
-- entries and memberships on other people's trips, its sessions, and its
-- avatar all go with the user row. Emailed codes are keyed by address, not
-- user, so they're deleted here.
-- name: DeleteUser :execrows
WITH codes AS (
    DELETE FROM email_codes ec USING users u WHERE u.id = @user_id AND ec.email = u.email
)
DELETE FROM users WHERE users.id = @user_id;
