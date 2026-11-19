.PHONY: up down build sqlc test logs mock mock-logs dev-db dev-db-down dev-sqlc dev-backend dev-frontend dev-mock dev-test dev-claim-demo-trips test-data test-data-remove test-data-remote test-data-remote-remove indexnow

DEV_DATABASE_URL := postgres://coldsmokelabs:coldsmokelabs@localhost:5432/coldsmokelabs?sslmode=disable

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

dev-sqlc:
	cd backend && sqlc generate

dev-backend:
	cd backend && DATABASE_URL=$(DEV_DATABASE_URL) PORT=8080 COOKIE_SECURE=false ALLOWED_ORIGINS=http://localhost:5173 SIGNUP_ENABLED=true COMMUNITY_ENABLED=true EMAIL_LOG=true go run ./cmd/server

dev-frontend:
	cd frontend && npm install && VITE_API_URL=http://localhost:8080 npm run dev

# Mock mode natively, on 5174 so it doesn't clash with the Docker frontend.
dev-mock:
	cd frontend && npm install && npm run dev:mock -- --port 5174

# Runs go test directly against a local Go toolchain. Still needs Docker
# (via colima) since testcontainers-go spins up its own Postgres container.
dev-test:
	cd backend && go test ./...

# Trips made before accounts existed belong to the passwordless demo user.
# This moves them (and their entries) to the account with that email:
#   make dev-claim-demo-trips EMAIL=you@example.com
DEMO_USER_ID := 00000000-0000-0000-0000-000000000001
dev-claim-demo-trips:
	@test -n "$(EMAIL)" || (echo "usage: make dev-claim-demo-trips EMAIL=you@example.com" && exit 1)
	docker compose exec -T postgres psql -U coldsmokelabs -d coldsmokelabs -v ON_ERROR_STOP=1 \
		-v email="$(EMAIL)" -v demo="$(DEMO_USER_ID)" -f - < backend/db/claim_demo_trips.sql

## --- Test data: four test accounts and their shared trips ------------------
## backend/db/seed/test_data.sql, generated from frontend/src/api/testData.ts
## (`npm run seed:sql` in frontend/). Accounts are marked users.is_test, use
## @example.com addresses, and have no password. Running it again replaces
## the test data; the remove targets delete it. Real accounts are never touched.

test-data:
	docker compose exec -T postgres psql -U coldsmokelabs -d coldsmokelabs -v ON_ERROR_STOP=1 -f - < backend/db/seed/test_data.sql

test-data-remove:
	docker compose exec -T postgres psql -U coldsmokelabs -d coldsmokelabs -v ON_ERROR_STOP=1 -f - < backend/db/seed/remove_test_data.sql

# Staging or production: needs psql locally and the database's URL, e.g.
#   make test-data-remote TEST_DATA_DATABASE_URL="$$NEON_DATABASE_URL"
# The database must have migration 0006 (users.is_test, trip_shares) first.
test-data-remote:
	@test -n "$(TEST_DATA_DATABASE_URL)" || (echo "usage: make test-data-remote TEST_DATA_DATABASE_URL=postgres://..." && exit 1)
	psql "$(TEST_DATA_DATABASE_URL)" -v ON_ERROR_STOP=1 -f backend/db/seed/test_data.sql

test-data-remote-remove:
	@test -n "$(TEST_DATA_DATABASE_URL)" || (echo "usage: make test-data-remote-remove TEST_DATA_DATABASE_URL=postgres://..." && exit 1)
	psql "$(TEST_DATA_DATABASE_URL)" -v ON_ERROR_STOP=1 -f backend/db/seed/remove_test_data.sql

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
