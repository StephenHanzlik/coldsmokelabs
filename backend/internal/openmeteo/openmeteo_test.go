package openmeteo

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"

	"coldsmokelabs/internal/geo"
)

// fakeOpenMeteo answers every location with the same series: 72 hours at
// -5 °C now, 1 cm of snow an hour for the first 24 hours and none after,
// gusts rising to 40 mph at hour 10, and a 2,000 m freezing level. One
// location comes back as an object, several as an array, as Open-Meteo does.
func fakeOpenMeteo(t *testing.T, calls *atomic.Int32, locations *atomic.Int32) *httptest.Server {
	t.Helper()
	return httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		lats := strings.Split(r.URL.Query().Get("latitude"), ",")
		lons := strings.Split(r.URL.Query().Get("longitude"), ",")
		if len(lats) != len(lons) {
			http.Error(w, `{"error":true,"reason":"mismatched"}`, http.StatusBadRequest)
			return
		}
		locations.Add(int32(len(lats)))
		var locs []map[string]any
		for i := range lats {
			times := make([]string, 72)
			temp := make([]any, 72)
			snow := make([]any, 72)
			gust := make([]any, 72)
			fl := make([]any, 72)
			for h := range times {
				times[h] = fmt.Sprintf("2026-11-17T%02d:00", h%24)
				temp[h] = -5.0
				snow[h] = 0.0
				if h < 24 {
					snow[h] = 1.0
				}
				gust[h] = 10.0
				fl[h] = 2000.0
			}
			gust[10] = 40.0
			temp[0] = nil // a missing first hour falls through to the next
			temp[1] = -5.0
			locs = append(locs, map[string]any{
				"latitude": json.Number(lats[i]), "longitude": json.Number(lons[i]), "elevation": 3000.0, "timezone": "GMT",
				"hourly": map[string]any{
					"time": times, "temperature_2m": temp, "snowfall": snow,
					"wind_gusts_10m": gust, "freezing_level_height": fl,
				},
				"daily": map[string]any{
					"time": []string{"2026-11-17", "2026-11-18"}, "temperature_2m_max": []any{0.0, nil},
					"temperature_2m_min": []any{-10.0, -12.0}, "snowfall_sum": []any{25.4, 0.0},
					"precipitation_sum": []any{25.4, 0.0}, "wind_gusts_10m_max": []any{40.2, 12.0},
					"wind_direction_10m_dominant": []any{270.0, 180.0},
				},
			})
		}
		if len(locs) == 1 {
			_ = json.NewEncoder(w).Encode(locs[0])
			return
		}
		_ = json.NewEncoder(w).Encode(locs)
	}))
}

func TestLatticePicksTheFinestSpacingThatFits(t *testing.T) {
	// About 0.2° square: fits at the finest spacing.
	small := geo.BBox{West: -105.9, South: 39.7, East: -105.7, North: 39.9}
	step, lonStep, points, err := lattice(small)
	if err != nil || step != 0.03 {
		t.Fatalf("small view: step %v, err %v", step, err)
	}
	if lonStep != 0.03*lonStepRatio || len(points) == 0 || len(points) > MaxCells {
		t.Fatalf("small view: lon step %v, %d points", lonStep, len(points))
	}
	// Points sit on fixed multiples, so the same point keeps its key in another view.
	shifted := geo.BBox{West: -105.85, South: 39.75, East: -105.65, North: 39.95}
	_, _, other, _ := lattice(shifted)
	keys := map[string]bool{}
	for _, p := range points {
		keys[p.key] = true
	}
	shared := 0
	for _, p := range other {
		if keys[p.key] {
			shared++
		}
	}
	if shared == 0 {
		t.Fatal("overlapping views share no grid points")
	}

	// A whole state needs a coarser spacing.
	state := geo.BBox{West: -109, South: 37, East: -102, North: 41}
	step, _, points, err = lattice(state)
	if err != nil || step <= 0.12 || len(points) > MaxCells {
		t.Fatalf("state view: step %v, %d points, err %v", step, len(points), err)
	}

	// The whole West is too much.
	if _, _, _, err := lattice(geo.BBox{West: -125, South: 31, East: -100, North: 49}); !errors.Is(err, ErrTooLarge) {
		t.Fatalf("west: want ErrTooLarge, got %v", err)
	}
}

func TestGridSummarisesAndCaches(t *testing.T) {
	var calls, locations atomic.Int32
	srv := fakeOpenMeteo(t, &calls, &locations)
	defer srv.Close()
	c := NewClient("test")
	c.BaseURL = srv.URL

	b := geo.BBox{West: -105.9, South: 39.7, East: -105.7, North: 39.9}
	grid, err := c.Grid(context.Background(), b)
	if err != nil {
		t.Fatal(err)
	}
	if len(grid.Cells) == 0 || grid.LatStep != 0.03 || grid.Model != Model {
		t.Fatalf("grid: %+v", grid)
	}
	cell := grid.Cells[0]
	want := map[string]float64{
		"temp_f":            23,  // -5 °C, from the first hour with a value
		"snow_24h_in":       9.4, // 24 cm
		"snow_72h_in":       9.4, // nothing after the first day
		"gust_max_24h_mph":  40,
		"freezing_level_ft": 6562, // 2,000 m
		"elevation_ft":      9843, // 3,000 m
	}
	got := map[string]*float64{
		"temp_f": cell.TempF, "snow_24h_in": cell.Snow24hIn, "snow_72h_in": cell.Snow72hIn,
		"gust_max_24h_mph": cell.GustMax24hMph, "freezing_level_ft": cell.FreezingLevelFt, "elevation_ft": cell.ElevationFt,
	}
	for k, v := range want {
		if got[k] == nil || *got[k] != v {
			t.Errorf("%s: got %v, want %v", k, got[k], v)
		}
	}
	if cell.ValidFrom != "2026-11-17T00:00Z" {
		t.Errorf("valid_from %q", cell.ValidFrom)
	}

	before := calls.Load()
	if _, err := c.Grid(context.Background(), b); err != nil {
		t.Fatal(err)
	}
	if calls.Load() != before {
		t.Fatal("a repeat view asked Open-Meteo again")
	}
}

func TestGridBatchesLargeViews(t *testing.T) {
	var calls, locations atomic.Int32
	srv := fakeOpenMeteo(t, &calls, &locations)
	defer srv.Close()
	c := NewClient("test")
	c.BaseURL = srv.URL

	// A view that needs well over one batch of points.
	grid, err := c.Grid(context.Background(), geo.BBox{West: -106.0, South: 39.6, East: -105.5, North: 39.9})
	if err != nil {
		t.Fatal(err)
	}
	if int(locations.Load()) != len(grid.Cells) || len(grid.Cells) <= batchSize || calls.Load() < 2 {
		t.Fatalf("%d cells, %d locations asked in %d calls", len(grid.Cells), locations.Load(), calls.Load())
	}
}

func TestPointForecast(t *testing.T) {
	var calls, locations atomic.Int32
	srv := fakeOpenMeteo(t, &calls, &locations)
	defer srv.Close()
	c := NewClient("test")
	c.BaseURL = srv.URL

	f, err := c.Point(context.Background(), 39.8, -105.78)
	if err != nil {
		t.Fatal(err)
	}
	if len(f.Daily) != 2 || len(f.Hourly) != 72 {
		t.Fatalf("%d days, %d hours", len(f.Daily), len(f.Hourly))
	}
	d := f.Daily[0]
	if *d.HighF != 32 || *d.LowF != 14 || *d.SnowIn != 10 || *d.PrecipIn != 1 || *d.GustMaxMph != 40 || *d.WindDirDeg != 270 {
		t.Fatalf("day 1: %+v", d)
	}
	if f.Daily[1].HighF != nil {
		t.Fatal("a missing high should stay null")
	}
	if *f.ElevationFt != 9843 {
		t.Fatalf("elevation %v", *f.ElevationFt)
	}
}

func TestUpstreamErrors(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusTooManyRequests)
		_, _ = w.Write([]byte(`{"error":true,"reason":"Daily API request limit exceeded"}`))
	}))
	defer srv.Close()
	c := NewClient("test")
	c.BaseURL = srv.URL
	_, err := c.Point(context.Background(), 39.8, -105.78)
	if !errors.Is(err, ErrUpstream) || !strings.Contains(err.Error(), "limit exceeded") {
		t.Fatalf("got %v", err)
	}
}
