package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"testing"

	"coldsmokelabs/internal/openmeteo"
)

// A flat 2D line first (its distance counts, its points don't), then a climb
// from 2,800 m to 3,770 m and back down to 2,850 m.
var climb = json.RawMessage(`{"type":"FeatureCollection","features":[
	{"type":"Feature","properties":{},"geometry":{"type":"LineString","coordinates":[[-107.03,38.86],[-107.02,38.86]]}},
	{"type":"Feature","properties":{"name":"camp"},"geometry":{"type":"Point","coordinates":[-107.02,38.86]}},
	{"type":"Feature","properties":{},"geometry":{"type":"LineString","coordinates":[
		[-107.02,38.86,2800],[-107.02,38.87,2900],[-107.02,38.88,3000],[-107.02,38.89,3500],
		[-107.02,38.90,3770],[-107.02,38.91,3200],[-107.02,38.92,2850]]}}]}`)

func TestRouteEnds(t *testing.T) {
	samples := routeSamples(climb)
	if len(samples) != 7 {
		t.Fatalf("got %d samples", len(samples))
	}
	th, top := routeEnds(samples)
	if th.Role != roleTrailhead || th.Latitude != 38.86 || th.ElevationFt != 9186 {
		t.Fatalf("trailhead %+v", th)
	}
	if top.Role != roleHighPoint || top.Latitude != 38.90 || top.ElevationFt != 12369 {
		t.Fatalf("summit %+v", top)
	}
	// The trailhead is past the 2D line's ~867 m, and each 0.01° of latitude is ~1,112 m more.
	if d := *th.DistanceM; d < 860 || d > 875 {
		t.Fatalf("trailhead at %v m", d)
	}
	if d := *top.DistanceM - *th.DistanceM; d < 4440 || d > 4456 {
		t.Fatalf("summit %v m past the trailhead", d)
	}

	if s := routeSamples(json.RawMessage(`{"type":"FeatureCollection","features":[
		{"type":"Feature","properties":{},"geometry":{"type":"LineString","coordinates":[[-107.03,38.86],[-107.02,38.86]]}}]}`)); len(s) != 0 {
		t.Fatal("a route with no elevations gave samples")
	}
}

func TestFreezingPoint(t *testing.T) {
	samples := routeSamples(climb)
	th, _ := routeEnds(samples)

	// 3,250 m is first reached halfway from 3,000 m to 3,500 m, on the way up.
	p, on := freezingPoint(samples, 3250*3.28084)
	if !on || p.Role != roleFreezingLevel || p.Latitude < 38.8849 || p.Latitude > 38.8851 || p.ElevationFt != 10663 {
		t.Fatalf("on the route: %+v, %v", p, on)
	}
	if d := *p.DistanceM - *th.DistanceM; d < 2774 || d > 2786 {
		t.Fatalf("freezing level %v m past the trailhead", d)
	}

	// Above the summit: no distance, placed at the summit.
	if p, on := freezingPoint(samples, 4000*3.28084); on || p.DistanceM != nil || p.Latitude != 38.90 {
		t.Fatalf("above: %+v, %v", p, on)
	}
	// Below the lowest point: placed there.
	if p, on := freezingPoint(samples, 2500*3.28084); on || p.DistanceM != nil || p.Latitude != 38.86 {
		t.Fatalf("below: %+v, %v", p, on)
	}
	// Between the low point and the trailhead, on a route that drops first:
	// on the way down, not at the trailhead.
	dip := []routeSample{{-107, 38.86, 3000, 0}, {-107, 38.87, 2600, 1000}, {-107, 38.88, 3400, 2000}}
	if p, on := freezingPoint(dip, 2800*3.28084); !on || *p.DistanceM != 500 {
		t.Fatalf("a route that drops first: %+v, %v", p, on)
	}
}

func fl(ft float64) openmeteo.DaySummary {
	return openmeteo.DaySummary{Sky: "snow", FreezingLevelFt: &ft}
}

func TestBuildRouteForecast(t *testing.T) {
	samples := routeSamples(climb)
	var asked [][]openmeteo.Spot
	day := func(fls ...float64) dayFunc {
		return func(_ context.Context, spots []openmeteo.Spot, date string) (*openmeteo.DayForecast, error) {
			asked = append(asked, spots)
			f := &openmeteo.DayForecast{Status: openmeteo.DayReady, Date: "2026-11-21"}
			for range spots {
				f.Spots = append(f.Spots, fl(fls[len(asked)-1]))
			}
			return f, nil
		}
	}

	// The higher of the two freezing levels, on the route: asked for there, at its elevation.
	asked = nil
	out, err := buildRouteForecast(context.Background(), samples, "2026-11-21", day(3250*3.28084, 3250*3.28084))
	if err != nil {
		t.Fatal(err)
	}
	if len(out.Points) != 3 || out.Points[1].Role != roleFreezingLevel || out.Points[1].Forecast == nil || len(asked) != 2 {
		t.Fatalf("on the route: %+v after %d requests", out.Points, len(asked))
	}
	if e := asked[1][0].ElevationM; e < 3249.9 || e > 3250.1 {
		t.Fatalf("freezing level asked at %v m", e)
	}

	// Above the summit: its band with no weather, and no second request.
	asked = nil
	out, err = buildRouteForecast(context.Background(), samples, "2026-11-21", day(4000*3.28084))
	if err != nil || len(out.Points) != 3 || out.Points[1].Forecast != nil || out.Points[1].DistanceM != nil || len(asked) != 1 {
		t.Fatalf("above: %+v, %v after %d requests", out.Points, err, len(asked))
	}

	// The second request failing leaves the band without weather.
	calls := 0
	failing := func(_ context.Context, spots []openmeteo.Spot, _ string) (*openmeteo.DayForecast, error) {
		calls++
		if calls > 1 {
			return nil, errors.New("timeout")
		}
		return &openmeteo.DayForecast{Status: openmeteo.DayReady, Spots: []openmeteo.DaySummary{fl(10663), fl(10663)}}, nil
	}
	if out, err := buildRouteForecast(context.Background(), samples, "", failing); err != nil || out.Status != openmeteo.DayReady || out.Points[1].Forecast != nil {
		t.Fatalf("second request failing: %+v, %v", out, err)
	}

	// Not ready: the two ends alone.
	tooFar := func(context.Context, []openmeteo.Spot, string) (*openmeteo.DayForecast, error) {
		return &openmeteo.DayForecast{Status: openmeteo.DayTooFar, AvailableFrom: "2026-12-01"}, nil
	}
	if out, _ := buildRouteForecast(context.Background(), samples, "2026-12-16", tooFar); len(out.Points) != 2 || out.Points[0].Forecast != nil {
		t.Fatalf("too far: %+v", out)
	}
}
