# Conditions page data sources: what's live, what's deferred

Notes from building the Conditions page's point forecast and station layers
(PR #48, November 2026). The code is in `backend/internal/{openmeteo,snotel,roadweather}`
and `backend/internal/httpapi/conditions_layers.go`; CLAUDE.md has the
summary and the upstream quirks (gotcha 7). This file keeps what was found
about the sources that aren't wired up yet, so nobody has to re-research
them.

## Live now

| Layer | Source | Key | Notes |
|---|---|---|---|
| Point forecast (elevation bands) | Open-Meteo `/v1/forecast`, `/v1/elevation` | None (free for non-commercial use, 10,000 calls/day; each band counts as a call) | Sometimes leaves a request hanging; the client times out at 8 s and retries once. |
| SNOTEL | NRCS AWDB REST API (`wcc.sc.egov.usda.gov/awdbRestApi/services/v1`) | None | Was down (502 on every NRCS host) on 2026-11-16 and back on 2026-11-17. With `SNOTEL_SYNC_ENABLED` on, the backend syncs it hourly into its own tables and serves the layer from them, so an outage only stops new hours arriving. |
| Road weather | Caltrans CWWP2 (`cwwp2.dot.ca.gov/data/d{N}/rwis/rwisStatusD{NN}.json`) | None | California only. Districts 1, 2, 3, 6, 8, 9, and 10 have RWIS. |

## Deferred: road weather beyond California

Every other western DOT checked needs a key. Each was confirmed by calling
the live endpoint without one on 2026-11-17:

| State | Feed | Endpoint | Without a key |
|---|---|---|---|
| Utah | UDOT Traffic API | `https://udottraffic.utah.gov/api/v2/get/weatherstations?key=…` | 400 "Invalid Key" |
| Nevada | NVRoads 511 | `https://www.nvroads.com/api/v2/get/weatherstations?key=…` | 400 "Invalid Key" |
| Idaho | Idaho 511 | `https://511.idaho.gov/api/v2/get/weatherstations?key=…` | 400 "Invalid Key" |
| Colorado | COtrip data API | `https://data.cotrip.org/api/v1/weatherStations` (path guessed; the host is right) | 403 "Not Authorized" |
| Washington | WSDOT Traveler Information API | `https://wsdot.wa.gov/Traffic/api/WeatherStations/WeatherStationsREST.svc/GetCurrentStationsAsJson?AccessCode=…` | Needs an access code (per its docs) |

What's known about each:

- **Utah, Nevada, and Idaho run the same 511 platform**, with the same
  `/api/v2/get/weatherstations` endpoint and the key as a `key` query
  parameter. Arizona's AZ511 (`az511.com/developers/doc`) is the same
  platform too. One `Provider` covers them all, configured per state with
  its base URL and key. UDOT's docs throttle to 10 calls a minute; the
  roadweather service caches each feed for 10 minutes, so that's ample.
  Nevada's site says you register an account, then request a developer
  key; the others are likely the same. Docs:
  `udottraffic.utah.gov/developers/doc`, `nvroads.com/developers/doc`.
- **CDOT (Colorado)** serves data at `data.cotrip.org` behind a key. Its
  developer page (`maps.cotrip.org/help/section/for-developers.html`) is a
  JavaScript app that couldn't be read without a browser, so the sign-up
  steps and the response shape are unknown until there's a key to try.
- **WSDOT (Washington)** issues a free access code by email from its
  Traveler Information API page.
- **Synoptic Data (formerly MesoWest)** carries many states' RWIS networks
  behind one token, but its free Open Access tier now requires a .edu email;
  otherwise it's a 14-day trial or a paid plan. Not worth it for a hobby
  project unless that changes.

### To pick it up

1. Get keys, in order of payoff: UDOT, then Nevada and Idaho (one provider
   covers all three), then CDOT, then WSDOT. Creating these accounts is for
   the project owner to do, not an agent.
2. Add a provider in `backend/internal/roadweather/`, next to
   `caltrans.go`, implementing `Provider` (`Name`, `State`, `URL`, and
   `Stations`). Map its readings onto `Station`: air and surface
   temperature in °F, wind in mph, direction in degrees, `ObservedAt` in
   UTC, and null for anything missing or a sensor error.
3. Read each key from an environment variable (for example `UDOT_API_KEY`,
   `NVROADS_API_KEY`, `IDAHO511_API_KEY`, `COTRIP_API_KEY`, and
   `WSDOT_ACCESS_CODE`) in `internal/config`, and register the provider in
   `cmd/server/main.go` only when its key is set. Locally that's the
   backend's environment; in production it's a Worker secret passed into the
   container in `cloudflare/src/index.ts`, like `DATABASE_URL`. Keys never
   go in the repo.
4. Test against a fake server built from the provider's documented
   response, as `roadweather_test.go` does for Caltrans. The map, key, and
   popups need no change: the key lists each source by name and says which
   aren't answering.

## Deferred: a SNOTEL fallback for NRCS outages

During the 2026-11-16 outage, OpenSNOTEL (`opensnotel.com/api/v1`, public,
no key, free for personal and non-commercial use) still served each
station's last reading, flagged stale. It mirrors NRCS AWDB, so it adds
nothing while NRCS is up and can't be fresher than NRCS. It uses the same
station triplets. `/stations` lists metadata by state (up to 500 a page),
but readings come one station at a time from `/stations/{triplet}/latest`,
so a map view costs a request per station. Rate limits are per IP per minute
and unpublished: honour 429 and `Retry-After`. Its terms ask for the credit
"Data: USDA NRCS, NOAA/NWS via Open Snotel" with a link, and list "caching
or mirroring responses as a dataset or service" among uses that need a paid
plan, which a short in-memory cache for this app's own pages arguably isn't.

If NRCS outages keep happening: add it as a fallback in `internal/snotel`
used only when AWDB fails, cap it at about 40 stations a view and 4 requests
at once, keep its freshness flag so the map fades the readings, and add its
credit to the SNOTEL key.

The static NRCS host that stays up during outages
(`www.wcc.nrcs.usda.gov/ftpref/data/water/wcs/gis/data/sntl_data.csv`) is
no help: that file has been frozen since March 2023.
