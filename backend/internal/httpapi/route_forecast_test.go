package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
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

func TestMidPoint(t *testing.T) {
	samples := routeSamples(climb)
	th, top := routeEnds(samples)

	// Halfway from 9,186 ft to 12,369 ft is 10,778 ft (3,285 m), first
	// reached 57% of the way from 3,000 m to 3,500 m, on the way up.
	p := midPoint(samples, th, top)
	if p.Role != roleMidRoute || p.ElevationFt != 10778 || p.Latitude < 38.8856 || p.Latitude > 38.8858 {
		t.Fatalf("mid-route %+v", p)
	}
	if d := *p.DistanceM - *th.DistanceM; d < 2850 || d > 2866 {
		t.Fatalf("mid-route %v m past the trailhead", d)
	}

	// A route that drops before it climbs: on the climb, not the drop.
	dip := []routeSample{{-107, 38.86, 3000, 0}, {-107, 38.87, 2600, 1000}, {-107, 38.88, 3400, 2000}}
	dth, dtop := routeEnds(dip)
	if p := midPoint(dip, dth, dtop); p.ElevationFt != 10499 || *p.DistanceM != 1750 {
		t.Fatalf("a route that drops first: %+v", p)
	}

	// A flat route: the trailhead itself.
	flat := []routeSample{{-107, 38.86, 3000, 0}, {-107, 38.87, 3000, 1000}}
	fth, ftop := routeEnds(flat)
	if p := midPoint(flat, fth, ftop); *p.DistanceM != 0 {
		t.Fatalf("a flat route: %+v", p)
	}
}

func TestBuildRouteForecast(t *testing.T) {
	samples := routeSamples(climb)
	var asked [][]openmeteo.Spot
	fls := []float64{9000, 11000, 10000}
	day := func(_ context.Context, spots []openmeteo.Spot, date string) (*openmeteo.DayForecast, error) {
		asked = append(asked, spots)
		f := &openmeteo.DayForecast{Status: openmeteo.DayReady, Date: "2026-11-21"}
		for i := range spots {
			ft := fls[i]
			f.Spots = append(f.Spots, openmeteo.DaySummary{Sky: "snow", FreezingLevelFt: &ft})
		}
		return f, nil
	}

	// One request for all three, at their own elevations; the highest freezing level.
	out, err := buildRouteForecast(context.Background(), samples, "2026-11-21", day)
	if err != nil {
		t.Fatal(err)
	}
	roles := []string{}
	for _, p := range out.Points {
		roles = append(roles, p.Role)
		if p.Forecast == nil {
			t.Fatalf("%s has no forecast", p.Role)
		}
	}
	if len(asked) != 1 || len(asked[0]) != 3 || fmt.Sprint(roles) != "[trailhead mid_route high_point]" || *out.FreezingLevelFt != 11000 {
		t.Fatalf("got %v, freezing %v after %d requests", roles, *out.FreezingLevelFt, len(asked))
	}
	if e := asked[0][1].ElevationM; e < 3285 || e > 3285.2 {
		t.Fatalf("mid-route asked at %v m", e)
	}

	// Not ready: the three points, placed, with no weather.
	tooFar := func(context.Context, []openmeteo.Spot, string) (*openmeteo.DayForecast, error) {
		return &openmeteo.DayForecast{Status: openmeteo.DayTooFar, AvailableFrom: "2026-12-01"}, nil
	}
	if out, _ := buildRouteForecast(context.Background(), samples, "2026-12-16", tooFar); len(out.Points) != 3 || out.Points[0].Forecast != nil {
		t.Fatalf("too far: %+v", out)
	}

	// Open-Meteo failing fails the answer.
	failing := func(context.Context, []openmeteo.Spot, string) (*openmeteo.DayForecast, error) {
		return nil, errors.New("timeout")
	}
	if _, err := buildRouteForecast(context.Background(), samples, "", failing); err == nil {
		t.Fatal("no error from a failed request")
	}
}

// The Route planner sends its three points; they come back in order, with
// their elevations in feet and no distances (the browser keeps those).
func TestParseRoutePoints(t *testing.T) {
	q := func(th, mid, top string) url.Values {
		v := url.Values{}
		for k, x := range map[string]string{"trailhead": th, "mid_route": mid, "high_point": top} {
			if x != "" {
				v.Set(k, x)
			}
		}
		return v
	}
	pts, err := parseRoutePoints(q(" 38.86,-107.02,2800", "38.88, -107.02 ,3285.1", "38.9,-107.02,3770"))
	if err != nil {
		t.Fatal(err)
	}
	roles := []string{}
	for _, p := range pts {
		roles = append(roles, p.Role)
		if p.DistanceM != nil || p.Forecast != nil {
			t.Fatalf("%s came with %v, %v", p.Role, p.DistanceM, p.Forecast)
		}
	}
	if fmt.Sprint(roles) != "[trailhead mid_route high_point]" || pts[1].ElevationFt != 10778 || pts[2].Latitude != 38.9 {
		t.Fatalf("got %+v", pts)
	}
	ok := "38.88,-107.02,3285"
	for _, bad := range []url.Values{
		{},
		q("38.86,-107.02,2800", "", "38.9,-107.02,3770"),
		q("38.86,-107.02", ok, "38.9,-107.02,3770"),
		q("38.86,-107.02,2800,1", ok, "38.9,-107.02,3770"),
		q("38.86,-107.02,high", ok, "38.9,-107.02,3770"),
		q("38.86,-107.02,NaN", ok, "38.9,-107.02,3770"),
		q("98.86,-107.02,2800", ok, "38.9,-107.02,3770"),
		q("38.86,-207.02,2800", ok, "38.9,-107.02,3770"),
		q("38.86,-107.02,2800", ok, "38.9,-107.02,12370"),
	} {
		if _, err := parseRoutePoints(bad); err == nil {
			t.Errorf("%v: no error", bad)
		}
	}
}

// Placed points are forecast as they are, in one request.
func TestForecastRoutePoints(t *testing.T) {
	pts, err := parseRoutePoints(url.Values{
		"trailhead":  {"38.86,-107.02,2800"},
		"mid_route":  {"38.88,-107.02,3285"},
		"high_point": {"38.9,-107.02,3770"},
	})
	if err != nil {
		t.Fatal(err)
	}
	var asked []openmeteo.Spot
	day := func(_ context.Context, spots []openmeteo.Spot, date string) (*openmeteo.DayForecast, error) {
		asked = spots
		f := &openmeteo.DayForecast{Status: openmeteo.DayReady, Date: date}
		for range spots {
			f.Spots = append(f.Spots, openmeteo.DaySummary{Sky: "clear"})
		}
		return f, nil
	}
	out, err := forecastRoutePoints(context.Background(), pts, "2026-11-21", day)
	if err != nil {
		t.Fatal(err)
	}
	if out.Status != openmeteo.DayReady || out.Date != "2026-11-21" || len(out.Points) != 3 || out.Points[2].Forecast == nil {
		t.Fatalf("got %+v", out)
	}
	if len(asked) != 3 || asked[0].Lat != 38.86 || asked[2].ElevationM < 3769.9 || asked[2].ElevationM > 3770.1 {
		t.Fatalf("asked %+v", asked)
	}
}
