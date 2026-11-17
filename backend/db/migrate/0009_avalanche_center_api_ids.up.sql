-- Avalanche center ids now follow the Avalanche.org API's center_id. Only
-- Central Oregon's changed (coac is coaa there). The Alaska Avalanche
-- Information Center (aaic) is no longer offered: it's split into the Haines,
-- Valdez, Cordova, and Eastern Alaska Range centers, and a trip that had it
-- can't say which, so it goes back to none.
UPDATE trips SET avalanche_center = 'coaa' WHERE avalanche_center = 'coac';
UPDATE trips SET avalanche_center = NULL WHERE avalanche_center = 'aaic';
