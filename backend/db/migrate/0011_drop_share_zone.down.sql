ALTER TABLE trip_shares ADD COLUMN zone TEXT NOT NULL DEFAULT '' CHECK (char_length(zone) <= 100);
