DROP TABLE IF EXISTS user_avatars;
DROP TABLE IF EXISTS sessions;

ALTER TABLE users ADD COLUMN display_name TEXT;
UPDATE users SET display_name = username;
ALTER TABLE users
    ALTER COLUMN display_name SET NOT NULL,
    DROP CONSTRAINT IF EXISTS users_email_lower,
    DROP COLUMN IF EXISTS updated_at,
    DROP COLUMN IF EXISTS state,
    DROP COLUMN IF EXISTS city,
    DROP COLUMN IF EXISTS password_hash,
    DROP COLUMN IF EXISTS username;
