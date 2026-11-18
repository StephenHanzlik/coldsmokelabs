-- A one-time code emailed to an address, for creating an account
-- (signup) or resetting a password (password_reset). Only the SHA-256 of
-- the code is stored, and one code per address and purpose is live: asking
-- again replaces it. A sign-up row holds the account to create once the
-- code is entered (the password already Argon2id-hashed); no users row
-- exists until then.
CREATE TABLE email_codes (
    purpose TEXT NOT NULL CHECK (purpose IN ('signup', 'password_reset')),
    email TEXT NOT NULL
        CHECK (email = lower(email) AND char_length(email) <= 254),
    code_hash BYTEA NOT NULL,
    username TEXT CHECK (username ~ '^[a-z0-9][a-z0-9_-]{2,29}$'),
    password_hash TEXT,
    -- Codes tried against this row, right or wrong.
    attempts INT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (purpose, email),
    CONSTRAINT email_codes_signup_account CHECK (
        (purpose = 'signup') = (username IS NOT NULL AND password_hash IS NOT NULL)
    )
);
