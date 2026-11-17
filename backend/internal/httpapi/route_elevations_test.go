package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	tcpostgres "github.com/testcontainers/testcontainers-go/modules/postgres"

	"coldsmokelabs/internal/auth"
	"coldsmokelabs/internal/db"
	"coldsmokelabs/internal/terrain"
)

// fakeTiles serves flat ground at 3,000 m everywhere, or fails every tile
// when fail is set. If gate is set, each read waits for it first.
type fakeTiles struct {
	fail bool
	gate chan struct{}
}

func (f *fakeTiles) Tile(_ context.Context, _, _, _ int) ([]float64, error) {
	if f.gate != nil {
		<-f.gate
	}
	if f.fail {
		return nil, terrain.ErrNoTile
	}
	ele := make([]float64, terrain.TileSize*terrain.TileSize)
	for i := range ele {
		ele[i] = 3000
	}
	return ele, nil
}

// A line of n positions heading east about 87 m apart, with no elevations,
// as a route drawn in a mapping tool exports it.
func drawnRoute(n int) string {
	coords := make([]string, n)
	for i := range coords {
		coords[i] = fmt.Sprintf("[%.6f,38.86]", -107+float64(i)*0.001)
	}
	return `{"type":"FeatureCollection","features":[` +
		`{"type":"Feature","properties":{"name":"Up"},"geometry":{"type":"LineString","coordinates":[` + strings.Join(coords, ",") + `]}},` +
		`{"type":"Feature","properties":{"name":"Bench"},"geometry":{"type":"Point","coordinates":[-107,38.86]}}]}`
}

// A route as the browser sends it after filling it in from the tiles.
const browserFilled = `{"type":"FeatureCollection","features":[{"type":"Feature","properties":{"elevation_source":"terrain"},"geometry":{"type":"LineString","coordinates":[[-107.02,38.86,2854.1],[-107.0201,38.86,2855.3]]}}]}`

// A recorded track, with the GPS elevations from the file.
const recordedTrack = `{"type":"FeatureCollection","features":[{"type":"Feature","properties":{},"geometry":{"type":"LineString","coordinates":[[-107.02,38.86,2854],[-107.03,38.87,2900]]}}]}`

type parsedLine struct {
	coords [][]float64
	props  map[string]any
}

func firstLine(t *testing.T, raw []byte) parsedLine {
	t.Helper()
	var fc struct {
		Features []struct {
			Properties map[string]any `json:"properties"`
			Geometry   struct {
				Type        string          `json:"type"`
				Coordinates json.RawMessage `json:"coordinates"`
			} `json:"geometry"`
		} `json:"features"`
	}
	if err := json.Unmarshal(raw, &fc); err != nil {
		t.Fatal(err)
	}
	for _, f := range fc.Features {
		if f.Geometry.Type == "LineString" {
			var coords [][]float64
			if err := json.Unmarshal(f.Geometry.Coordinates, &coords); err != nil {
				t.Fatal(err)
			}
			return parsedLine{coords, f.Properties}
		}
	}
	t.Fatal("no line in route")
	return parsedLine{}
}

func TestValidateTerrainLines(t *testing.T) {
	if err := validateRouteGeoJSON(json.RawMessage(browserFilled)); err != nil {
		t.Errorf("a browser-filled route should pass: %v", err)
	}
	bad := map[string]string{
		"missing an elevation": `[[-107.02,38.86,2854.1],[-107.0201,38.86]]`,
		"implausibly high":     `[[-107.02,38.86,2854.1],[-107.0201,38.86,12000]]`,
		"implausibly low":      `[[-107.02,38.86,-900],[-107.0201,38.86,2855.3]]`,
	}
	for name, coords := range bad {
		route := `{"type":"FeatureCollection","features":[{"type":"Feature","properties":{"elevation_source":"terrain"},"geometry":{"type":"LineString","coordinates":` + coords + `}}]}`
		if err := validateRouteGeoJSON(json.RawMessage(route)); err == nil {
			t.Errorf("%s: want an error", name)
		}
	}
	// The user's own file is stored as it came, odd elevations and all.
	own := `{"type":"FeatureCollection","features":[{"type":"Feature","properties":{},"geometry":{"type":"LineString","coordinates":[[-107.02,38.86,2854],[-107.0201,38.86]]}}]}`
	if err := validateRouteGeoJSON(json.RawMessage(own)); err != nil {
		t.Errorf("a file's own elevations shouldn't be checked as terrain: %v", err)
	}
}

// --- Server-side fill, end to end against a real Postgres -------------------

func newTestQueries(t *testing.T) *db.Queries {
	t.Helper()
	ctx := context.Background()
	container, err := tcpostgres.Run(ctx, "postgres:16-alpine",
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

type routeResponse struct {
	FileName        string          `json:"file_name"`
	ElevationLookup *string         `json:"elevation_lookup"`
	GeoJSON         json.RawMessage `json:"geojson"`
}

func call(t *testing.T, h http.Handler, method, path, body string) routeResponse {
	t.Helper()
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("%s %s: got %d %s", method, path, rec.Code, rec.Body.String())
	}
	var r routeResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &r)
	return r
}

// signedIn wraps h so every request carries a fresh session cookie for
// userID.
func signedIn(t *testing.T, q *db.Queries, userID uuid.UUID, h http.Handler) http.Handler {
	t.Helper()
	token, hash, err := auth.NewSessionToken()
	if err != nil {
		t.Fatal(err)
	}
	if err := q.CreateSession(context.Background(), db.CreateSessionParams{
		TokenHash: hash,
		UserID:    userID,
		ExpiresAt: pgtype.Timestamptz{Time: time.Now().Add(time.Hour), Valid: true},
	}); err != nil {
		t.Fatalf("create session: %v", err)
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		r.AddCookie(&http.Cookie{Name: "coldsmokelabs_session", Value: token})
		h.ServeHTTP(w, r)
	})
}

func lookupOf(r routeResponse) string {
	if r.ElevationLookup == nil {
		return "null"
	}
	return *r.ElevationLookup
}

// waitForLookup polls GET until the route's lookup is no longer pending.
func waitForLookup(t *testing.T, h http.Handler, path string) routeResponse {
	t.Helper()
	deadline := time.Now().Add(10 * time.Second)
	for time.Now().Before(deadline) {
		r := call(t, h, http.MethodGet, path, "")
		if lookupOf(r) != "pending" {
			return r
		}
		time.Sleep(50 * time.Millisecond)
	}
	t.Fatal("elevation lookup still pending after 10s")
	return routeResponse{}
}

func TestServerElevationFill(t *testing.T) {
	q := newTestQueries(t)
	ctx := context.Background()
	user, err := q.CreateUser(ctx, db.CreateUserParams{Email: "lookup@example.com", Username: "lookup_tester"})
	if err != nil {
		t.Fatalf("create user: %v", err)
	}
	trip, err := q.CreateTrip(ctx, db.CreateTripParams{OwnerID: user.ID, Title: "Lookup Trip"})
	if err != nil {
		t.Fatalf("create trip: %v", err)
	}
	path := "/api/trips/" + trip.ID.String() + "/routes/planned"

	t.Run("a line without elevations saves pending, then fills in", func(t *testing.T) {
		h := signedIn(t, q, user.ID, (&Server{q: q, terrain: &fakeTiles{}}).routes())
		saved := call(t, h, http.MethodPut, path, `{"file_name":"drawn.json","geojson":`+drawnRoute(5)+`}`)
		if lookupOf(saved) != "pending" {
			t.Fatalf("save: elevation_lookup = %s, want pending", lookupOf(saved))
		}
		done := waitForLookup(t, h, path)
		if lookupOf(done) != "done" {
			t.Fatalf("after lookup: elevation_lookup = %s, want done", lookupOf(done))
		}
		line := firstLine(t, done.GeoJSON)
		// Four segments of about 87 m, each split into five.
		if len(line.coords) != 21 || len(line.coords[0]) != 3 || line.coords[0][2] != 3000 {
			t.Errorf("want 21 positions at 3,000 m, got %d, first %v", len(line.coords), line.coords[0])
		}
		if line.props["elevation_source"] != "terrain" || line.props["name"] != "Up" {
			t.Errorf("properties: got %v", line.props)
		}
	})

	t.Run("routes that arrive with elevations are stored as they are", func(t *testing.T) {
		h := signedIn(t, q, user.ID, (&Server{q: q, terrain: &fakeTiles{fail: true}}).routes())
		for _, route := range []string{browserFilled, recordedTrack} {
			r := call(t, h, http.MethodPut, path, `{"file_name":"route.json","geojson":`+route+`}`)
			if lookupOf(r) != "null" {
				t.Errorf("elevation_lookup = %s, want null", lookupOf(r))
			}
			var got, want any
			_ = json.Unmarshal(r.GeoJSON, &got)
			_ = json.Unmarshal([]byte(route), &want)
			if fmt.Sprint(got) != fmt.Sprint(want) {
				t.Errorf("stored route changed:\n got %v\nwant %v", got, want)
			}
		}
	})

	t.Run("a fill that fails is recorded as failed", func(t *testing.T) {
		h := signedIn(t, q, user.ID, (&Server{q: q, terrain: &fakeTiles{fail: true}}).routes())
		call(t, h, http.MethodPut, path, `{"file_name":"drawn.json","geojson":`+drawnRoute(5)+`}`)
		r := waitForLookup(t, h, path)
		if lookupOf(r) != "failed" {
			t.Errorf("elevation_lookup = %s, want failed", lookupOf(r))
		}
		if len(firstLine(t, r.GeoJSON).coords) != 5 {
			t.Error("a failed fill should leave the route as it was saved")
		}
	})

	t.Run("a route replaced mid-fill keeps the new file", func(t *testing.T) {
		gate := make(chan struct{})
		h := signedIn(t, q, user.ID, (&Server{q: q, terrain: &fakeTiles{gate: gate}}).routes())
		call(t, h, http.MethodPut, path, `{"file_name":"first.json","geojson":`+drawnRoute(5)+`}`)

		// Replace it with a file that has elevations while the first fill waits.
		call(t, h, http.MethodPut, path, `{"file_name":"second.gpx","geojson":`+recordedTrack+`}`)
		close(gate)
		time.Sleep(300 * time.Millisecond)

		r := call(t, h, http.MethodGet, path, "")
		if r.FileName != "second.gpx" || lookupOf(r) != "null" || !strings.Contains(string(r.GeoJSON), "2854") {
			t.Errorf("the replacement was overwritten by the old fill: file=%s lookup=%s", r.FileName, lookupOf(r))
		}
	})

	t.Run("no tile source: stored without elevations", func(t *testing.T) {
		h := signedIn(t, q, user.ID, (&Server{q: q}).routes())
		if r := call(t, h, http.MethodPut, path, `{"file_name":"drawn.json","geojson":`+drawnRoute(5)+`}`); lookupOf(r) != "null" {
			t.Errorf("elevation_lookup = %s, want null", lookupOf(r))
		}
	})
}
