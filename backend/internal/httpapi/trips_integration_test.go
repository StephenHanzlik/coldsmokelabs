package httpapi_test

// Integration test backed by a real, throwaway Postgres container
// (testcontainers-go) rather than mocks -- this needs a Docker daemon
// available at test-run time. Run it with `make test` from the repo root,
// which uses a containerized Go toolchain mounting the host's Docker socket
// so you don't need Go installed locally either.

import (
	"context"
	"net/http"
	"os"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"
	tcpostgres "github.com/testcontainers/testcontainers-go/modules/postgres"

	"companion/internal/db"
	"companion/internal/httpapi"
)

func setupTestDB(t *testing.T) *db.Queries {
	t.Helper()
	ctx := context.Background()

	container, err := tcpostgres.Run(ctx, "postgres:16-alpine",
		tcpostgres.WithDatabase("companion_test"),
		tcpostgres.WithUsername("companion"),
		tcpostgres.WithPassword("companion"),
		tcpostgres.BasicWaitStrategies(),
	)
	if err != nil {
		t.Fatalf("start postgres container: %v", err)
	}
	t.Cleanup(func() { _ = container.Terminate(ctx) })

	connStr, err := container.ConnectionString(ctx, "sslmode=disable")
	if err != nil {
		t.Fatalf("get connection string: %v", err)
	}

	schema, err := os.ReadFile("../../db/schema.sql")
	if err != nil {
		t.Fatalf("read schema.sql: %v", err)
	}

	pool, err := pgxpool.New(ctx, connStr)
	if err != nil {
		t.Fatalf("connect to test database: %v", err)
	}
	t.Cleanup(pool.Close)

	if _, err := pool.Exec(ctx, string(schema)); err != nil {
		t.Fatalf("apply schema: %v", err)
	}

	return db.New(pool)
}

func TestCreateAndGetTrip(t *testing.T) {
	q := setupTestDB(t)
	ctx := context.Background()

	user, err := q.CreateUser(ctx, db.CreateUserParams{
		Email:       "skier@example.com",
		DisplayName: "Test Skier",
	})
	if err != nil {
		t.Fatalf("create user: %v", err)
	}

	created, err := q.CreateTrip(ctx, db.CreateTripParams{
		OwnerID: user.ID,
		Title:   "Test Trip",
	})
	if err != nil {
		t.Fatalf("create trip: %v", err)
	}
	if created.Status != db.TripStatusPlanning {
		t.Errorf("expected default status 'planning', got %q", created.Status)
	}

	got, err := q.GetTrip(ctx, created.ID)
	if err != nil {
		t.Fatalf("get trip: %v", err)
	}
	if got.Title != "Test Trip" {
		t.Errorf("expected title %q, got %q", "Test Trip", got.Title)
	}
}

func TestDeleteTripRemovesItsRecord(t *testing.T) {
	q := setupTestDB(t)
	ctx := context.Background()

	user, err := q.CreateUser(ctx, db.CreateUserParams{Email: "delete@example.com", DisplayName: "Delete Tester"})
	if err != nil {
		t.Fatalf("create user: %v", err)
	}
	trip, err := q.CreateTrip(ctx, db.CreateTripParams{OwnerID: user.ID, Title: "Doomed Trip"})
	if err != nil {
		t.Fatalf("create trip: %v", err)
	}
	keep, err := q.CreateTrip(ctx, db.CreateTripParams{OwnerID: user.ID, Title: "Other Trip"})
	if err != nil {
		t.Fatalf("create other trip: %v", err)
	}
	h := httpapi.NewRouter(q, nil, nil)
	base := "/api/trips/" + trip.ID.String()

	if rec := doJSON(t, h, http.MethodPut, base+"/routes/planned", `{"file_name":"plan.gpx","geojson":`+sampleRoute+`}`); rec.Code != http.StatusOK {
		t.Fatalf("PUT route: got %d %s", rec.Code, rec.Body.String())
	}
	obs := `{"created_by":"` + user.ID.String() + `","observation_type":"general","notes":"Wind loading"}`
	if rec := doJSON(t, h, http.MethodPost, base+"/observations", obs); rec.Code != http.StatusCreated {
		t.Fatalf("POST observation: got %d %s", rec.Code, rec.Body.String())
	}

	if rec := doJSON(t, h, http.MethodDelete, base, ""); rec.Code != http.StatusNoContent {
		t.Fatalf("DELETE: got %d %s", rec.Code, rec.Body.String())
	}

	if rec := doJSON(t, h, http.MethodGet, base, ""); rec.Code != http.StatusNotFound {
		t.Errorf("GET after delete: got %d, want 404", rec.Code)
	}
	if got, err := q.ListObservationsByTrip(ctx, trip.ID); err != nil || len(got) != 0 {
		t.Errorf("observations after delete: got %d (err %v), want none", len(got), err)
	}
	if rec := doJSON(t, h, http.MethodGet, base+"/routes/planned", ""); strings.TrimSpace(rec.Body.String()) != "null" {
		t.Errorf("route after delete: got %q, want null", rec.Body.String())
	}
	if _, err := q.GetTrip(ctx, keep.ID); err != nil {
		t.Errorf("other trip went too: %v", err)
	}

	// Deleting it again, or a trip that was never there, is a 404.
	if rec := doJSON(t, h, http.MethodDelete, base, ""); rec.Code != http.StatusNotFound {
		t.Errorf("second DELETE: got %d, want 404", rec.Code)
	}
	if rec := doJSON(t, h, http.MethodDelete, "/api/trips/not-a-uuid", ""); rec.Code != http.StatusBadRequest {
		t.Errorf("DELETE bad id: got %d, want 400", rec.Code)
	}
}
