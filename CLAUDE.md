# CLAUDE.md

Context for AI agents picking up work on this repo. For setup/run commands, see
`README.md` — this file is about intent, decisions, and hard-won gotchas that
aren't visible from reading the code alone.

## What this is

A personal/hobby digital companion for backcountry ski touring trip planning
and decision-making, structured around a three-phase framework common in
avalanche education (see "Naming constraint" below for how to talk about
this):

- **Plan**: prepare a trip before leaving — objectives, route, avalanche/weather
  forecast, identified hazards, go/no-go checklist, sign-off.
- **Tour**: during the trip — timestamped field observations (weather, terrain,
  avalanche signs, red flags) and snow profile tests (compression test,
  extended column test, propagation saw test, pit profile).
- **Reflect**: after the trip — summary, decision-point reflections, lessons
  learned, and eventually submission to an external observation feed.

Explicitly a hobby project, not a commercial product — but the data model and
stack choices were made deliberately so it can scale cleanly if it ever needs
to, rather than needing a rewrite.

## Naming constraint

Never use "AIARE" (or spell out American Institute for Avalanche Research and
Education) anywhere in this codebase — code, comments, docs, commit messages,
UI copy. The user is deliberately avoiding referencing that specific
organization for copyright reasons, even though the Plan/Tour/Reflect
structure is inspired by their field book model. Use generic language ("a
structured backcountry trip planning framework," "avalanche education
programs") instead.

The same goes for wording, not just the name. That organization's handbook and
field book are copyrighted, and the Plan form once echoed their checklist's
headings, rules, and prompts nearly word for word. Write new copy in the app's
own voice: cover the same topics (every avalanche course does), but don't
reuse a curriculum's headings, slogans, checklist phrasing, or terrain-level
names.

## Legal pages

The Terms of Service and Privacy Policy are `#/terms` and `#/privacy`
(`frontend/src/pages/LegalPage.tsx`), open to anyone. The LLC, trade name,
contact email, and the pages' "last updated" dates live in
`frontend/src/api/legal.ts`; `SiteFooter` (under every page but the landing,
which has its own fine print) and the landing read the copyright line from
there. Sign-in and sign-up say that continuing accepts both. When the app
starts collecting something new, or sends data to a new provider, update the
Privacy Policy and bump `PRIVACY_UPDATED`. The repo's `LICENSE` is
proprietary (all rights reserved). Feedback, feature requests, and bug
reports go to the same contact email: `FEEDBACK_HREF` (a mailto with the
subject "ColdSmoke Labs feedback") is the Feedback link beside Terms and
Privacy in every footer, and the Feedback card on the Profile page, above
Delete account.

## Environments and feature flags

Two cloud environments, each its own Worker, containers, and Neon database
(PostgreSQL 18): **production** at coldsmokelabs.io (`NEON_DATABASE_URL`)
and **Innovate**, the testing site, at innovate.coldsmokelabs.io
(`INNOVATE_DATABASE_URL`, `env.innovate` in `cloudflare/wrangler.jsonc`).
Both have open sign-up and no test data. Innovate shows what production
hides: Community and the Plan check. Both show Runout modeling (the
avalanche paths) to every account; the technical notes are hidden in
both for now (`TECHNICAL_NOTES` in `api/auth.ts`). The flags
are the `vars` blocks in `wrangler.jsonc`, one per environment, listed in a
comment there; the Worker passes them to the backend, and the frontend
learns them from `/api/me`'s `features` (and `/api/auth/options` when signed
out). The frontend knows it's on Innovate only by its host name
(`IS_INNOVATE`, `api/site.ts`), for the Innovate mark in the top bar and
footer. Innovate deploys itself on each merge to `main` (Workers Builds
runs `npm run deploy:innovate`); production is deployed by hand with
`npm run deploy` from `cloudflare/` once the change works on Innovate
(README's "Production and Innovate"). Production's Worker must have no
Builds connection: a plain `wrangler deploy` skips the migrations, and
it once ran new code on an old schema for an hour. A new feature that
isn't ready gets a flag off in production and on in Innovate. The legal
pages describe a flagged feature only where it's on: the avalanche paths
when they're open to everyone (no `RUNOUT_USERS`), as in both
environments.

## Writing style

Use the Oxford (serial) comma in every list of three or more: "Plan, Tour,
and Reflect," not "Plan, Tour and Reflect." This applies everywhere text is
written: UI copy, code comments, docs, commit messages, and PR descriptions.

Write all replies to the user and all PR descriptions in Simplified
Technical English (ASD-STE100). Use these rules:

- Keep sentences short: 20 words maximum for instructions, 25 words maximum
  for descriptions.
- Write one instruction in each sentence. Put the instructions in the
  sequence that the user must do them.
- Use the active voice. Use the imperative for instructions.
- Use only simple verb tenses: present, past, and future.
- Use one word for one meaning. Do not use synonyms for variety.
- Use approved STE words where possible. Technical names (function names,
  file paths, product names, and project terms) are permitted.
- Do not use idioms, slang, or phrasal verbs when a single verb is clear.
- Use articles ("the," "a") and do not omit words to make text shorter.
- Use lists and tables when they make the text clearer.

This rule does not apply to UI copy, code comments, docs, or commit
messages. The Oxford comma rule above still applies to STE text.

## Stack and why

- **Backend**: Go, `chi` router, `pgx/v5`, `sqlc` for typed SQL — no ORM.
  Chosen over GORM specifically because hand-written SQL + generated bindings
  keeps query behavior visible and tunable; this mirrors how Temporal's own
  server persistence layer works (raw SQL + a thin binding layer, no ORM
  magic), which was the deciding precedent during planning.
- **Database**: PostgreSQL, chosen over a document store. The core data (Trip
  → Plan/Observations/Reflect, with Reflect referencing specific
  Observations) is genuinely relational; JSONB columns handle the genuinely
  variable parts (snow profile test payloads, the Plan form, route GeoJSON)
  without giving up relational integrity everywhere else.
- **Frontend**: React + Vite + TypeScript, plain `fetch`, no router library
  (state-based view switching is enough at this scale) and no query-caching
  library yet.
- **Mapping**: MapLibre GL JS, used by every map (Conditions, the Route
  planner, Tour's entry points, Plan's planned route, Reflect's recorded
  track, and the Trips reports) through `frontend/src/map/TopoMap.tsx`, all
  on the Winter base (`frontend/src/map/winterStyle.ts`: OpenFreeMap vector
  tiles, blue-grey hillshade, and maplibre-contour contours in feet). Zero
  API keys. Each map has four toggles: Slope angle, 3D, Satellite, and Full
  screen (the browser's Fullscreen API, or filling the window where it has
  none). Satellite lays the USGS National Map's orthoimagery (public
  domain, keyless, all of the US with Alaska) over the Winter fills, under
  the slope shading, contours (white over the photo), roads, and names;
  like 3D, it's per map and not remembered. A Slope angle toggle on each map adds avalanche slope-angle
  shading (27° to 60°+ bands) computed in the browser from AWS Terrain Tiles
  (`frontend/src/map/slope.ts`); the on/off choice is one browser-stored
  preference shared by every map. A 3D toggle raises the same elevation tiles
  as terrain (true scale, tilted 60°, turnable) on that one map only. The
  Conditions map leaves all three out (`slopeToggle`, `reliefToggle`, and
  `imageryToggle` on `TopoMap`).
- **Local dev / test fixtures**: Docker throughout. `docker-compose.yml` runs
  the full stack; `testcontainers-go` spins up a real ephemeral Postgres for
  backend integration tests rather than mocking the DB layer. Both run
  PostgreSQL 18, as production (Neon) does; the schema needs it. The local
  Docker runtime is **Colima**, not Docker Desktop (see gotchas below).
  Compose also runs `frontend-mock` on :5174: the same frontend on the in-browser
  mock API (sample trips, Community reports, and routes) with no backend.
  Both frontends poll for file changes (`CHOKIDAR_USEPOLLING`), since
  Colima's bind mount sends no file events. Compose also runs `flowpy`, the
  avalanche path service (below), which the backend reaches by service name.
- **Avalanche path modeling**: a second container, `flowpy-service/`
  (Python, FastAPI, rasterio), around Flow-Py, which is GPL-3.0. It's the one
  piece that isn't Go, because Flow-Py and the raster stack are Python. The
  image copies two files from the user's fork at a pinned commit; no Flow-Py
  code lives in this repo (`flowpy-service/NOTICE.md`), and keep it that way:
  a change to Flow-Py itself goes in the fork, with a new pinned commit.
  Colima can't bind-mount the scratchpad, so run ad hoc Python against the
  image by piping a tar of `app/` into `docker run -i`.
  A third container, `avaframework-service/` (FastAPI around AvaFrame's
  com4FlowPy, installed from the user's AvaFrame fork at a pinned commit),
  is Vertex's second engine. Its API is Flow-Py's: the two services
  share everything but the engine (`app/pipeline.py`: the request, the
  filters, the release rules, and the paths, with crossings and steep
  stretches), as identical copies of `pipeline.py`, `dem.py`, `model.py`,
  `paths.py`, `release.py`, `route.py`, and `terrain.py` (and the tests
  that go with them). `scripts/check_shared_python.sh` (`make
  check-shared`, run first by `make flowpy-test` and `make avaframe-test`)
  fails if a copy differs, so change one and copy it to the other. One
  `runout.Client` calls either (`NewAvaFrameClient`). A request's
  `filters` turn the rules off one by one, each on when left out:
  `aspects`, `multi_run` (off merges the runs into one, run `merged`,
  with `merged_from`), and the three reach rules, `reach_release`,
  `reach_onward`, and `reach_track`. A trip's run sends no filters, which
  keeps its input hash. The Worker reaches it at `avaframe.internal`
  (`AvaFrameContainer`, `AVAFRAME_URL`, only where `RUNOUT_ENABLED`), and
  the backend uses it only beside Flow-Py. The playground's Engine switch
  sends `engine: "avaframe"`; `features.avaframe` says whether it's there.
  Compose runs it as `avaframe` on :8002 (`make dev-avaframe`).
  A fourth container, `com1dfa-service/` (FastAPI around AvaFrame's
  com1DFA, the dense flow model, from the same fork and commit), is
  Vertex's third engine (`engine: "com1dfa"`, `features.com1dfa`,
  `runout.NewCom1DFAClient`, `COM1DFA_URL`, `Com1DFAContainer` at
  `com1dfa.internal`, Compose's `com1dfa` on :8003, `make dev-com1dfa`). It
  shares the pipeline with the other two, so its release cells, filters,
  paths, and crossings are theirs; only the engine differs. com1DFA
  simulates the flow (particles under a friction model) from the release
  cells as a thickness raster; a cell is reached where the peak pressure
  passes a limit, and rule 2's energy height is the peak speed's v²/2g. Its
  own settings are the request's `dfa` (friction model, mu, xsi, release
  depth, density, end time, stop, and pressure limit), with the same names,
  defaults, and ranges in `app/dfa.py`, `internal/runout/dfa.go`, and
  `frontend/src/api/dfa.ts` (`test/dfa.test.ts` checks the frontend's
  against the service's); the backend refuses `dfa` for the other engines.
  Two com1DFA gotchas, both handled in `app/runout.py`: its process pool's
  worker died silently in the container and left the parent waiting
  forever, so the service runs the one simulation in process; and release
  cells at the DEM's edge or beside a hole make it corrupt memory and abort
  (`free(): invalid next size`), so cells within 5 of either are left out.
  It shares `test_dem.py` and `test_terrain.py`, but not `test_filters.py`,
  whose alpha-based reach com1DFA doesn't follow
  (`scripts/check_shared_python.sh`).
  Its runs use `AVAFRAME_NCPU` processes (`app/cores.py` writes AvaFrame's
  `local_avaframeCfg.ini` at startup, since AvaFrame reads its core count
  from there and its `auto` counts the host's cores). Innovate runs it on
  standard-4 with `AVAFRAME_NCPU` 4; production and Compose leave it unset,
  one core. Keep the variable equal to the instance type's vCPU.

## Hard-won gotchas — don't re-derive these

1. **sqlc + pgx/v5's default type mapping is not what you'd guess.**
   `timestamptz` and `date` columns map to `pgtype.Timestamptz`/`pgtype.Date`
   regardless of `NOT NULL` — not `time.Time`. `emit_pointers_for_null_types:
   true` does **not** combine with a type `override`: a nullable `uuid`
   column falls back to `pgtype.UUID`, not `*uuid.UUID`, even though the
   override cleanly maps non-null `uuid` columns to `google/uuid.UUID`. If
   you add a new nullable or typed column, check `internal/db/models.go`
   after regenerating rather than assuming — this broke the first build of
   `trips.go`, `observations.go`, and `snowtests.go`, all of which needed
   `pgtype.*` construction instead of plain Go types.
2. **Go nil slices marshal to JSON `null`, not `[]`.** sqlc's `:many` queries
   return a nil slice for zero rows. Any handler returning a list must
   explicitly coalesce (`if x == nil { x = []db.T{} }`) before `writeJSON`,
   or the frontend crashes calling `.map()`/`.length` on `null`. This is why
   `listTrips`, `listObservations`, and `listSnowProfileTests` all have that
   check — it's not defensive paranoia, it's a real bug that broke the Tour
   tab on any trip with zero entries.
3. **Colima's Docker socket is not at `/var/run/docker.sock`.** It's at
   `~/.colima/default/docker.sock`. `DOCKER_HOST` must point there, and
   `testcontainers-go`'s Ryuk reaper additionally needs
   `TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/var/run/docker.sock` (the socket
   path as seen *inside* the Colima VM, not the host-forwarded path), or
   container creation fails with a bind-mount error. Both are set in the dev
   machine's `~/.zshrc` — that's machine-local, not repo-tracked, so a fresh
   clone/machine needs this redone. See `README.md`'s "Requirements on this
   machine" section, and `Makefile`'s `test` target for the container-based
   equivalent.
4. **sqlc 1.31.1 requires Go >= 1.26.** `backend/Dockerfile`'s base images
   are pinned to `golang:1.26-alpine` for this reason — don't drop them back
   to 1.23 without checking sqlc's current minimum.
5. **Slope shading reads elevation tiles no deeper than z13.** The AWS
   Terrain Tiles go to z15, but past z13 they're upsampled from ~10 m source
   data, and the stair-stepped elevations compute as false steep bands
   (streaks of 46°+ through low-angle forest, seen on Mount Baker). The
   `slope://` source stops at z12 (each tile reads the four z13 DEM tiles
   beneath it) and MapLibre enlarges it past that. Don't raise
   `SLOPE_MAX_ZOOM` for "more detail."
6. **MapLibre v6 is ESM-only and finds its worker relative to its own
   module URL**, which Vite's dependency pre-bundling moves. `src/map/maplibre.ts`
   imports the worker with `?worker&url` and calls `setWorkerUrl` before any
   map exists; import MapLibre from there, not from `maplibre-gl` directly.
7. **The Conditions page's upstreams have quirks the clients already handle.**
   AWDB's hourly dates are in each station's own standard time
   (`dataTimeZone`, hours from UTC, no daylight saving); its JSON keys were
   confirmed from the CRAN `awdb` package's parser while AWDB itself was
   answering 502 (Nov 2026). Caltrans's CWWP2 values are NTCIP 1204
   strings (tenths of °C, tenths of m/s, sentinels like 1001 and 65535),
   its date and time fields are Pacific local time (use `recordEpoch`),
   districts without RWIS answer 500, District 10's file is malformed JSON
   (two sensor entries in one object, repaired before decoding), and some
   stations report months-old readings while marked in service (dropped
   after a week; the map fades anything over three hours). Open-Meteo
   answers one location as an object and several as an array, and asking
   it for inches also turns freezing level into feet, so the client asks
   for metric and converts.
8. **`npx tsc -p .` in `frontend/` type-checks nothing.** The root
   `tsconfig.json` only holds references. Use
   `npx tsc -p tsconfig.app.json --noEmit` (or `tsc -b`, as `npm run build`
   does).
9. **The schema is the migrations; there's no separate schema file.**
   Every database was reset before launch (November 2026) and the 13
   migrations of the build-up were folded into `0001_init.up.sql`, so no
   code reads data in an older shape: no legacy Plan draft fields, no
   "3 · Considerable" danger text, no pre-account demo user. Keep it that
   way while there are no real users to protect; once there are, a shape
   change gets a migration that converts the stored data, not reader code
   that copes with both. sqlc reads `backend/db/migrate/` (ignoring the
   `.down.sql` files), and the Go integration tests apply every up file in
   order (`SchemaSQL` in `internal/httpapi/migrations_test.go`). New
   changes go in the next number. Each deploy applies them to its own
   database first (`cloudflare/scripts/deploy.sh`), Innovate before
   production, and only from origin/main, so both databases see the same
   migrations in the same order; keep them additive, since the old backend
   runs on the new schema while the deploy finishes. Innovate has open
   sign-up, so once real people use it, the clean-start rule above ends
   there too. After migrating by hand (`make db-migrate DB_URL=...`),
   restart the backend, since its pooled connections keep statements
   prepared against the old tables. Browser-stored copies are versioned by
   key instead (`coldsmokelabs.plan.v2.*`, `coldsmokelabs.mock.v3`): bump
   the key rather than upgrading old copies. The conventions at the top of
   `0001_init.up.sql` are what keep the model easy to extend: UUIDv7 row ids
   (`uuidv7()`, so PostgreSQL 18 everywhere: Compose and the tests too),
   every reference to `users` `ON DELETE CASCADE`, a trip's one-of-a-kind
   parts keyed by `trip_id`, editable rows with `updated_at`, and CHECK
   constraints that repeat the API's own validation (each JSONB column's
   top-level shape included), so a 500 from a bad body means a check is
   missing in Go. Compose keeps 18's data in the `pg18data` volume; the
   old `pgdata` volume is the 16 database from before the clean start,
   left for branches on the old migrations (`docker volume rm
   coldsmokelabs_pgdata` once none are left).
10. **The Worker bundles whatever is in `cloudflare/node_modules`.** A
    checkout's copy can lag the lockfile: in November 2026 the main
    checkout still had `@cloudflare/containers` 0.0.13 against the
    lockfile's 0.3.7, and a hand deploy shipped a Worker with no outbound
    interception and no `ContainerProxy`. The backend's calls to
    `flowpy.internal` then went to public DNS ("no such host" in the
    backend's log), and the playground said only "The check didn't
    finish." `deploy.sh` now runs `npm ci` in `cloudflare/` before every
    hand deploy. To see what is live, read the deployed script (the
    observability tools' `workers_get_worker_code`). Container stdout is in
    Workers Logs under the container application's ID as the service, not
    the Worker's name.

## Where things stand / deliberately deferred

- **Accounts and sessions** (`backend/internal/auth/`,
  `internal/httpapi/{auth,session,profile,access}.go`). Passwords are hashed
  with Argon2id (PHC strings in `users.password_hash`, never encrypted or
  reversible). Sessions are server-side: a random token in an HttpOnly,
  SameSite=Lax cookie (`__Host-coldsmokelabs_session` when Secure), with only its
  SHA-256 in `sessions`. Every `/api/trips` and `/api/me` route sits behind
  `requireUser`, and every `/api/trips/{tripID}/...` route behind
  `requireTripAccess` (owner or `trip_members`, else 404). `owner_id` and
  `created_by` always come from the session; request bodies can't set them.
  Cross-site writes are refused by Go's `http.CrossOriginProtection`, so a GET
  handler must never change anything. **Sign-up and password reset prove
  the address with an emailed six-digit code** (`internal/httpapi/email_codes.go`,
  `email_codes` table). `POST /api/auth/signup` checks
  that the email and username are free, holds the account (password already
  hashed) in `email_codes`, and emails the code; `POST /signup/verify` with
  the code creates the user and signs in. `POST /password-reset` answers
  202 for any address and does the lookup and send after responding, so
  neither its answer nor its timing tells anyone whether an account exists;
  only accounts with a password get a code. `POST /password-reset/confirm`
  sets the password, deletes every session, and signs in, with one error
  message for every failure. Codes are stored only as SHA-256 (tied to
  purpose and address), last 15 minutes, allow 5 tries (counted before
  comparing, so concurrent guesses can't exceed it), and are resent at most
  once a minute and 5 times an hour per address. Email goes through
  Cloudflare Email Service's REST API from Go (`internal/mailer`), not the
  Worker's `send_email` binding, which the container can't reach. It needs
  `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_EMAIL_TOKEN` (Worker secrets) and
  `EMAIL_FROM` on a domain onboarded to Email Sending. Local dev sets
  `EMAIL_LOG=true`, which writes each email, code included, to the backend
  log; never set it in production. Without a mailer, sign-up and reset
  answer 503, and `GET /api/auth/options` tells the sign-in page to hide
  them. Sign-up also still needs `SIGNUP_ENABLED=true` (set in
  `wrangler.jsonc`, docker-compose, and `make dev-backend`); the Go tests
  open it for themselves and read codes from a fake inbox. Mock mode
  accepts the code 000000. Changing the email on the profile doesn't send a
  code yet. Sign-in, sign-up, and the code endpoints are rate-limited in
  memory, which assumes the single backend instance the Worker runs. The
  profile is a username, email, city/state, and an avatar stored in
  `user_avatars` (cropped, resized, and re-encoded server-side, which drops
  EXIF and GPS). Without a photo, `frontend/src/components/Avatar.tsx` shows
  a monogram: the username's first letter on one of the forecast roses'
  problem colors, picked from the user ID so it survives a rename. Profile's
  last card, folded until its red Delete button opens it, deletes the account
  (`DELETE /api/me`, with the username typed out and the current password):
  the `DeleteUser` query deletes its pending codes and the user in one
  statement, so it can't half-finish, and the schema's cascades take its trips
  (and everything under them), its entries and memberships on other people's
  trips, its sessions, and its avatar. Any new table that references `users`
  must be `ON DELETE CASCADE` too, or deleting an account starts failing;
  `TestDeleteAccount` covers it. **Product news** is an opt-in to email
  about new features, the start of a mailing list for next season's
  releases. Sign-up's box starts ticked but is always shown (held in
  `email_codes.product_news` until the code comes back); never turn it on
  with no box, which also isn't consent under GDPR or CASL. The Profile
  page's Product news card turns it on or off
  (`PUT /api/me/product-news`). `users.product_news_at` is when the account
  opted in (null when it hasn't), kept as the record of consent; turning it
  on again keeps the first time. Nothing sends it yet. The list is
  `SELECT email FROM users WHERE product_news_at IS NOT NULL AND NOT is_test`;
  a sender must add an unsubscribe link and honor it. Not built yet:
  confirming a changed email address by code.
- **Trip status: four values, three tabs.** `trips.status` is `plan`,
  `tour`, `reflect`, or `submitted` (`STATUSES` in
  `frontend/src/api/records.ts`; `PHASES` is the three tabs, whose ids match
  the first three, as do the URLs: `#/trips/<id>/tour`). Plan's sign-off
  moves a trip to Tour; Tour's "Go to Reflect" (offered even with nothing
  recorded) moves it to Reflect; Reflect's Submit moves it to Submitted, the
  final state. A phase's tab is greyed out until the trip reaches it, and
  earlier phases stay open (`TripWorkspace`); a link to a locked phase shows
  the current one. The
  Reflect form is stored in `reflections`. Only a submitted trip can be
  shared or appear in Community.
- **The Plan form is saved whole, not field by field.** The `plans` table
  is only the draft: the whole form as one JSON document in `plans.draft`,
  with its save time and sign-off time, through
  `GET/PUT /api/trips/{id}/plan/draft`. The structured columns it once had
  (objectives, route, forecasts, hazards, and checklist) and their
  `/plan` endpoints were never used and are gone; saving the route forecast
  at sign-off would add a column for it. The browser keeps a copy in
  localStorage (`frontend/src/api/planStore.ts`) so the Plan tab reads and
  writes it instantly, and syncs it: pulled when a trip opens
  (`TripWorkspace` waits for it), pushed shortly after each save, whichever
  was saved later winning (the server on a tie; the server also ignores an
  older push). PlanTab autosaves only on a real change, since the map
  reports its areas back as it loads. The form is deliberately light: the
  group is names only (never phone numbers or emergency contacts), and the group's talk and group
  gear are optional notes with the topics folded under them as guidance,
  not checklists. Optional notes don't count toward a section's progress.
  `normalizePlanningForm` makes sure each field is present and of the right
  shape, and carries unknown fields over untouched. Mock mode keeps drafts in the browser
  only. The exception is the route maps: the planned route
  under the Route field in Plan's Route and terrain section and the recorded track under
  Reflect's summary. Both use `RouteMapField` (with `useTripRoutes`, which
  Tour uses too) and are saved through
  `GET/PUT/DELETE /api/trips/{id}/routes/{planned|recorded}` into
  `trip_routes` as soon as a file is picked. The browser parses GPX/KML/GeoJSON
  (`frontend/src/api/routeFile.ts`); the backend checks the GeoJSON shape and
  stores it.
- **Route elevations come from the AWS Terrain Tiles, by one method written
  twice.** A line with no elevations (a plan drawn in CalTopo, say) is filled
  in by the browser at parse time (`frontend/src/map/terrainElevation.ts`):
  densified to a point at least every 20 m along its segments, each elevation
  read bilinearly from the z13 tiles, and the line marked
  `elevation_source: "terrain"`. That works in mock mode too.
  The backend stores such lines as sent, after a range check. Only a line
  that still arrives with no elevations (offline, a tile failed, another
  client) is filled in by the server with the Go copy
  (`backend/internal/terrain/`), tracked in `trip_routes.elevation_lookup`
  (pending, done, or failed; null for most saves). Elevations from the user's
  own file are never replaced. The two copies must agree: the Go tests write
  golden files from the Red Lady Bowl samples and two fixture tiles in
  `backend/internal/terrain/testdata/`, and the frontend tests
  (`npm test`, Vitest) compare against them. After a deliberate change, run
  `go test ./internal/terrain -update` and update both copies.
- The **Conditions page** (`#/conditions`, `frontend/src/pages/ConditionsPage.tsx`)
  was the Weather POC; its NWS point lookup is gone, and an old `#/weather`
  link still lands on it. Its forecast zones come from
  `GET /api/conditions/avalanche-zones` (`internal/httpapi/conditions.go`,
  cached in `internal/avalanche/`: a lazy read-through, fetched again on
  the first request past ten minutes, since centers publish from 6 to 10
  a.m. Mountain Time; while Avalanche.org fails, the last copy stands in
  for up to a day). Avalanche.org asks that ratings expire: the map draws
  each zone through `zonesForMap` (`api/centerForecast.ts`, the same
  `zoneRating` as Plan's card), so past its UTC `end_date` a zone is grey
  (a zone the center doesn't rate is blue, so the two never look alike), redrawn each minute, and its card says when it expired, on
  the zone's own clock (`zoneClock`). The page fetches the zones again every
  ten minutes while they're shown. Every zone has one dark outline, but
  Extreme's is the style guide's thick red. A zone's card
  (`map/zoneCard.ts`) leads with a red bar while an avalanche warning is
  out, says Off season for a center's `off_season` zones, and links the
  forecast; the note under the map counts warnings and expired zones. The card's head is graphite: the danger's name
  over the five steps of the scale, the rating's step lit and taller in its
  color; Extreme rings the whole head in the map's red (a ring on the step
  alone was too easy to miss, and one around the whole card ran into the
  warning bar), and its step is translucent red and grey caution tape, since
  the feed's near-black step vanished on graphite. A head in the danger color was tried and dropped: white on the
  feed's orange (Considerable) and green (Low) is about 2:1. It's open to anyone signed in; it was
  once limited to the usernames in a `CONDITIONS_USERS` variable, with a
  `can_see_conditions` flag on `/api/me`, and both are gone. The page is intentionally decoupled
  from the Trip model — nothing it fetches is persisted. **The page is
  deliberately just one large map with three chips**: Point forecast,
  Avalanche forecast, and SNOTEL, each graphite when on, as every map
  toggle is. **Only one is on at a time**
  (picking one turns the others off; picking the lit one leaves a bare
  map), because each answers a map click its own way and together they
  fought over clicks. It always opens on Point forecast; the choice isn't
  remembered. While the zones' first fetch is out, or SNOTEL's with no
  stations yet on the map (a moved view keeps its stations and no veil),
  `TopoMap`'s `veil` prop lays a light grey veil over the map with a
  spinner in a centered pill (click-through, under the chips); zoomed out
  too far for SNOTEL, the same veil and pill say "Zoom in", with no spinner. Each layer closes its own popup when it turns
  off. No routes, tracks, waypoints,
  Slope angle, 3D, Satellite, or road weather (routes are the Route
  planner's). It used to host a **map lab** (Winter
  and Topo bases, layer switches, slope and 3D sliders, the Red Lady Bowl
  sample trip, and drawing areas and a line); that UI was removed, but
  `MapLab` / `applyLab` in `frontend/src/map/maplibre.ts` (both bases in
  one style, switched by layer visibility) stay, and every map gets
  `DEFAULT_LAB` (Winter, all layers on). The Red Lady Bowl samples in
  `frontend/public/samples/` (the user's own track recorded 2/20/2022 over a
  made-up plan, both CalTopo GeoJSON exports stripped to geometry and title)
  stay for the terrain tests. The page isn't tied to a trip: Plan's Conditions section links
  to `#/conditions/<center>` (the trip's avalanche center id, or plain
  `#/conditions` without one) in a new tab, above the weather field (beside
  a link to the Route planner's view of the trip once it has a planned
  route), and the
  map opens fitted to that center's zones, no closer than zoom 9 (a
  statewide center like CAIC comes in near 6). The box comes from
  `CENTER_BOUNDS` in `api/avalancheCenters.ts`, measured once from the
  zone polygons, not from the zones fetch, so it works in mock mode and
  with nothing to wait for; a test checks every center has one. An unknown id, such as an old
  `#/conditions/<tripId>` link, lands on the plain page (it once opened
  framed on the trip, under a trip card). The plain page (the top bar's
  link, or Plan's link for a trip with no center) opens at zoom 10 on the
  profile's city: `GET /api/conditions/home` looks up the caller's own city
  and state with Open-Meteo's place search (`FindUSPlace` in
  `internal/openmeteo/geocode.go`, cached a day, misses too) and answers
  null without a city or a match, so the map opens on `DEFAULT_CENTER`. The
  page holds the map up to 1.5 s for the answer; a later one still moves it
  unless someone already has. Mock mode knows only its accounts' cities
  (`sampleHome` in `api/sampleConditions.ts`; a test checks). The zones feed
  (`internal/avalanche`) adds Crested Butte's own layer to the national one,
  since CBAC keeps itself off it; if CBAC's layer fails, the national layer
  is served alone. `Plan.avalanche_forecast` /
  `Plan.weather_forecast` (JSONB columns) are still unused: saving the route
  forecast into the plan at sign-off is the natural next step.
- **One forecast card, two places.** The Route planner's weather on the
  route and the Conditions map's point popup are the same card: `ForecastHead` and
  `ForecastFoot` (`frontend/src/components/ForecastCard.tsx`) around
  `ForecastChart` (`ForecastChart.tsx`, wording and window math in
  `frontend/src/map/forecastChart.ts`). The chart runs from 72 hours before
  an anchor to 72 after it, in six 24-hour columns with the anchor's on the
  well: the day's midnight on the Route planner, now on the Conditions map. It draws snow every
  three hours (rain grey, at ten times its depth, and the key says so), the
  totals for the 72 hours before, the anchor's 24, and the 48 after,
  temperature against a dashed 32 °F, and the top gust and its direction
  along the foot; hovering reads off an hour. Both backends answer an
  `hourly` series (columnar arrays, local times, `openmeteo.Hourly`) for
  it, and the head's sentence is summed from those same hours so the two
  always agree. Change the card in one place and both follow.
- **The Route planner** (`#/route-planner`, `frontend/src/pages/RoutePlannerPage.tsx`,
  in the top bar after Conditions) is where a route is worked out before a
  trip exists, in the Conditions page's frame. The product is a trip planner
  and logbook first, but covers the weather and route tools tourers open
  other apps for, so they feed a trip rather than stand alone. A tool strip
  over the map (Route, Slopes to avoid, Check-in, and Turnaround) says what
  a click does; after one area or pin it goes back to Route. There's one
  route: Draw a new route removes it at once (Undo brings it back) and
  starts a new one, Delete route removes it, and a file (GPX, KML, or
  GeoJSON) can stand in for it. While drawing, Escape takes back the last
  point (Terra Draw's own cancel key is off; Cancel drops the line).
  Undo (in the strip) takes back any change to the map, a burst of changes
  as one step; the drawing hooks take a `reset` to redraw a restored shape.
  Touch screens (`pointer: coarse`) say Tap, and get Remove a point, since
  removing one takes a right-click on a desktop. Map labels print times
  in 24-hour form, as the rest of the app does, though the browser's own
  time input may show 12-hour.
  Under the map, at full width: the figures and the actions (Download GPX
  and Start a trip), then the profile and the lists (`AreaList`,
  `CheckInList`, and the turnaround's name and time) beside the day and the
  forecast card. The map zooms with Ctrl or ⌘ and scroll, as Plan's does,
  since the page scrolls past it. Everything is kept in this browser only
  (`api/routePlanner.ts`, `coldsmokelabs.route-planner.v1`) until Start a
  trip, which opens New trip (`#/trips/new/route`) with the day, and the
  state and center from the forecast zone at the route's start (the zone
  polygons when they load, else the centers' boxes when they point to one
  center, a smaller box inside a larger one winning; `placeOfRoute`).
  Creating the trip saves the route as its planned route and writes the
  areas, turnaround, and check-ins into its Plan draft. Weather lives here,
  not in Plan: Plan records what the group reads. **The planner is the only
  map editor for a trip, too**: `#/route-planner/<tripId>` (Plan's
  Conditions source line, Route and terrain's link under the map, and
  "Draw it on the map" all open it, in the same tab so Plan can't autosave
  old map items over it) edits the trip's route and its plan's map items,
  with the trip day's forecast and Back to the plan. It saves as it goes
  through a `PlannerStore` (`tripStore`): the route to `trip_routes`, the
  slopes to avoid, turnaround, and check-ins into the Plan draft (the
  turnaround's name and time are Plan's turnaround point and time); on its
  own the planner uses `sketchStore`, the browser. Plan shows the map
  read-only (it can rename and remove the slopes to avoid, check-ins, and
  turnaround, but not move them), and keeps only the route file row (Add, Replace,
  and Remove). The planner's classes are `.planner-*`; `.rp-*` belongs to the
  route profile. The weather on the route is
  `frontend/src/components/RouteWeather.tsx`: the route's profile (with
  whatever the page puts under it) beside the forecast card at one of three
  points on the route, picked by chips (Summit, Mid-route, and Trailhead;
  the profile marks them solid, half, and hollow, and the picked one
  larger). For a trip's route,
  `GET /api/trips/{id}/routes/planned/forecast`
  (`internal/httpapi/route_forecast.go`, `internal/openmeteo/day.go`) places
  the trailhead (the first position with an elevation), the summit (the
  highest), and mid-route (halfway between them in elevation, where the
  route first reaches it, interpolated between the two positions either
  side), and asks Open-Meteo about the trip's day (`trips.start_date`, or
  today) at all three in one request; for the planner's own route, the
  browser places the same three points (`placeRoutePoints`) and sends them
  to `GET /api/conditions/route-forecast?date&trailhead&mid_route&high_point`
  (each `lat,lon,elevation_m`; under `/api/conditions`, so the same per-user
  limits apply). Either way, Open-Meteo is asked for each hour from 72 before the day's
  midnight to 72 after (as far as the 16-day forecast reaches; the chart
  says "Beyond the forecast" past that), plus the day summed up (high and
  low, snow and rain on the day and in the 72 hours before, and the wind
  and freezing level through touring hours, 06:00 to 18:00). The highest of
  the three freezing levels is drawn across the profile. The profile is
  drawn from the route itself, so the backend's distances must match
  `routeProfile`'s (same haversine radius; the Go and Vitest tests place
  the points on the same route). The trip's endpoint needs trip access; the
  planner's, only a session. Past 16 days out it
  answers `too_far` with the date the day comes into range, without calling
  Open-Meteo. Mock mode places the points with `api/routeForecast.ts` and
  makes up a storm hour by hour (`sampleConditions.ts`). The freezing level
  used to be a band of its own, with a second request; mid-route replaced
  it when the chart came in. The card lived under Plan's Route and terrain
  map until the Route planner took it.
- **No trips rail.** The lists and a trip each take the full width; a
  trip's header links back to the table (All trips).
- **The Conditions page adds Open-Meteo at a clicked point and two station
  layers.** A click opens a popup on the map
  (`frontend/src/components/PointForecastCard.tsx`, rendered into a MapLibre
  popup through a portal) with the forecast card at one elevation: the
  ground at the point, read from the maps' z13 terrain tiles
  (`pointElevation` in `frontend/src/map/terrainElevation.ts`). `GET
  /api/conditions/forecast?lat&lon&elevation_m` (`internal/openmeteo`) asks
  Open-Meteo once, with `past_hours=72` and `forecast_hours=72`, splits the
  hours at now (72 from the end), and answers every hour (`hourly`, for the
  chart) and each 24 hours summed up (`periods`, six of them: snow, rain,
  high and low, an icon from the weather codes, snow and rain, and cloud
  cover, the strongest gust and where the wind mostly blows from, and the
  highest freezing level). The card's head has the next 24 hours' icon,
  the elevation, the temperature now (`temp_now_f`, the only reading for
  now), and the snow either side of now in words. The past hours are the
  model's own run, not measurements; the shared foot says totals are
  summed from forecasts, not measured. That foot is also what Open-Meteo's
  CC BY 4.0 licence requires next to its data: the "Weather data by
  Open-Meteo.com" link, a link to the licence, and a note that we changed
  the data (summed it). Keep all three if you trim it. The map's card
  has no elevation chips: ridge and valley belong to Plan's route, and an
  earlier stack of bands around the point was dropped for simplicity.
  Without an elevation the backend uses Open-Meteo's elevation lookup. The adjustment is for temperature, and
  so rain or snow; precipitation totals stay the model cell's. Open-Meteo
  sometimes leaves a request hanging, so the client times out at 8 s and
  retries once. There was a coloured forecast grid overlay and then a 7-day
  table; both were removed in favour of the popup. The map's SNOTEL chip
  sits in its control row, with no key under it (a `ConditionsKey` panel
  was removed). Road weather is hidden on the page
  for now; its endpoint and client are unchanged. Everything is proxied and
  cached in memory by the backend (`internal/httpapi/conditions_layers.go`),
  open to anyone signed in, and nothing is stored.
  `GET /api/conditions/snotel` reads SNOTEL straight from NRCS AWDB
  (`internal/snotel`): the station list (cached a day, served stale while
  AWDB is down) and two days of hourly SWE, depth, and temperature for the
  stations in view. `GET /api/conditions/road` is state DOT road weather
  (`internal/roadweather`): a `Provider` per state, and only Caltrans's
  keyless CWWP2 so far. Other states are deferred until their keys exist;
  `docs/conditions-data-sources.md` has what was found about each, the plan
  for adding them, and a deferred SNOTEL fallback for NRCS outages. Mock
  mode serves made-up data (`frontend/src/api/sampleConditions.ts`).
- **A trip's place is its state and its avalanche center.** Profiles keep
  a city and any of the 50 states; trips are planned only in the 14 states
  where an avalanche center has a forecast zone
  (`frontend/src/api/avalancheCenters.ts`). The list is every center in the
  Avalanche.org API's map layer, plus Crested Butte, which keeps itself off
  that layer; ids are the API's `center_id`, lowercased (Central Oregon is
  `coaa`, though the center writes COAC). A center is offered in every state that holds at
  least 10% of one of its zones, measured from the zone polygons against
  Census state boundaries, so Oregon gets NWAC (Mt Hood) and Nevada the
  Sierra Avalanche Center. Don't use the layer's `state` field for this:
  it's the one state a center "largely operates in" (Island Park, mostly in
  Idaho, says MT). A state's own centers come first and the first is the
  default; neighbors' centers follow. Nothing re-derives the list; to
  refresh it, redo that measurement. New trip fills the center in from the
  state; the planner can pick another center in that state, or N/A, which
  saves null. `trips.avalanche_center` holds the center's
  id; the backend checks the id, and that the center covers the trip's
  state, against its own copy of the list
  (`internal/httpapi/avalanche_centers.json`), and a Vitest test fails if the
  two copies differ, so edit both. The trip header and the collapsed Trips
  and Community rows show the center's abbreviation beside the state
  (`components/TripPlace.tsx`); the graphite cards' headers show only the
  state. Beside the roses, in Plan's card and in an expanded trip report, it
  reads "Avalanche center CAIC", the abbreviation linked to the center's own
  site. Nothing calls the center a forecast: the app carries no center's
  forecast, and "CAIC forecast" beside the roses would suggest they came from
  one. Plan's Conditions section's prompt links the trip's center ("Start with
  today’s avalanche forecast at CAIC."), or avalanche.org when the trip has none. Under that
  prompt, in its well, a card (`components/CenterRatings.tsx`, logic in
  `api/centerForecast.ts`) shows today's ratings from the same Avalanche.org
  map layer the Conditions map uses (`getCenterZones`, the layer cut to the
  trip's center): the zone the planned route starts in, or every zone of
  the center (four, then "Show all"), with the standard travel advice for
  the highest rating and a button to the full forecast (the zone's page
  when the route picks one). An arrow at its top right folds it to its
  title and the lead rating; the choice is kept in this browser
  (`coldsmokelabs.center-ratings.folded`) for every trip. It's a glance that sends people to the
  forecast, not a forecast, so it never fills in Plan's danger pick.
  Under it (and in its place when the trip has no center), a quiet line
  says to read the full forecast, talk it over, and not let the app stand
  in for avalanche training and judgment; it stays when the card is folded.
  Avalanche.org asks that ratings expire, and the layer's dates are UTC
  with no zone mark: past `end_date`, a rating and its advice read as No
  rating. The card doesn't take the feed's rating as "today's": centers
  publish at different hours (most in the morning for that day, CAIC at
  4:30 p.m. for the next), so a rating speaks for the trip when noon of
  the trip's day, on the zone's clock, falls between its issue and expiry
  (`ratingFit`). Then it's titled for that day; otherwise "Current
  ratings," with a note giving the rating's window, and a past trip gets
  no card. Its times are on the zone's clock (`zoneClock`), as on the
  Conditions map, and it checks expiry each minute. A signed-off plan's
  card is titled with the sign-off time. The zone picker fills zones as
  the map does (`zoneFill`), never in an expired rating's color. Mock mode
  makes up two zones per center (`sampleCenterZones`), though the
  Conditions map's zones still need the backend. Everything New trip asks (name, place, center,
  date, and start time) stays editable: "Edit details" in the trip header
  opens the same fields (`components/TripDetailsFields.tsx`) and sends
  them all to `PATCH /api/trips/{id}`, which keeps any field a body leaves
  out and checks the result whole, as `createTrip` checks a new trip. The State list ends with **Other**: the planner types the place
  (a state with no center, a province, a country) into `trips.state_other`
  which is shown wherever a state would be (`placeName` in
  `api/states.ts`). Such a trip has no state and no center; the API refuses
  both together, and so do the table's constraints.
- **One trip is one day.** The forecast, the problem roses, and the
  turnaround are a single day's, and so is a field book page, so a
  multi-day outing is a trip per day. New trip asks for a date and an
  optional start time (`trips.start_time`, local clock "HH:MM" text, no time
  zone), shown with the date as "Nov 28, 2026 · 06:30"
  (`formatTripDay` in `api/format.ts`). There's no end date. A
  "Plan the next day" action that copies the group, place, center, and route
  into a new trip is the intended follow-up.
- **Community reads from the database; owners share from Reflect.** It's
  behind `COMMUNITY_ENABLED` (off by default, and unset in production until
  it's ready). Off, `requireCommunity` answers 404 for
  `/api/community/trips`, `/api/users/...`, and `/api/trips/{id}/share`,
  and `/api/me`'s `features.community` (`useCommunity` in `api/auth.ts`)
  hides the Community tab, public profiles, Reflect's Private / Shared
  switch, and the copy that mentions them. Local dev and mock mode turn it
  on; `VITE_MOCK_COMMUNITY=0` shows mock mode with it off. The Terms and
  Privacy Policy describe Community and public profiles only while it's on;
  since they're open to anyone, they read the flag from the public
  `GET /api/auth/options` (`community`) when no one is signed in, and read
  as if it's off until that answers. The
  Trips page has Your trips and Community tabs (`#/trips`,
  `#/trips/community`), each one sortable, filterable table whose rows open
  into a trip report. Your trips opens with every row's report expanded
  (once the trips arrive; each report still loads only as it nears the
  screen), and Community with every row folded. `GET /api/community/trips`
  (`internal/httpapi/community.go`) lists trips with a `trip_shares` row that
  are submitted (status `submitted`; trips in Plan, Tour, or Reflect stay
  private even with one),
  with their routes and raw field record, and the browser builds the field
  record (`frontend/src/api/community.ts`). Every phase ends on the same
  phase foot (`frontend/src/components/PhaseFoot.tsx`: what moving on does,
  and Sign off plan, Go to Reflect, or Submit), and Reflect's holds a
  Private / Shared switch. Before Submit the switch is only the choice
  ("Submit and share"), since the API refuses to share an unsubmitted trip;
  after it, the switch shares or unshares at once through
  `PUT`/`DELETE /api/trips/{id}/share` (`internal/httpapi/share.go`), and
  saving the reflection refreshes a shared trip's summary. Only
  the owner can change it (a member gets 403), sharing needs the trip
  submitted (409 otherwise), and making it private deletes the row, so a
  later re-share gets a new C-number. A share row holds the summary the
  browser assembles (`frontend/src/api/share.ts`): the plan's forecast
  danger, described problems, party size (never names), and the lesson
  learned. The forecast danger is one 1 to 5 rating for the day, picked in
  Plan's Conditions section (`forecast_danger` in the draft, `DANGER_LEVELS` in
  `api/planForm.ts`) and shared as that number (`trip_shares.danger_level`,
  1 to 5); the app shows only its name ("Considerable", `dangerLabel`),
  never the number. A plan without one shares null, which the table shows
  as a dash. Per-band ratings are
  a possible next step. A shared trip's place is its state and center, as on
  Your trips. Saving the reflection while shared
  refreshes the summary, keeping its code and share date. "Shared by" links
  to the author's public profile (`#/u/<username>`,
  `GET /api/users/{username}`, `PublicProfilePage.tsx`), which never includes
  an email. Both need a session. Mock mode keeps your shares in its stored
  database and lists them with the test accounts'.
- **Test data: one source for mock mode and every database.** Four test
  accounts (`test_kowalski`, `test_whitfield`, `test_okafor`, and
  `test_lindqvist`) and their trips live in `frontend/src/api/testData.ts`
  (built from `sampleCommunity.ts`). Mock mode serves them directly, and
  `npm run seed:sql` writes the same rows to `backend/db/seed/test_data.sql`;
  a Vitest test fails if the committed file is stale. Accounts are
  `users.is_test` (badged "Test account"), `@example.com`, and passwordless,
  and every ID starts `7e57`. The seed replaces earlier test data each run,
  and `remove_test_data.sql` deletes it: `make test-data` and
  `make test-data-remove`, for local Docker only: by the user's choice, the
  cloud databases never get test data. Docker Compose's `seed` service
  loads it into a local database that has no test accounts yet.
  `make db-reset DB_URL=... CONFIRM=<host>` (`backend/db/reset.sh`) wipes a
  cloud database and rebuilds it, empty, from the migrations. Their monograms all read "T", from the prefix. A personal test
  account, `gnarls_von_powderborne` (`frontend/src/api/personalTestData.ts`),
  rides in the same seed with one trip in each phase, full plans, and every
  kind of entry, every pin on a vertex of its line (a test checks). It's the
  one test account with a password, committed only as its Argon2id hash.
  Re-seeding replaces the test accounts, which signs them out. Map areas
  must keep to six decimal places: Terra Draw silently drops anything more
  precise.
  Your own trips' reports are assembled in the browser
  (`frontend/src/api/tripReport.ts`) from the routes, field record, reflection,
  and the browser-stored Plan draft, so they inherit the Plan caveat above.
  The Your trips table loads every trip's report up front to fill its Problems
  and Field record columns (`useOwnSummaries` in
  `frontend/src/api/tripLists.ts`): about five requests per trip, fine at this
  scale, and the thing a summary endpoint would replace.
  Mock mode also seeds generated planned and recorded routes for its sample
  trips (`frontend/src/api/sampleRoutes.ts`), once per stored mock database.
- **The demo needs no account** (`frontend/src/api/demo.ts`). The
  landing's Try the demo (or any `#/demo` link) runs the whole app on the
  mock API, picked when the page loads, with production's flags: Runout
  modeling, but no Community or Plan check. The demo's Runout modeling is
  fixed (`api/demoVertex.ts`): the Red Lady Bowl planned route, with no
  link to the Route planner, opened on one problem (a persistent slab,
  D3, on E slopes) every time, and every run answered, after the mock's
  few seconds, by one real Flow-Py run of that problem on that route
  (`api/demoVertexRun.json`; `demoVertex.test.ts` checks that they agree,
  so replace all three together). Its guide card says so. It lasts for the tab
  (sessionStorage); entering, leaving, and Start over reload the page, so
  the two APIs never mix. Its four trips (`api/demoData.ts`), one in each
  phase, sit on fixed Saturdays from January to March 2025, so nothing
  reads as a forecast for a coming day, and their sheet numbers follow the
  days. Each has at most one of each map item, and every kind shows on one
  of them (a test checks); the text is short on purpose, so there's little
  story to pick apart. Berthoud Pass's route was drawn in the Route planner
  (`api/berthoudRoute.ts`); Loveland Pass's is the usual ridge tour, traced
  onto the terrain tiles with a GPS track made from it
  (`scripts/make_loveland_demo.mjs`, which writes `api/lovelandRoute.ts`);
  Red Lady Bowl (`api/demoRedLady.ts`) is the user's own track, cut down by
  `scripts/make_red_lady_demo.py`; Teton Pass's route was drawn in the Route planner in
  the valley west of the pass, and its GPS track is made from it
  (`scripts/make_teton_demo.mjs`, which writes `api/tetonRoute.ts`). Both generators read the AWS Terrain Tiles
  over the network and seed their random numbers, so a rerun writes the
  same file. The demo trims the test account's trips rather than changing them.
  A fresh demo database writes its Plan drafts over any older ones. Everything it keeps sits under
  `coldsmokelabs.demo.*` (`demoKey`, used by `planStore`, the snow profile
  drafts, and the Route planner), so it never touches a real account's
  drafts in the same browser. New trip works: a trip made in the demo lives in
  the demo's browser database with the sample trips, and Start over clears
  it. Weather and SNOTEL are the mock's made-up
  data and say so; the avalanche zones are real, from the one public route,
  `GET /api/demo/avalanche-zones` (the same cached handler). Graphite guide
  cards (`components/DemoGuide.tsx`) sit atop Trips, each phase, Conditions,
  and the Route planner, each shown until closed; Start over brings them
  back. Nothing the demo does is counted yet.
- **Search sees one page.** Every screen is a hash route, so search engines
  index only the landing page at `/`. Its head tags (description, canonical,
  Open Graph, and the `WebSite` JSON-LD) live in `frontend/index.html`, not
  in React, because link-preview crawlers don't run JavaScript. With no path
  routes, the Worker's assets use `not_found_handling: "404-page"`
  (`frontend/public/404.html`), so unknown paths answer a real 404; adding a
  path-based route means switching back to `"single-page-application"`. The
  landing images, preview card, and favicons are generated by
  `marketing/web/make_web_images.mjs` from sources outside `public/`. The
  dashboard steps (Search Console, Bing, and the `www` redirect) are tracked
  in `docs/launch-seo-checklist.md`. The 32-character `.txt` file in
  `frontend/public/` is the IndexNow key, not a stray file: `make indexnow`
  submits the landing page to Bing and the other IndexNow engines after a
  deploy that changes it.
- No production frontend build/Dockerfile yet — only the Vite dev-server
  image (`frontend/Dockerfile.dev`).
- `go.sum` and `backend/internal/db/` (sqlc-generated) are the only backend
  artifacts *not* meant to be hand-edited; `internal/db/` is gitignored and
  regenerated by `make sqlc` / the backend Dockerfile's first build stage.
  `backend/.dockerignore` keeps a checkout's own copy out of the image, so
  a deploy always compiles freshly generated code. A local copy still goes
  stale for `go build` and the tests: rerun `sqlc generate` after pulling
  query or migration changes (a deploy of the clean-slate schema failed on
  exactly this before the ignore existed).
- **One trip map, built up through the phases.** The route files
  (`trip_routes`) stay exactly as imported; a trip's own entries are drawn
  over them as labelled pins (`frontend/src/map/useRecordPins.ts`), from the
  points stored on the entries themselves (`observations.latitude/longitude`,
  `snow_profile_tests.latitude/longitude`). Pins within 24 px of each other
  on screen (a pit and its imported tests share one point) stack their
  labels in a column beside them, each with a leader to its dot, restacked
  on zoom and kept inside the map (`frontend/src/map/pinStack.ts`). Nothing is written into the route
  GeoJSON, so replacing a route keeps every pin, and each phase adds its own
  layer. On Tour, the map in the entry form
  (`frontend/src/components/TripMap.tsx`) is the trip map, and an entry's
  place is only its point: the form has no place name or "why it matters"
  (both were dropped as redundant with the map and the entry's own text).
  It's open when
  there's something to draw, and folded behind "Place this entry on a map"
  when there isn't (no arbitrary empty map by default), with each route
  file in a small row below it (Replace, Remove). It
  shows the planned route, any recorded track, and every placed entry, and a
  click places the entry being written, so the record accumulates on that one
  map. There's deliberately no separate trip map card, and no "use my
  location". Reflect's Summary always shows the full map (track over plan,
  with the pins); the trip reports show the same pins.
- **Field record entries can be edited and deleted** from Tour's record
  (`PUT`/`DELETE /api/trips/{id}/observations/{entryID}` and
  `.../snow-tests/{entryID}`, scoped to the trip, so another trip's entry ID
  is a 404). Anyone on the trip can, as they can add entries, and a
  submitted trip's record stays editable, as its reflection does. An edit
  replaces the whole entry; leaving out the time keeps the entry's own, and
  the browser carries over whatever else the JSON column holds. Edit loads
  the entry into the "Add to the field record" form, setting aside what was
  being written there (and not writing an edited profile over the browser's
  profile draft) until it's saved or cancelled. The kind can't change. Codes
  count the record, so deleting OBS-01 renumbers the rest; Reflect links
  entries by ID and drops deleted ones. Elevation is stored to a tenth of a
  metre so whole feet read back as entered.
- **An avalanche observation has details and an outline.** With the type
  Avalanche, Tour's form asks (all optional) its type (Plan's
  `PROBLEM_TYPES`, so it can be set against the plan's problems), trigger,
  destructive size, when it ran, aspect, slope, crown depth, and whether
  anyone was caught, and "Outline the avalanche" draws one polygon on the
  entry map, crown to toe (`map/useDrawOutline.ts`, Terra Draw, red, not
  the plan's grey hatching). The form is kept short on purpose: type, size,
  and trigger are dropdowns up front; when it ran, aspect, slope, and crown
  fold under More details (open when an entry has any); and People is one
  "Someone was caught" box that reveals how far, so unticked records
  nothing. It once had a chip row per field and a compass, which ran to two
  and a half phone screens. The outline's button is dashed, with the red
  key, so it reads as a step of its own. It all rides in `observations.data.avalanche`
  (`api/avalanche.ts`); no migration. The outline's start zone, toe, and
  length are read from the terrain tiles around its edge when it's drawn
  and saved with it, and an outline with no point puts the entry's pin at
  its start zone. Every map that shows the record's pins draws the
  outlines too (`useRecordOutlines` in `useRecordPins`). These are the
  observed paths the Vertex engine could one day be checked against.
- **A snow profile can be imported from SnowPilot** (Tour's Snow profile
  form, Import from SnowPilot; `frontend/src/api/snowpilotImport.ts`). It
  reads both of SnowPilot's downloads, CAAML v6 and its own
  `<Pit_Observation>` XML, in the browser, through a small XML reader of our
  own (`api/xmlRead.ts`), since the Vitest tests run in Node with no
  DOMParser. The file fills the form, to check before it goes in; nothing
  is sent until Add to record. The pit's stability tests ride in the draft
  (`ProfileDraft.tests`) and go in as their own snow tests, at the pit's
  place and time. The editor keeps one hardness per layer, so a range keeps
  its top and the comment notes the rest. SnowPilot's XML carries the
  observer's name, email, and phone; the reader never touches that element,
  and a test checks. Its quirks: its CAAML writes latitude first under a
  CRS84 `srsName` (which means longitude first), and its air temperature is
  °F labelled `degC` (not read). The fixtures in `frontend/test/fixtures/`
  are two of the user's own pits with the observer removed.
- **Plan shows what the planner drew on the trip map.** Route and terrain
  leads with the Route field, where the planned route goes in and the trip
  map sits, read-only, with a link to draw in the Route planner. Under it
  are the slopes to avoid (grey hatched areas, coded AREA-01, AREA-02, ...), the
  turnaround (a solid TURN pin labelled time first), and the check-ins
  (optional spots to stop, regroup, and reassess: white diamonds coded CHK-01,
  CHK-02, ...; `useCheckInPins`), listed under the map. Plan can rename or remove
  each one (the turnaround's name is the Turnaround point field), but only
  the planner moves them. While one is missing, a small grey link in its place
  invites drawing it, opening the planner on that tool
  (`#/route-planner/<tripId>/<areas|check-in|turnaround>`). All three are stored in the Plan draft
  (`avoid_map_areas`, `turnaround_at`, and `check_ins`), so they share its
  browser-only caveat. Reflect's map shows them too, read-only, under a
  Plan toggle in the map's control row that hides everything planned
  (route, slopes to avoid, turnaround, and check-ins) and leaves the
  recorded track and the field record. Tour's map doesn't show them yet. Areas are drawn with Terra Draw
  through `frontend/src/map/useDrawAreas.ts`, which the caller feeds and
  which reports changes back. Terra Draw can't dash a polygon outline, so the hook
  sets the dashes on Terra Draw's own outline layer (`areas-polygon-outline`).
  A Terra Draw upgrade that renames that layer turns the edges solid.
- **A planned route can be drawn by hand** instead of adding a file, in
  the Route planner (Plan's `RoutePrompt` "Draw it on the map" opens it on
  the trip; `TripMap`'s own drawing tools are now unused by Plan). `useDrawLine` (`frontend/src/map/useDrawLine.ts`) draws and
  reshapes it, and `useTripRoutes.saveDrawn` saves it to `trip_routes` like
  an import, with terrain elevations filled in. The line keeps its points as
  drawn in `properties.drawn_points` (`frontend/src/api/drawnRoute.ts`), since
  the saved line is densified to 20 m; that property is what makes a route
  reshapeable, and imported files never carry it. Terra Draw never draws the
  finished line, only its points while reshaping: `useRouteLayers` does, so
  it looks exactly like an imported plan. Two Terra Draw gotchas: feature ids
  must be UUIDs (anything else is dropped without an error), and midpoints
  only drag with `midpoints: { draggable: true }` (plain `true` inserts on a
  click, and a drag pans the map). A trip map with nothing on it opens on
  `DEFAULT_CENTER` at `DEFAULT_ZOOM` 13 (`frontend/src/map/PickMap.tsx`); the
  trip's state and region are meant to choose the spot later. The Route
  planner already does: opened on a trip with nothing drawn, it fits the
  trip's avalanche center's whole area (`CENTER_BOUNDS`, no closer than
  zoom 9), as the Conditions map does from Plan, and falls back to the
  profile's city for a trip with no center.
- **One route prompt, one rule.** `RoutePrompt` (the boxed invite above the
  map) asks for the routes a phase expects that the trip lacks: Plan expects
  the planned route; Tour (in the entry form, above its map) and Reflect
  expect both, so normally Tour asks only
  for the GPS track and Reflect asks for nothing. With neither in, Tour and
  Reflect ask for both. Once a route is in, its file sits in a small row
  under the map (Replace, Remove). Reflect's decision points are the intended
  next layer. Mock mode places the Loveland Tour trip's entries
  on its track (`sampleTrackPoint`); other sample trips still bake their
  field record into the track as waypoints.
- **The Vertex engine: the planned route's avalanche paths** (`POST`/`GET
  /api/trips/{id}/routes/planned/runout`, `internal/httpapi/route_runout.go`,
  `internal/runout`, and `flowpy-service/`). The Vertex engine is a
  product of its own, separate from Buddy Check, which is one of its
  clients (`docs/roadmap.md`, "Who we build for"). Its page is Vertex,
  titled **Runout modeling** in the top bar and on the page (the code
  keeps the Vertex name; `#/vertex`; the old `#/flowpy-playground` still opens it, and its
  browser copy moved from `coldsmokelabs.flowpy-playground.v3` to
  `coldsmokelabs.vertex.v1`). **No screen calls the trip
  endpoints now**: Plan's Avalanche paths panel (`RunoutCheck`) was removed
  once Vertex (below) took over trying the model, so the
  model is seen only there. The endpoints, `route_runouts`, and their tests
  stay for when a trip check comes back. A run takes minutes, so POST
  starts a job and answers 202, and GET reads the trip's one stored run
  (`route_runouts`, keyed by trip). The run reads the planned route from
  `trip_routes` and the problems and terrain exposure from the stored Plan
  draft, so it sees the plan as last synced. `internal/runout` turns each
  distinct problem into a Flow-Py run (its aspects, from the rose's cells
  with the bands dropped, since there are no treeline elevations yet, and
  the alpha angle and energy cap of its size class, D1 to D5: the largest
  size named, rounded up, one class larger for a persistent or deep
  persistent slab; `SizeClass`, copied in `api/runoutModel.ts`; a loose
  problem also starts from 35° and a wet one spreads at exponent 12, sent
  with the run, `Model.RunFor`). There's
  deliberately no run over general steep terrain, by the user's choice: a
  check answers only where the named problems reach the track, so a plan
  with no problem has nothing to run (409). The service reads 10 m
  USGS 3DEP over the route plus 1.5 km (public COGs, by range requests, all
  50 states; not the AWS Terrain Tiles the maps use) and aims everything at
  the track: the route plus a buffer (10 m either side by default). Three
  rules keep the answer to what matters: before Flow-Py, only release cells
  whose path can reach the track over the ground between, by Flow-Py's own
  energy rule under its speed cap (`need_height`, a Bellman-Ford back from
  the track, not Dijkstra, since a drop lowers the energy a path needs);
  after it, only the cells with the energy to go on to the track (no flow
  down the far side of a crest, no runout past the track, nothing that
  stops short); and only the paths that touch the track. It answers those
  paths as polygons with where the route crosses them, and the route's own
  stretches on 30°+ slopes. Every setting (alpha angles, margin, Flow-Py's
  exponent, flux threshold, and energy cap, the release slopes, and the
  track buffer) is a `runout.Model`; `DefaultModel` and the service's
  `app/model.py` hold the same defaults, so change both. The accounts in
  `RUNOUT_TUNERS` (`gnarls_von_powderborne` on Innovate, `*` for every
  account in production, Compose, and `make dev-backend`) get **Vertex**
  (`#/vertex`, `pages/VertexPage.tsx`, in
  the top bar for them only): the model with no trip. Its route is the Route
  planner's own (kept in the browser; the page links there to draw or load
  one, as `#/route-planner?from=vertex`, which gives the planner a Back to
  Runout modeling button, as a trip's planner has Back to the plan), and up to 8 problems (one run each, each a map layer in its own
  colour with its own toggle), the settings, and the filters are set on
  the page and sent whole to `POST /api/vertex/run`
  (`internal/httpapi/vertex.go`; 404 for anyone else). Each engine shows
  only the settings it reads: com1DFA settings only for com1DFA, and the
  spread (exponents and flux limit) only for Flow-Py and AvaFrame
  (`specsForAll`). The findings fold under their summary line. Each
  tester's last run is kept in memory only (one backend instance), and the
  page keeps its inputs and last finished run in the browser. The page
  shows only what changes the run: no terrain exposure (it judges as
  "avoid"), only the problem's size class's alpha and energy cap, and the
  route's own 30°+ stretches as a map toggle, off by default. The settings
  (`components/RunoutModelSettings.tsx`) are sliders grouped by what they
  do, each from smaller paths (blue) to larger ones (red) with larger
  always to the right, so the alpha angle, spread exponent, flux limit, and
  gentlest release slope run backwards. The trip POST also takes a tuner's
  `model`; anyone else who sends one gets 403. A trip run
  keeps the model it used (`route_runouts.model`, migration 0004, NULL for
  the default) and is judged stale under it. The defaults are a first pass:
  the per-size values, exposures, and a thin snowpack still need deciding
  (`docs/avalanche-path-model.md`, "Settings still to decide"). The input
  hash covers the route, the runs, the model, and
  `runout.ModelVersion` (bump it when the model changes); the exposure is
  left out, because the rules (`runout.Findings`) are applied on every read:
  avoid flags every steep stretch and every path crossed; limited flags the
  problems' aspects and paths, and any stretch of 35° or more; committing
  warns, instead of flagging, on the problems' aspects and paths only. A
  stored run is matched to the problems by alpha and aspects, not by id, and
  GET says `stale` once the route or the problems no longer match. POST
  answers 409 while the backend is still filling in the route's elevations,
  since that fill densifies the lines and so changes the hash. Speed is
  the limit: Flow-Py is pure Python. The Red Lady Bowl plan with one problem
  (two runs) took 6.5 minutes on one core (`flowpy-service/README.md`), so the
  backend runs one request at a time, gives it 30 minutes, and lets each
  user start 20 an hour. A request runs after the POST answers, so a
  backend container that sleeps (10 minutes without a request) cuts it off;
  the app's polling keeps it awake. The Worker hands the
  backend's requests to `flowpy.internal` to the `FlowPyContainer`
  (`standard-2`, asleep when idle) through an outbound intercept, which
  needs `@cloudflare/containers` 0.2 or later and `ContainerProxy` exported.
  It's behind `RUNOUT_ENABLED`; without `FLOWPY_URL` the routes answer
  404. It's on for Innovate and production (since December 2026). `RUNOUT_USERS`
  (comma-separated usernames, checked by `requireRunout`) can limit it to
  those accounts, everyone else getting 404; Innovate leaves it unset, so
  everyone there gets it.
  `/api/me`'s `features.runout` (`useRunout`) says whether the caller gets it,
  by the same rule (`runoutFor`), and gates the **Technical notes** too
  (`#/technical-notes`, `pages/TechnicalNotesPage.tsx`, in the top bar for
  those accounts only; anyone else is sent to the trips). A note reads like
  a post in the app's own style: a large masthead, prose on the stone
  ground, figures and tables in white hairline cards, lists as coded rows
  under a graphite rule, and a sticky white sheet card (contents that follow
  the scroll, reading progress, and the model's facts). TN-01 is
  the reader-facing side of `docs/avalanche-path-model.md`; keep the two
  agreeing when the model changes.
  `api/energyLine.test.ts` checks the numbers its figure and table quote.
  **The notes are hidden from every account for now**: `TECHNICAL_NOTES`
  (`api/auth.ts`) is false, which drops the top bar link and the running
  check's "How this works" link, and sends `#/technical-notes` to the
  trips. Set it to true to bring them back.
  Mock mode shows the notes with `VITE_MOCK_RUNOUT=1`. The running check
  links to TN-01 ("How this works"). The playground draws the paths with
  `map/useRunoutLayers.ts` and lists the findings with
  `components/RunoutFindings.tsx`, and polls while a run is out. Mock mode
  shows it with `VITE_MOCK_RUNOUT=1` and makes up a run's paths
  (`api/sampleVertex.ts`). Where the check is open to everyone (no
  `RUNOUT_USERS`), the Terms add USGS 3DEP and the modeled paths to the data
  that may be wrong, and the Privacy Policy says the server reads elevation
  files for the route's area (`runout` in `/api/auth/options`).
- **The Plan check** (`docs/plan-check.md`, the roadmap's major feature
  ahead of the model): did the group actually plan? `POST
  /api/trips/{id}/plan/check` (`internal/httpapi/plan_check.go`) reads the
  stored draft and answers findings: rules in Go
  (`internal/plancheck/rules.go`: empty required fields, the danger picked
  below the trip zone's current rating, and committing terrain on a
  Considerable day) and yes/no questions on the free text to Clef-flash,
  Cloudflare's decision model on Workers AI (`internal/plancheck/clef.go`,
  through `internal/workersai`, the REST API from Go, as email is; the
  container can't reach a Worker `ai` binding). It sends no names, only a
  head count. It never says a plan is good, doesn't block sign-off, and is
  meant to gate the path check and Buddy Check. Without
  `CLOUDFLARE_AI_TOKEN` (a Worker secret with the Workers AI permission),
  only the rules run and `text_checked` is false; the same happens when the
  call fails or its budget is spent. Behind `PLAN_CHECK_ENABLED` (on for
  Innovate, off in production, `features.plan_check`). No screen calls it
  yet. `go run ./cmd/plancheck plan.json` prints each question's
  probability, for setting `plancheck.Thresholds`. Before production: the
  Privacy Policy and Terms lines for Workers AI.
- **Telemetry is JSON lines on stdout**, which Workers Logs collects from
  the container (`backend/internal/telemetry`; `msg` names the event). Each
  upstream client is built with `upstream.Client(name, timeout)`
  (`backend/internal/upstream`), whose transport writes one `upstream` line
  per request (the upstream's name, endpoint, status, `duration_ms`, bytes,
  and `ok`). It never logs a query string, headers, or body; a path holding
  an ID gets a `FixedEndpoint`. A new upstream client should use it too.
  Sign-up writes a `signup` line at `code_sent` and `created`. No event
  carries an email, a username, or a user ID. `docs/telemetry.md` has the
  Query Builder queries, the SQL for sign-ups past Workers Logs' seven days,
  and when to add caching or a scheduled job.
- **Rate limits on the free upstreams, two layers, both in memory** (which
  assumes the single backend instance, as the auth limits do). Each
  signed-in user gets 60 requests a minute and 600 an hour across
  `/api/conditions/*` and the planned route's forecast, cached answers
  included; past that, 429 with Retry-After (`limitUpstreamReads` in
  `internal/httpapi/upstream_limits.go`). Each upstream client also has a
  `Budget` for the whole backend (`upstream.WithBudget`, fixed clock
  windows): Open-Meteo at 90% of its free tier (540 a minute, 4,500 an
  hour, and 9,000 a day, forecasts and place search together), and NRCS AWDB,
  Caltrans, and Avalanche.org at limits they don't publish. A spent budget
  fails the request before it's sent (`upstream.ErrOverBudget`), and
  `writeUpstreamError` answers 503 with Retry-After. **Over budget is never
  answered from a stale cache**, by the user's choice: the SNOTEL station
  list, road weather, and the avalanche zones still serve their last good
  copy when an upstream is down, but not when the budget is spent. Keep
  `%w` (not `%v`) when wrapping an upstream error, or the 503 turns into a
  502. The AWS Terrain Tiles and the email API have no budget: the tiles
  have no quota, and email sits behind the auth limits.
- No offline-first sync for field capture. Worth revisiting if this ever
  leaves cell coverage with real users — that's a client-side sync-layer
  problem, not a backend one.

## Git workflow

- The main checkout (`/Users/stephenhanzlik/ws/companion`) is the user's IDE.
  It stays on `main`. Never check out another branch there, and never commit
  there.
- Do all work in a git worktree, on a new branch from `origin/main`. The
  `/feat` skill (`.claude/skills/feat/SKILL.md`) has the steps.
- When the user says a `/feat` is "all done," finish it:
  1. Check that the PR merged (`gh pr view <number> --json state` reads
     `MERGED`).
  2. Check that its merge commit is on `origin/main` after a `git fetch`.
  3. Delete the worktree and the local branch.
  If a check fails, keep the worktree and the branch, and tell the user what
  you found.

## Where to look first

- `docs/roadmap.md` — the order of work, who each part is for, and the
  gates the path model must pass. Read it before you change the
  architecture, the path model, Buddy Check, or a screen's design, and
  check the change against its filter, its current phase, and its gates.
  Run `/roadmap-check` before a PR that touches any of those. PRODUCT.md
  carries the roadmap's rules as principles 6 to 8, so `/impeccable` sees
  them; keep the two agreeing.
- `README.md` — actual setup/run commands: the full-Docker path
  (`make up`) and the native inner-loop path (Postgres in Docker via Colima,
  Go/Node run natively via `make dev-*` for fast iteration).
- `backend/db/migrate/0001_init.up.sql` — the whole data model in one
  place, grouped by phase, with comments on each table; later migrations
  add to it.
- `backend/internal/httpapi/server.go` — the full route table.
