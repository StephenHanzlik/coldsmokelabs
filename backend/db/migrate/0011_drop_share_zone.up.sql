-- A shared trip's place is its state and avalanche center, read from the
-- trip itself. The free-text zone was never asked for and only test data
-- filled it in.
ALTER TABLE trip_shares DROP COLUMN zone;
