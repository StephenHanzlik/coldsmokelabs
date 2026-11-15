.PHONY: up down build sqlc test logs mock mock-logs dev-db dev-db-down dev-sqlc dev-backend dev-frontend dev-mock dev-test prod-migrate-version prod-migrate

DEV_DATABASE_URL := postgres://companion:companion@localhost:5432/companion?sslmode=disable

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
	cd backend && DATABASE_URL=$(DEV_DATABASE_URL) PORT=8080 go run ./cmd/server

dev-frontend:
	cd frontend && npm install && VITE_API_URL=http://localhost:8080 npm run dev

# Mock mode natively, on 5174 so it doesn't clash with the Docker frontend.
dev-mock:
	cd frontend && npm install && npm run dev:mock -- --port 5174

# Runs go test directly against a local Go toolchain. Still needs Docker
# (via colima) since testcontainers-go spins up its own Postgres container.
dev-test:
	cd backend && go test ./...

## --- Production (Neon) -------------------------------------------------------
# Nothing in the deploy applies migrations: Compose's `migrate` service is
# local only. Run `make prod-migrate` BEFORE deploying a backend whose queries
# need a new migration, or every request that touches the new column fails
# (#27's elevation_lookup took down every route map this way).
#
# The connection string comes from NEON_DATABASE_URL in your environment, so
# it never goes in this file. golang-migrate's postgres driver can't take
# Neon's channel_binding parameter, so it's dropped here (sslmode stays).
PROD_MIGRATE_URL = $$(printf '%s' "$$NEON_DATABASE_URL" | sed -E 's/channel_binding=[^&]*&?//; s/[?&]$$//')

prod-migrate-version:
	@test -n "$$NEON_DATABASE_URL" || { echo "Set NEON_DATABASE_URL to the Neon connection string first."; exit 1; }
	@migrate -path backend/db/migrate -database "$(PROD_MIGRATE_URL)" version

prod-migrate:
	@test -n "$$NEON_DATABASE_URL" || { echo "Set NEON_DATABASE_URL to the Neon connection string first."; exit 1; }
	@migrate -path backend/db/migrate -database "$(PROD_MIGRATE_URL)" up
