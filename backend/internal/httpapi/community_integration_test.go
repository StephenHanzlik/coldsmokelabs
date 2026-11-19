package httpapi_test

import (
	"context"
	"encoding/json"
	"net/http"
	"os"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"
	tcpostgres "github.com/testcontainers/testcontainers-go/modules/postgres"

	"coldsmokelabs/internal/db"
	"coldsmokelabs/internal/httpapi"
)

// setupSeededDB is a fresh database with the schema and the generated test
// data (db/seed/test_data.sql) loaded, plus the pool for raw SQL.
func setupSeededDB(t *testing.T) (*db.Queries, *pgxpool.Pool) {
	t.Helper()
	ctx := context.Background()
	container, err := tcpostgres.Run(ctx, "postgres:18-alpine",
		tcpostgres.WithDatabase("coldsmokelabs_test"),
		tcpostgres.WithUsername("coldsmokelabs"),
		tcpostgres.WithPassword("coldsmokelabs"),
		tcpostgres.BasicWaitStrategies(),
	)
	if err != nil {
		t.Fatalf("start postgres container: %v", err)
	}
	t.Cleanup(func() { _ = container.Terminate(ctx) })
	connStr, err := container.ConnectionString(ctx, "sslmode=disable")
	if err != nil {
		t.Fatal(err)
	}
	pool, err := pgxpool.New(ctx, connStr)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	if _, err := pool.Exec(ctx, httpapi.SchemaSQL(t)); err != nil {
		t.Fatalf("apply schema: %v", err)
	}
	seed, err := os.ReadFile("../../db/seed/test_data.sql")
	if err != nil {
		t.Fatalf("read test_data.sql: %v", err)
	}
	if _, err := pool.Exec(ctx, string(seed)); err != nil {
		t.Fatalf("apply test_data.sql: %v", err)
	}
	return db.New(pool), pool
}

type sharedTrip struct {
	ID     string `json:"id"`
	Code   string `json:"code"`
	Status string `json:"status"`
	Author struct {
		Username string `json:"username"`
		IsTest   bool   `json:"is_test"`
	} `json:"author"`
	Problems      []json.RawMessage `json:"problems"`
	RecordedRoute json.RawMessage   `json:"recorded_route"`
	Observations  []json.RawMessage `json:"observations"`
	SnowTests     []json.RawMessage `json:"snow_tests"`
}

func TestCommunityFromSeededTestData(t *testing.T) {
	q, pool := setupSeededDB(t)
	ctx := context.Background()
	h := newRouter(q)
	c, _ := signUp(t, h, "reader@example.org", "reader")

	// Signed out, Community and profiles are closed.
	anon := &client{t: t, h: h}
	for _, path := range []string{"/api/community/trips", "/api/users/test_kowalski"} {
		if rec := anon.do(http.MethodGet, path, ""); rec.Code != http.StatusUnauthorized {
			t.Errorf("signed-out GET %s: %d", path, rec.Code)
		}
	}

	rec := c.do(http.MethodGet, "/api/community/trips", "")
	if rec.Code != http.StatusOK {
		t.Fatalf("list: %d %s", rec.Code, rec.Body.String())
	}
	if strings.Contains(rec.Body.String(), "@example.com") || strings.Contains(rec.Body.String(), "email") {
		t.Fatal("community trips include an email address")
	}
	var trips []sharedTrip
	if err := json.Unmarshal(rec.Body.Bytes(), &trips); err != nil {
		t.Fatal(err)
	}
	// Six submitted trips are shared; the seeded plan and Tour trip stay private.
	if len(trips) != 6 {
		t.Fatalf("got %d shared trips, want 6", len(trips))
	}
	var withRecord int
	for _, tr := range trips {
		if tr.Status != "submitted" || !tr.Author.IsTest || !strings.HasPrefix(tr.Author.Username, "test_") || !strings.HasPrefix(tr.Code, "C-") {
			t.Errorf("unexpected trip: %+v", tr)
		}
		if len(tr.Problems) == 0 || string(tr.RecordedRoute) == "null" {
			t.Errorf("%s: missing problems or recorded route", tr.Code)
		}
		if len(tr.Observations)+len(tr.SnowTests) > 0 {
			withRecord++
		}
	}
	if withRecord != 3 {
		t.Errorf("%d trips carry a field record, want 3", withRecord)
	}

	// One author's trips.
	rec = c.do(http.MethodGet, "/api/community/trips?author=test_kowalski", "")
	trips = nil
	_ = json.Unmarshal(rec.Body.Bytes(), &trips)
	if len(trips) != 2 {
		t.Errorf("test_kowalski: got %d trips, want 2", len(trips))
	}

	// Public profiles: no email, and the share count.
	rec = c.do(http.MethodGet, "/api/users/test_lindqvist", "")
	if rec.Code != http.StatusOK || strings.Contains(rec.Body.String(), "@") {
		t.Fatalf("profile: %d %s", rec.Code, rec.Body.String())
	}
	var p struct {
		Username    string  `json:"username"`
		City        *string `json:"city"`
		IsTest      bool    `json:"is_test"`
		SharedTrips int     `json:"shared_trips"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &p)
	if p.Username != "test_lindqvist" || !p.IsTest || p.SharedTrips != 1 || p.City == nil || *p.City != "Bellingham" {
		t.Errorf("profile: %+v", p)
	}
	if rec := c.do(http.MethodGet, "/api/users/nobody_here", ""); rec.Code != http.StatusNotFound {
		t.Errorf("unknown username: %d", rec.Code)
	}
	if rec := c.do(http.MethodGet, "/api/users/test_lindqvist/avatar", ""); rec.Code != http.StatusNotFound {
		t.Errorf("avatar for a user without one: %d", rec.Code)
	}

	// A real account's own profile shows no shares and isn't marked as a test.
	rec = c.do(http.MethodGet, "/api/users/reader", "")
	if !strings.Contains(rec.Body.String(), `"is_test":false`) || !strings.Contains(rec.Body.String(), `"shared_trips":0`) {
		t.Errorf("real profile: %s", rec.Body.String())
	}

	// The seed runs again cleanly, and the removal script takes every test
	// row while leaving the real account alone.
	seed, _ := os.ReadFile("../../db/seed/test_data.sql")
	if _, err := pool.Exec(ctx, string(seed)); err != nil {
		t.Fatalf("second seed run: %v", err)
	}
	remove, _ := os.ReadFile("../../db/seed/remove_test_data.sql")
	if _, err := pool.Exec(ctx, string(remove)); err != nil {
		t.Fatalf("remove: %v", err)
	}
	var users, tripsLeft, obsLeft int
	_ = pool.QueryRow(ctx, "SELECT count(*) FROM users").Scan(&users)
	_ = pool.QueryRow(ctx, "SELECT count(*) FROM trips").Scan(&tripsLeft)
	_ = pool.QueryRow(ctx, "SELECT count(*) FROM observations").Scan(&obsLeft)
	if users != 1 || tripsLeft != 0 || obsLeft != 0 {
		t.Errorf("after removal: %d users, %d trips, %d observations; want 1, 0, 0", users, tripsLeft, obsLeft)
	}
	if rec := c.do(http.MethodGet, "/api/me", ""); rec.Code != http.StatusOK {
		t.Errorf("the real account was affected: %d", rec.Code)
	}
}
