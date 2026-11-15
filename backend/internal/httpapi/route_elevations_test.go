package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	tcpostgres "github.com/testcontainers/testcontainers-go/modules/postgres"

	"companion/internal/db"
	"companion/internal/weather"
)

// fakeElevations answers an elevation that rises linearly with longitude, so
// interpolated points can be checked against what a lookup would say. Points
// whose longitude is in fail get nil. If gate is set, it waits for it first.
type fakeElevations struct {
	mu     sync.Mutex
	fail   map[float64]bool
	gate   chan struct{}
	calls  int
	points int
}

func elevationAt(lon float64) float64 { return 3000 + (lon+107)*100000 }

func (f *fakeElevations) ElevationsMeters(_ context.Context, pts []weather.LatLon) []*float64 {
	if f.gate != nil {
		<-f.gate
	}
	f.mu.Lock()
	f.calls++
	f.points += len(pts)
	f.mu.Unlock()
	out := make([]*float64, len(pts))
	for i, p := range pts {
		if f.fail[p.Lon] {
			continue
		}
		v := elevationAt(p.Lon)
		out[i] = &v
	}
	return out
}

// A straight line of n positions heading east from -107.0000, with no
// elevations, as a route drawn in a mapping tool exports it.
func drawnRoute(n int) string {
	coords := make([]string, n)
	for i := range coords {
		coords[i] = fmt.Sprintf("[%.6f,38.86]", -107+float64(i)*0.0001)
	}
	return `{"type":"FeatureCollection","features":[` +
		`{"type":"Feature","properties":{"name":"Up"},"geometry":{"type":"LineString","coordinates":[` + strings.Join(coords, ",") + `]}},` +
		`{"type":"Feature","properties":{"name":"Bench"},"geometry":{"type":"Point","coordinates":[-107,38.86]}}]}`
}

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

func TestFillMissingElevations(t *testing.T) {
	t.Run("short line: every point looked up", func(t *testing.T) {
		fake := &fakeElevations{}
		got, filled := fillMissingElevations(context.Background(), json.RawMessage(drawnRoute(5)), fake)
		if !filled || fake.points != 5 {
			t.Fatalf("filled=%v points looked up=%d, want true and 5", filled, fake.points)
		}
		line := firstLine(t, got)
		for _, c := range line.coords {
			if len(c) != 3 || math.Abs(c[2]-elevationAt(c[0])) > 0.1 {
				t.Errorf("position %v: want elevation %.1f", c, elevationAt(c[0]))
			}
		}
		if line.props["elevation_source"] != "usgs" || line.props["name"] != "Up" {
			t.Errorf("properties: got %v", line.props)
		}
		if err := validateRouteGeoJSON(got); err != nil {
			t.Errorf("filled route should still validate: %v", err)
		}
	})

	t.Run("long line: sampled, the rest interpolated", func(t *testing.T) {
		fake := &fakeElevations{}
		got, filled := fillMissingElevations(context.Background(), json.RawMessage(drawnRoute(500)), fake)
		if !filled || fake.points != elevationSamplesPerLine {
			t.Fatalf("filled=%v points looked up=%d, want true and %d", filled, fake.points, elevationSamplesPerLine)
		}
		// The fake rises linearly along this straight line, so interpolation
		// should match a direct lookup at every point.
		for _, c := range firstLine(t, got).coords {
			if len(c) != 3 || math.Abs(c[2]-elevationAt(c[0])) > 0.2 {
				t.Fatalf("position %v: want about %.1f", c, elevationAt(c[0]))
			}
		}
	})

	t.Run("line that already has elevations: no lookup", func(t *testing.T) {
		recorded := `{"type":"FeatureCollection","features":[{"type":"Feature","properties":{},"geometry":{"type":"LineString","coordinates":[[-107.02,38.86,2854],[-107.03,38.87,2900]]}}]}`
		fake := &fakeElevations{}
		got, filled := fillMissingElevations(context.Background(), json.RawMessage(recorded), fake)
		if filled || string(got) != recorded || fake.calls != 0 {
			t.Errorf("expected no lookup and no change: filled=%v calls=%d", filled, fake.calls)
		}
		if routeNeedsElevations(json.RawMessage(recorded)) {
			t.Error("a route with elevations shouldn't need a lookup")
		}
	})

	t.Run("a few samples fail: bridged from their neighbors", func(t *testing.T) {
		// 1 of 5 samples fails (80% back), including an end point.
		fake := &fakeElevations{fail: map[float64]bool{-106.9996: true}}
		got, filled := fillMissingElevations(context.Background(), json.RawMessage(drawnRoute(5)), fake)
		if !filled {
			t.Fatal("expected the line to be filled from the samples that came back")
		}
		coords := firstLine(t, got).coords
		// The missing last point holds the elevation of the last sample.
		if want := elevationAt(-106.9997); math.Abs(coords[4][2]-want) > 0.1 {
			t.Errorf("end point: got %.1f, want %.1f", coords[4][2], want)
		}
		if want := elevationAt(-106.9998); math.Abs(coords[2][2]-want) > 0.1 {
			t.Errorf("middle point: got %.1f, want %.1f", coords[2][2], want)
		}
	})

	t.Run("too many samples fail: line left unchanged", func(t *testing.T) {
		route := drawnRoute(5)
		// 2 of 5 fail: 60% back, under the threshold.
		fake := &fakeElevations{fail: map[float64]bool{-106.9998: true, -106.9997: true}}
		got, filled := fillMissingElevations(context.Background(), json.RawMessage(route), fake)
		if filled || string(got) != route {
			t.Errorf("expected the route unchanged, got filled=%v", filled)
		}
	})

	t.Run("needs a lookup only for a few lines without elevations", func(t *testing.T) {
		if !routeNeedsElevations(json.RawMessage(drawnRoute(5))) {
			t.Error("a drawn route should need a lookup")
		}
		line := `{"type":"Feature","properties":{},"geometry":{"type":"LineString","coordinates":[[-107,38.86],[-107.001,38.86]]}}`
		many := make([]string, maxElevationLines+1)
		for i := range many {
			many[i] = line
		}
		if routeNeedsElevations(json.RawMessage(`{"type":"FeatureCollection","features":[` + strings.Join(many, ",") + `]}`)) {
			t.Error("a route with too many lines shouldn't start a lookup")
		}
	})
}

func TestSampleIndexes(t *testing.T) {
	got := sampleIndexes(100, 5)
	want := []int{0, 25, 50, 74, 99}
	if fmt.Sprint(got) != fmt.Sprint(want) {
		t.Errorf("sampleIndexes(100, 5) = %v, want %v", got, want)
	}
	if fmt.Sprint(sampleIndexes(3, 5)) != "[0 1 2]" {
		t.Errorf("a short line should sample every point, got %v", sampleIndexes(3, 5))
	}
}

// --- Background lookup, end to end against a real Postgres ------------------

func newTestQueries(t *testing.T) *db.Queries {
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

func TestBackgroundElevationLookup(t *testing.T) {
	q := newTestQueries(t)
	ctx := context.Background()
	user, err := q.CreateUser(ctx, db.CreateUserParams{Email: "lookup@example.com", DisplayName: "Lookup Tester"})
	if err != nil {
		t.Fatalf("create user: %v", err)
	}
	trip, err := q.CreateTrip(ctx, db.CreateTripParams{OwnerID: user.ID, Title: "Lookup Trip"})
	if err != nil {
		t.Fatalf("create trip: %v", err)
	}
	path := "/api/trips/" + trip.ID.String() + "/routes/planned"

	t.Run("drawn route saves pending, then fills in", func(t *testing.T) {
		h := (&Server{q: q, elevations: &fakeElevations{}}).routes()
		saved := call(t, h, http.MethodPut, path, `{"file_name":"drawn.json","geojson":`+drawnRoute(60)+`}`)
		if lookupOf(saved) != "pending" {
			t.Fatalf("save: elevation_lookup = %s, want pending", lookupOf(saved))
		}
		done := waitForLookup(t, h, path)
		if lookupOf(done) != "done" {
			t.Fatalf("after lookup: elevation_lookup = %s, want done", lookupOf(done))
		}
		line := firstLine(t, done.GeoJSON)
		if len(line.coords[0]) != 3 || line.props["elevation_source"] != "usgs" {
			t.Errorf("route should have USGS elevations now: first=%v props=%v", line.coords[0], line.props)
		}
	})

	t.Run("route with elevations needs no lookup", func(t *testing.T) {
		h := (&Server{q: q, elevations: &fakeElevations{}}).routes()
		recorded := `{"type":"FeatureCollection","features":[{"type":"Feature","properties":{},"geometry":{"type":"LineString","coordinates":[[-107.02,38.86,2854],[-107.03,38.87,2900]]}}]}`
		if r := call(t, h, http.MethodPut, path, `{"file_name":"track.gpx","geojson":`+recorded+`}`); lookupOf(r) != "null" {
			t.Errorf("elevation_lookup = %s, want null", lookupOf(r))
		}
	})

	t.Run("lookup that fails is recorded as failed", func(t *testing.T) {
		fail := map[float64]bool{}
		for i := 0; i < 5; i++ {
			fail[-107+float64(i)*0.0001] = true
		}
		h := (&Server{q: q, elevations: &fakeElevations{fail: fail}}).routes()
		call(t, h, http.MethodPut, path, `{"file_name":"drawn.json","geojson":`+drawnRoute(5)+`}`)
		if r := waitForLookup(t, h, path); lookupOf(r) != "failed" {
			t.Errorf("elevation_lookup = %s, want failed", lookupOf(r))
		}
	})

	t.Run("a route replaced mid-lookup keeps the new file", func(t *testing.T) {
		gate := make(chan struct{})
		slow := &fakeElevations{gate: gate}
		h := (&Server{q: q, elevations: slow}).routes()
		call(t, h, http.MethodPut, path, `{"file_name":"first.json","geojson":`+drawnRoute(5)+`}`)

		// Replace it with a file that has elevations while the first lookup waits.
		recorded := `{"type":"FeatureCollection","features":[{"type":"Feature","properties":{},"geometry":{"type":"LineString","coordinates":[[-107.02,38.86,2854],[-107.03,38.87,2900]]}}]}`
		call(t, h, http.MethodPut, path, `{"file_name":"second.gpx","geojson":`+recorded+`}`)
		close(gate)
		time.Sleep(300 * time.Millisecond)

		r := call(t, h, http.MethodGet, path, "")
		if r.FileName != "second.gpx" || lookupOf(r) != "null" || !strings.Contains(string(r.GeoJSON), "2854") {
			t.Errorf("the replacement was overwritten by the old lookup: file=%s lookup=%s", r.FileName, lookupOf(r))
		}
	})
}
