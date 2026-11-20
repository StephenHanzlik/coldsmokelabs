-- Product news: an account holder's opt-in to occasional email about new
-- features. The sign-up form's box starts ticked but is always shown, and
-- the Profile page turns it on or off. An account made through the API
-- without the field doesn't get it.

-- When the account opted in; null means it hasn't (or opted out since).
-- Kept as a time, not a flag, as the record of when consent was given.
ALTER TABLE users ADD COLUMN product_news_at TIMESTAMPTZ;

-- The sign-up form's choice, held with the pending account until the code
-- comes back.
ALTER TABLE email_codes
    ADD COLUMN product_news BOOLEAN NOT NULL DEFAULT false,
    ADD CONSTRAINT email_codes_product_news_signup CHECK (purpose = 'signup' OR NOT product_news);
