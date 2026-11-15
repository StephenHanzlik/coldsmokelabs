-- Accounts, sessions, and profiles.
--
-- Passwords are never stored: password_hash holds an Argon2id hash in PHC
-- string form (algorithm, parameters, salt, and hash), which can't be turned
-- back into the password. A user with no password_hash (the seeded demo user)
-- can't sign in.
--
-- Emails and usernames are stored lowercased, so the plain UNIQUE
-- constraints are case-insensitive.

UPDATE users SET email = lower(email);

ALTER TABLE users
    ADD COLUMN username TEXT,
    ADD COLUMN password_hash TEXT,
    ADD COLUMN city TEXT CHECK (char_length(city) BETWEEN 1 AND 100),
    ADD COLUMN state CHAR(2)
        CHECK (state IN (
            'AL','AK','AZ','AR','CA','CO','CT','DE','FL','GA',
            'HI','ID','IL','IN','IA','KS','KY','LA','ME','MD',
            'MA','MI','MN','MS','MO','MT','NE','NV','NH','NJ',
            'NM','NY','NC','ND','OH','OK','OR','PA','RI','SC',
            'SD','TN','TX','UT','VT','VA','WA','WV','WI','WY'
        )),
    ADD COLUMN updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

-- Existing users get a placeholder username they can change on their profile.
UPDATE users SET username = 'user_' || substr(replace(id::text, '-', ''), 1, 12);

ALTER TABLE users
    ALTER COLUMN username SET NOT NULL,
    ADD CONSTRAINT users_username_key UNIQUE (username),
    ADD CONSTRAINT users_username_format CHECK (username ~ '^[a-z0-9][a-z0-9_-]{2,29}$'),
    ADD CONSTRAINT users_email_lower CHECK (email = lower(email) AND char_length(email) <= 254),
    DROP COLUMN display_name;

-- A signed-in browser. The cookie holds a random token; only its SHA-256 is
-- stored, so a copy of this table can't be used to sign in as anyone.
CREATE TABLE sessions (
    token_hash BYTEA PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_sessions_user ON sessions(user_id);
CREATE INDEX idx_sessions_expires ON sessions(expires_at);

-- A profile photo, already cropped, resized, and re-encoded by the backend
-- (which also drops any EXIF data, GPS position included). Kept out of users
-- so profile reads stay small.
CREATE TABLE user_avatars (
    user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    content_type TEXT NOT NULL CHECK (content_type IN ('image/jpeg', 'image/png')),
    data BYTEA NOT NULL CHECK (octet_length(data) <= 2097152),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
