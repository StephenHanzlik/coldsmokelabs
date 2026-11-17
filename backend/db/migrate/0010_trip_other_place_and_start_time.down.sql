ALTER TABLE trips DROP COLUMN start_time;
ALTER TABLE trips DROP CONSTRAINT trips_other_has_no_center;
ALTER TABLE trips DROP CONSTRAINT trips_one_place;
ALTER TABLE trips DROP COLUMN state_other;
