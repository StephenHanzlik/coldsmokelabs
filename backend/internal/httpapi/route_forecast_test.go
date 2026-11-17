package httpapi

import (
	"encoding/json"
	"testing"
)

func TestRouteForecastPoints(t *testing.T) {
	// A flat 2D line first (its distance counts, its points don't), then a
	// climb to 3,770 m and back down.
	raw := json.RawMessage(`{"type":"FeatureCollection","features":[
		{"type":"Feature","properties":{},"geometry":{"type":"LineString","coordinates":[[-107.03,38.86],[-107.02,38.86]]}},
		{"type":"Feature","properties":{"name":"camp"},"geometry":{"type":"Point","coordinates":[-107.02,38.86]}},
		{"type":"Feature","properties":{},"geometry":{"type":"LineString","coordinates":[
			[-107.02,38.86,2800],[-107.02,38.87,2900],[-107.02,38.88,3000],[-107.02,38.89,3500],
			[-107.02,38.90,3770],[-107.02,38.91,3200],[-107.02,38.92,2850]]}}]}`)
	ps, ok := routeForecastPoints(raw)
	if !ok || len(ps) != 3 {
		t.Fatalf("got %v, %v", ps, ok)
	}
	want := []struct {
		role string
		lat  float64
		ft   float64
	}{
		{roleTrailhead, 38.86, 9186},
		// The median of the seven elevations is 3,000 m, first reached at the third point.
		{roleMiddle, 38.88, 9843},
		{roleHighPoint, 38.90, 12369},
	}
	for i, w := range want {
		if ps[i].Role != w.role || ps[i].Latitude != w.lat || ps[i].ElevationFt != w.ft {
			t.Fatalf("point %d: got %+v, want %+v", i, ps[i], w)
		}
	}
	// The trailhead is past the 2D line's ~867 m, and each 0.01° of latitude is ~1,112 m more.
	if d := ps[0].DistanceM; d < 860 || d > 875 {
		t.Fatalf("trailhead at %v m", d)
	}
	if d := ps[1].DistanceM - ps[0].DistanceM; d < 2220 || d > 2228 {
		t.Fatalf("middle %v m past the trailhead", d)
	}

	if _, ok := routeForecastPoints(json.RawMessage(`{"type":"FeatureCollection","features":[
		{"type":"Feature","properties":{},"geometry":{"type":"LineString","coordinates":[[-107.03,38.86],[-107.02,38.86]]}}]}`)); ok {
		t.Fatal("a route with no elevations gave points")
	}
}
