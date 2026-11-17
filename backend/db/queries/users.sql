-- name: CreateUser :one
INSERT INTO users (email, username, password_hash)
VALUES ($1, $2, $3)
RETURNING *;

-- name: GetUser :one
SELECT * FROM users WHERE id = $1;

-- name: GetUserByEmail :one
SELECT * FROM users WHERE email = $1;

-- name: GetProfile :one
SELECT u.id, u.email, u.username, u.city, u.state, u.created_at, u.updated_at,
       a.updated_at AS avatar_updated_at
FROM users u
LEFT JOIN user_avatars a ON a.user_id = u.id
WHERE u.id = $1;

-- name: UpdateProfile :exec
UPDATE users SET username = $2, city = $3, state = $4, updated_at = now()
WHERE id = $1;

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
