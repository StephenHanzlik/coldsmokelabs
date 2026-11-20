ALTER TABLE email_codes
    DROP CONSTRAINT IF EXISTS email_codes_product_news_signup,
    DROP COLUMN IF EXISTS product_news;
ALTER TABLE users DROP COLUMN IF EXISTS product_news_at;
