# ColdSmoke Labs

A backcountry trip companion: **Plan** (prepare), **Tour** (record observations and
snow profile tests in the field), **Reflect** (summarize, reflect, submit). Personal
project, not affiliated with or endorsed by any avalanche education organization.

![ColdSmoke Labs landing page: "Do the thinking before the skin track." over a snowy mountain photo, with an example trip overview card showing aspect roses](docs/landing.jpg)

<sub>Hero photo by [Doug Duffee](https://unsplash.com/@rareair) on [Unsplash](https://unsplash.com/photos/pine-trees-under-white-and-blue-sky-Glhx0spvqXI).</sub>

## Stack

- **Backend**: Go, `chi` router, `pgx`, `sqlc` for typed SQL (no ORM).
- **Database**: PostgreSQL. Structured tables for Trip/Plan/Observation/SnowProfileTest/
  Reflect, with JSONB columns where the shape is genuinely variable (snow test results,
  forecast payloads, checklists).
- **Frontend**: React + Vite + TypeScript, plain `fetch` against the REST API.
- **Local dev / test fixtures**: everything runs in Docker. Backend integration tests
  spin up a real, throwaway Postgres via `testcontainers-go` — no mocked DB layer.

## Requirements on this machine

Docker runtime is **Colima** (not Docker Desktop). Local toolchain (Go, Node, sqlc,
golang-migrate) is installed via Homebrew for fast native iteration; none of it is
strictly required — `make up` builds and runs everything inside Docker regardless.

```sh
colima start   # once per reboot / after `colima stop`
```

## Running it — two ways

**1. Full stack in Docker** (closest to how this would actually ship; no local
Go/Node/sqlc needed beyond Colima itself):

```sh
make up      # builds and starts postgres, migrate, seed, backend, frontend, frontend-mock
```

- Backend: http://localhost:8080 (health check: `GET /healthz`)
- Frontend: http://localhost:5173 (against the real backend)
- Mock frontend: http://localhost:5174 (the in-browser mock API: sample trips,
  Community reports, and routes; no backend needed, data kept in the browser)
- Postgres 18: localhost:5432 (user/pass/db: `coldsmokelabs`/`coldsmokelabs`/`coldsmokelabs`),
  with the test accounts loaded into a fresh database
- Flow-Py runout service: http://localhost:8001 (the planned route's avalanche
  paths; see `flowpy-service/README.md`)

```sh
make down    # stop and remove containers + the postgres volume

# The database is PostgreSQL 18, in the pg18data volume. The old pgdata volume
# (PostgreSQL 16, from before the migrations were folded into one) is left for
# branches still on the old migrations: docker volume rm coldsmokelabs_pgdata
# once none are.
make test    # run backend integration tests in a container (spins up its own Postgres)
make sqlc    # regenerate internal/db/ from db/queries/*.sql + db/migrate/*.up.sql, via Docker
make mock    # (re)start just the mock frontend on :5174; make mock-logs to follow it
```

Both frontends hot-reload: Vite polls the bind-mounted source, since Colima
sends no file events. After switching to a branch with different frontend
dependencies, refresh their `node_modules` with
`docker compose up -d --build -V --no-deps frontend frontend-mock`
(`make mock` does this for the mock frontend).

**2. Native inner loop** (fast rebuilds/hot reload — Postgres stays in Docker,
backend/frontend run directly on the host):

```sh
make dev-db        # postgres + migrate + seed only, detached
make dev-db-reset  # rebuild the local database from the migrations, with fresh test data
make dev-sqlc       # regenerate internal/db/ locally (needs `sqlc` installed)
make dev-backend    # go run ./cmd/server against localhost:5432, with live recompiles
make dev-flowpy     # the Flow-Py runout service in Docker on :8001, for dev-backend
make dev-frontend   # npm run dev — Vite HMR
make dev-mock       # frontend only on :5174, sample trips in the browser, no backend needed
make dev-test       # go test ./... locally (still needs Colima running for testcontainers)
make dev-db-down    # tear down the dev Postgres
```

Run `dev-db` once, then `dev-backend` and `dev-frontend` in separate terminals.

### Accounts

Trips are private to the account that made them, so the first thing the app
asks is that you sign in. Run `make test-data` and sign in as
`gnarls_von_powderborne` (ask for the password; it isn't in the repo), or
create an account: sign-up emails a six-digit code to confirm the address,
and "Forgot your password?" resets a password the same way. Locally nothing
is emailed; the code is written to the backend's log
(`docker compose logs backend`, or the `make dev-backend` terminal). Mock
mode (`:5174`) starts signed in, with no backend, and accepts the code
000000.

### Test data

Four test accounts (`test_kowalski`, `test_whitfield`, `test_okafor`, and
`test_lindqvist`) with six shared trips fill the Community tab and public
profiles. They're labelled as test accounts in the app, use `@example.com`
addresses, and have no password. A fifth, `gnarls_von_powderborne`, is one
you can sign in to: it has a trip in each phase with full plans, maps, and
field records. Its password isn't in the repo (only its hash is).

```bash
make test-data            # add (or refresh) them in the local Docker database
make test-data-remove     # take them out again
```

A fresh local database gets them automatically (Docker Compose's `seed`
service). The SQL is generated from `frontend/src/api/testData.ts`, the same data mock
mode shows; run `npm run seed:sql` in `frontend/` after changing it.

### Production and Innovate

There are two cloud environments, each its own Worker, containers, and Neon
database (PostgreSQL 18):

| Environment | Site                        | Database URL            | Deploy                     |
| ----------- | --------------------------- | ----------------------- | -------------------------- |
| Production  | `coldsmokelabs.io`          | `NEON_DATABASE_URL`     | `npm run deploy`           |
| Innovate    | `innovate.coldsmokelabs.io` | `INNOVATE_DATABASE_URL` | `npm run deploy:innovate`  |

Innovate is the testing site: open sign-up, with Community, the avalanche
paths, and the technical notes on, all of which production keeps off. The
feature flags are the `vars` in `cloudflare/wrangler.jsonc`, one block per
environment. Neither database gets the test data; that is for local Docker
only. Every Innovate response is marked `noindex`.

Deploy from `main` with a clean tree, Innovate first, then production once
the change works there. Each deploy (`cloudflare/scripts/deploy.sh`, run
from `cloudflare/`) applies any new migrations to its own database, builds
the frontend, and runs `wrangler deploy`; a failed migration stops it before
anything is deployed. Keep migrations additive, since the old backend runs on
the new schema while the deploy finishes. It needs golang-migrate
(`brew install libpq golang-migrate`) and the environment's database URL.

```bash
cd cloudflare
npm run deploy:innovate     # migrates INNOVATE_DATABASE_URL, then deploys
npm run deploy              # migrates NEON_DATABASE_URL, then deploys
```

Innovate also deploys itself on every merge to `main`, through Workers
Builds. Production never does: its Worker has no Builds connection, and the
script refuses to deploy production on Builds. The `coldsmokelabs-innovate`
Worker's settings (**Settings** > **Build**):

| Setting                        | Value                                          |
| ------------------------------ | ---------------------------------------------- |
| Git branch                     | `main`                                         |
| Root directory                 | `cloudflare`                                   |
| Build command                  | (none)                                         |
| Deploy command                 | `npm run deploy:innovate`                      |
| Non-production branch builds   | Off                                            |
| Build variables and secrets    | `INNOVATE_DATABASE_URL`, as a secret           |

On Builds the script downloads golang-migrate (a pinned release, checked
against its checksum), installs the frontend's packages, and deploys only
from `main`.

The database targets take a URL in `DB_URL`:

```bash
make db-version DB_URL="$INNOVATE_DATABASE_URL"   # current migration
make db-migrate DB_URL="$INNOVATE_DATABASE_URL"   # apply new migrations by hand
# Wipe and rebuild, empty, from the migrations. Refuses until CONFIRM
# repeats the database's host, which the first run prints.
make db-reset   DB_URL="$INNOVATE_DATABASE_URL" CONFIRM=<host>
```

Restart the backend after migrating or resetting by hand (redeploy): its
pooled connections keep statements prepared against the old tables.

To bring up Innovate the first time, create its Neon project on PostgreSQL
18, put its URL in `INNOVATE_DATABASE_URL`, then, in `cloudflare/`:

```bash
npx wrangler secret put DATABASE_URL --env innovate
npx wrangler secret put CLOUDFLARE_ACCOUNT_ID --env innovate
npx wrangler secret put CLOUDFLARE_EMAIL_TOKEN --env innovate
npm run deploy:innovate     # also creates innovate.coldsmokelabs.io
```

The backend reads these access settings from the environment:

| Variable          | Default                 | Meaning                                                                 |
| ----------------- | ----------------------- | ----------------------------------------------------------------------- |
| `COOKIE_SECURE`   | `true`                  | HTTPS-only session cookie. Local dev (`make up`, `make dev-backend`) sets `false`. |
| `ALLOWED_ORIGINS` | `http://localhost:5173` | Origins that may call the API with the cookie, comma-separated. `none` in production, where the app and API share one origin. |
| `SIGNUP_ENABLED`  | `false`                 | `true` opens sign-up (`POST /api/auth/signup`), if email is set up too. Off, accounts come only from the seed. Local dev sets `true`. |
| `COMMUNITY_ENABLED` | `false`              | `true` turns on Community: the shared trips list, public profiles, and sharing from Reflect. Off, those routes answer 404 and the app hides them. Local dev and mock mode set `true`; `VITE_MOCK_COMMUNITY=0` turns it off in mock mode. |
| `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_EMAIL_TOKEN` | (none) | Send the sign-up and password reset codes through Cloudflare Email Service. The token needs Email Sending's send permission. Without them, sign-up and reset are off (unless `EMAIL_LOG` is set). |
| `EMAIL_FROM`      | `no-reply@coldsmokelabs.io` | The codes' sender, on a domain onboarded to Email Sending. `EMAIL_FROM_NAME` defaults to `ColdSmoke Labs`. |
| `EMAIL_LOG`       | `false`                 | `true` writes each email to the log instead of sending it. Local dev only: the codes would sit in production logs. |
| `FLOWPY_URL`      | (none)                  | The Flow-Py runout service, for the planned route's avalanche paths. Unset, those routes answer 404. Compose sets `http://flowpy:8000`, `make dev-backend` sets `http://localhost:8001`, and the Worker sets `http://flowpy.internal` where `RUNOUT_ENABLED` is `true`. |
| `RUNOUT_USERS`    | (none)                  | Comma-separated usernames. Set, only those accounts get the avalanche paths; everyone else gets 404. Unset, everyone signed in does (where `FLOWPY_URL` is set). |
| `RUNOUT_TUNERS`   | (none)                  | Comma-separated usernames that can set the avalanche path model's settings in the app's Flowpy Playground (`#/flowpy-playground`) and run it on any route there. `*` is every account. Unset, no one can. Compose and `make dev-backend` set `*`; Innovate names `gnarls_von_powderborne`, and production leaves it unset. |

## Data model

```
User (email, username, Argon2id password hash, city, state)
 ├── Session (1:many)      — signed-in browsers; only a SHA-256 of each cookie token is stored
 └── UserAvatar (0..1)     — profile photo, cropped and re-encoded by the backend
Trip (owner, party, state, status: plan → tour → reflect → submitted)
 ├── Plan (0..1)           — the Plan form as one JSON draft, its save time, and the sign-off
 ├── TripRoute (0..2)      — planned route (Plan) and recorded track (Reflect), from GPX/KML/GeoJSON files
 ├── Observation (1:many)  — timestamped field notes: weather/terrain/avalanche/red flag
 ├── SnowProfileTest (1:many) — CT/ECT/PST/pit profile; structured core + JSONB results
 ├── Reflection (0..1)     — summary, decision reflections, lessons learned, submission
 └── TripShare (0..1)      — a submitted trip shared to Community: danger, party size, problems, lesson
```

Full schema: `backend/db/migrate/`, starting from `0001_init.up.sql`, which
also lists the conventions new tables should follow. The
migrations are the only copy: golang-migrate applies them to real databases
(the `migrate` service in `docker-compose.yml` does it locally), sqlc reads
them for its types, and the Go integration tests apply them to each test
database. Add a schema change as the next numbered migration.

## Layout

```
backend/
  cmd/server/          entrypoint
  internal/config/      env-based config
  internal/auth/        password hashing, session tokens, rate limits
  internal/httpapi/     chi router + handlers
  internal/db/          sqlc-generated (gitignored, regenerated by Docker build / `make sqlc`)
  db/migrate/             golang-migrate up/down files: the schema, and sqlc's input
  db/queries/             hand-written SQL, sqlc's input
  db/seed/                test accounts and trips (generated), and their removal
  db/reset.sh             wipes a database and rebuilds it (make db-reset)
frontend/
  src/api/                fetch client + TS types mirroring the API
  src/pages/              Landing, TripsPage (lists and a trip, full width), TripWorkspace (Plan/Tour/Reflect tabs)
  src/api/mock.ts         in-browser mock API for `npm run dev:mock`
docker-compose.yml         full local stack
Makefile                   up/down/build/sqlc/test/logs (Docker) + dev-* (native)
```

## Status / what's deliberately deferred

- Changing the email on the profile doesn't confirm the new address by code
  yet (sign-up and password reset do).
- No offline-first sync for field capture — worth revisiting if this ever leaves
  the trailhead parking lot with no signal; that's a client-side sync-layer problem,
  not a backend one.
- No production frontend build/Dockerfile yet (dev-mode Vite server only) — add
  when this needs to actually be deployed somewhere.
- `go.sum` and `internal/db/` aren't committed; the backend Dockerfile regenerates
  both on every build (`go mod tidy` + `sqlc generate`). Once you've built at least
  once and have real toolchains available, feel free to commit `go.sum` for
  reproducibility.
