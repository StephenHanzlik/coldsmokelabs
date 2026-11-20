.PHONY: up down build sqlc test logs mock mock-logs dev-db dev-db-down dev-db-reset dev-sqlc dev-backend dev-frontend dev-mock dev-test dev-flowpy flowpy-test test-data test-data-remove db-version db-migrate db-seed db-unseed db-reset indexnow

DEV_DATABASE_URL := postgres://coldsmokelabs:coldsmokelabs@localhost:5432/coldsmokelabs?sslmode=disable
# The Flow-Py runout service as `make dev-flowpy` serves it.
DEV_FLOWPY_URL := http://localhost:8001

## --- Full stack in Docker (no local Go/Node/sqlc needed) -------------------

up:
	docker compose up --build

down:
	docker compose down -v

build:
	docker compose build

sqlc:
	docker run --rm -v $(PWD)/backend:/src -w /src sqlc/sqlc:1.31.1 generate

# Runs go test with a containerized Go toolchain, mounting colima's Docker
# socket so testcontainers-go can spin up its own throwaway Postgres as a
# sibling container. TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE tells testcontainers
# the socket path as seen by the colima VM's own dockerd (not this host's
# forwarded path), which is what it needs to bind-mount into Ryuk.
test:
	docker run --rm \
		-v $(HOME)/.colima/default/docker.sock:/var/run/docker.sock \
		-v $(PWD):/src \
		-w /src/backend \
		-e DOCKER_HOST=unix:///var/run/docker.sock \
		-e TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/var/run/docker.sock \
		golang:1.26 go test ./...

logs:
	docker compose logs -f

# The frontend on the in-browser mock API (sample trips, Community reports,
# and routes) at http://localhost:5174, with no backend. `make up` starts it
# too; this (re)starts just it. -V refreshes its node_modules from the image,
# which a branch with different dependencies needs.
mock:
	docker compose up -d --build -V --no-deps frontend-mock
	@echo "Mock frontend: http://localhost:5174"

mock-logs:
	docker compose logs -f frontend-mock

## --- Native inner loop: Postgres in Docker, backend/frontend run locally ---
## Requires: colima running, and go/node/sqlc installed locally (brew).

dev-db:
	docker compose up -d seed

dev-db-down:
	docker compose down -v

# Rebuilds the local database from db/migrate with fresh test data, without
# taking the other containers down. A backend running in Docker is
# restarted; one running natively (make dev-backend) needs restarting by hand.
dev-db-reset:
	docker compose up -d --wait postgres
	docker compose exec -T postgres psql -U coldsmokelabs -d coldsmokelabs -v ON_ERROR_STOP=1 -c 'DROP SCHEMA public CASCADE; CREATE SCHEMA public;'
	docker compose run --rm migrate
	docker compose exec -T postgres psql -U coldsmokelabs -d coldsmokelabs -v ON_ERROR_STOP=1 -f - < backend/db/seed/test_data.sql
	@if [ -n "$$(docker compose ps -q --status running backend)" ]; then docker compose restart backend; \
	else echo "Restart the backend if it's running natively (make dev-backend)."; fi

dev-sqlc:
	cd backend && sqlc generate

dev-backend:
	cd backend && DATABASE_URL=$(DEV_DATABASE_URL) PORT=8080 COOKIE_SECURE=false ALLOWED_ORIGINS=http://localhost:5173 SIGNUP_ENABLED=true COMMUNITY_ENABLED=true EMAIL_LOG=true FLOWPY_URL=$(DEV_FLOWPY_URL) RUNOUT_TUNERS=gnarls_von_powderborne go run ./cmd/server

# The Flow-Py runout service in Docker on :8001, for make dev-backend. A
# route's run reads the USGS elevation files, so it needs the internet.
dev-flowpy:
	docker compose up -d --build flowpy

# The runout service's Python tests, in its image (a few minutes: Flow-Py
# runs on a made-up slope).
flowpy-test:
	docker build --target test flowpy-service

dev-frontend:
	cd frontend && npm install && VITE_API_URL=http://localhost:8080 npm run dev

# Mock mode natively, on 5174 so it doesn't clash with the Docker frontend.
dev-mock:
	cd frontend && npm install && npm run dev:mock -- --port 5174

# Runs go test directly against a local Go toolchain. Still needs Docker
# (via colima) since testcontainers-go spins up its own Postgres container.
dev-test:
	cd backend && go test ./...

## --- Test data: four test accounts and their shared trips ------------------
## backend/db/seed/test_data.sql, generated from frontend/src/api/testData.ts
## (`npm run seed:sql` in frontend/). Accounts are marked users.is_test, use
## @example.com addresses, and have no password. Running it again replaces
## the test data; the remove targets delete it. Real accounts are never touched.

test-data:
	docker compose exec -T postgres psql -U coldsmokelabs -d coldsmokelabs -v ON_ERROR_STOP=1 -f - < backend/db/seed/test_data.sql

test-data-remove:
	docker compose exec -T postgres psql -U coldsmokelabs -d coldsmokelabs -v ON_ERROR_STOP=1 -f - < backend/db/seed/remove_test_data.sql

## --- Remote databases: staging or production -----------------------------
## Each takes the database's URL in DB_URL and needs psql and golang-migrate
## locally (brew install libpq golang-migrate). Production's URL is in
## NEON_DATABASE_URL; staging's goes in STAGING_DATABASE_URL. For example:
##   make db-version DB_URL="$$STAGING_DATABASE_URL"
## Migrate before deploying a backend that needs the change, or restart the
## backend after: its pooled connections keep statements prepared against
## the old tables.

db-version:
	@test -n "$(DB_URL)" || (echo "usage: make db-version DB_URL=postgres://..." && exit 1)
	migrate -path backend/db/migrate -database "$(DB_URL)" version

db-migrate:
	@test -n "$(DB_URL)" || (echo "usage: make db-migrate DB_URL=postgres://..." && exit 1)
	migrate -path backend/db/migrate -database "$(DB_URL)" up

# Adds (or replaces) the test accounts and their trips. Real accounts are
# never touched.
db-seed:
	@test -n "$(DB_URL)" || (echo "usage: make db-seed DB_URL=postgres://..." && exit 1)
	psql "$(DB_URL)" -X -v ON_ERROR_STOP=1 -f backend/db/seed/test_data.sql

db-unseed:
	@test -n "$(DB_URL)" || (echo "usage: make db-unseed DB_URL=postgres://..." && exit 1)
	psql "$(DB_URL)" -X -v ON_ERROR_STOP=1 -f backend/db/seed/remove_test_data.sql

# Wipes the database and rebuilds it from db/migrate; SEED=1 adds the test
# data. Refuses unless CONFIRM repeats the database's host, which it prints:
#   make db-reset DB_URL="$$STAGING_DATABASE_URL" SEED=1
#   make db-reset DB_URL="$$STAGING_DATABASE_URL" SEED=1 CONFIRM=ep-....neon.tech
db-reset:
	@test -n "$(DB_URL)" || (echo "usage: make db-reset DB_URL=postgres://... [SEED=1] CONFIRM=<host>" && exit 1)
	@DB_URL="$(DB_URL)" CONFIRM="$(CONFIRM)" SEED="$(SEED)" backend/db/reset.sh

## --- Search engines ---------------------------------------------------------

# Tell IndexNow search engines (Bing, Yandex, Naver, and Seznam) that the
# landing page changed. Run it after a deploy that changes the page's text or
# head tags. The key is the 32-character name of the .txt file in
# frontend/public, which must already be live.
INDEXNOW_KEY = $(basename $(notdir $(wildcard frontend/public/[0-9a-f]*[0-9a-f].txt)))
indexnow:
	@test -n "$(INDEXNOW_KEY)" || (echo "no IndexNow key file in frontend/public" && exit 1)
	curl -sS -o /dev/null -w "IndexNow: %{http_code}\n" -X POST https://api.indexnow.org/indexnow \
	  -H 'Content-Type: application/json; charset=utf-8' \
	  -d '{"host":"coldsmokelabs.io","key":"$(INDEXNOW_KEY)","keyLocation":"https://coldsmokelabs.io/$(INDEXNOW_KEY).txt","urlList":["https://coldsmokelabs.io/"]}'
