package httpapi

import (
	"context"
	"encoding/json"
	"math"

	"companion/internal/weather"
)

// Routes drawn in a mapping tool (CalTopo, for example) are often exported
// with positions but no elevations, which leaves the route with no climb,
// high point, or profile. When a saved route's line lacks elevations, they
// are looked up from USGS (the same source the Weather page uses) in the
// background, and the line is marked with "elevation_source": "usgs" so the
// app can say so.
//
// USGS answers one point per request, can be slow, and drops the odd request,
// so only a sample of each line's points is looked up; the rest are filled in
// by distance along the line between the sampled neighbors. A line is filled
// as long as most of its samples come back.

// elevationLookup is satisfied by *weather.Client; tests pass a fake.
type elevationLookup interface {
	ElevationsMeters(ctx context.Context, pts []weather.LatLon) []*float64
}

const (
	// Points looked up per line, including both ends.
	elevationSamplesPerLine = 25
	// Share of a line's samples that must come back for it to be filled.
	minSampleShare = 0.75
	// Lines filled per route; a route with more is left as it is.
	maxElevationLines = 5
)

type geoFeature struct {
	Type       string                     `json:"type"`
	Properties map[string]json.RawMessage `json:"properties"`
	Geometry   struct {
		Type        string          `json:"type"`
		Coordinates json.RawMessage `json:"coordinates"`
	} `json:"geometry"`
}

type geoCollection struct {
	Type     string       `json:"type"`
	Features []geoFeature `json:"features"`
}

// linesMissingElevations returns the index and positions of each line where
// no position has an elevation.
func linesMissingElevations(fc geoCollection) (idx []int, lines [][][]float64) {
	for i, f := range fc.Features {
		if f.Geometry.Type != "LineString" {
			continue
		}
		var coords [][]float64
		if err := json.Unmarshal(f.Geometry.Coordinates, &coords); err != nil {
			continue
		}
		missing := true
		for _, c := range coords {
			if len(c) >= 3 {
				missing = false
				break
			}
		}
		if missing {
			idx = append(idx, i)
			lines = append(lines, coords)
		}
	}
	return idx, lines
}

// routeNeedsElevations reports whether a save should start a lookup: some
// line has no elevations, and there aren't too many such lines.
func routeNeedsElevations(raw json.RawMessage) bool {
	var fc geoCollection
	if err := json.Unmarshal(raw, &fc); err != nil {
		return false
	}
	idx, _ := linesMissingElevations(fc)
	return len(idx) > 0 && len(idx) <= maxElevationLines
}

// sampleIndexes picks up to n evenly spaced indexes into a line of length
// count, always including the first and last.
func sampleIndexes(count, n int) []int {
	if count <= n {
		out := make([]int, count)
		for i := range out {
			out[i] = i
		}
		return out
	}
	out := make([]int, 0, n)
	for k := 0; k < n; k++ {
		i := int(math.Round(float64(k) * float64(count-1) / float64(n-1)))
		if len(out) == 0 || out[len(out)-1] != i {
			out = append(out, i)
		}
	}
	return out
}

func distanceM(a, b []float64) float64 {
	const earthRadiusM = 6371008.8
	rad := math.Pi / 180
	dLat := (b[1] - a[1]) * rad
	dLon := (b[0] - a[0]) * rad
	h := math.Sin(dLat/2)*math.Sin(dLat/2) + math.Cos(a[1]*rad)*math.Cos(b[1]*rad)*math.Sin(dLon/2)*math.Sin(dLon/2)
	return 2 * earthRadiusM * math.Asin(math.Min(1, math.Sqrt(h)))
}

// interpolate fills every position's elevation from the sampled ones, by
// distance along the line between the nearest samples on either side.
// Positions before the first sample or after the last take its elevation.
func interpolate(coords [][]float64, samples []int, ele []float64) [][]float64 {
	along := make([]float64, len(coords))
	for i := 1; i < len(coords); i++ {
		along[i] = along[i-1] + distanceM(coords[i-1], coords[i])
	}
	out := make([][]float64, len(coords))
	s := 0
	for i, c := range coords {
		for s < len(samples)-2 && samples[s+1] < i {
			s++
		}
		var e float64
		switch {
		case len(samples) == 1:
			e = ele[0]
		default:
			a, b := samples[s], samples[s+1]
			span := along[b] - along[a]
			t := 0.0
			if span > 0 {
				t = (along[i] - along[a]) / span
			}
			e = ele[s] + (ele[s+1]-ele[s])*math.Max(0, math.Min(1, t))
		}
		out[i] = []float64{c[0], c[1], math.Round(e*10) / 10}
	}
	return out
}

// fillMissingElevations returns the route with elevations added to each line
// that has none, and whether anything was filled. A line is filled only if at
// least minSampleShare of its samples were looked up; the missing ones are
// bridged like any other in-between point. The input must already have
// passed validateRouteGeoJSON.
func fillMissingElevations(ctx context.Context, raw json.RawMessage, lookup elevationLookup) (json.RawMessage, bool) {
	var fc geoCollection
	if err := json.Unmarshal(raw, &fc); err != nil {
		return raw, false
	}
	idx, lines := linesMissingElevations(fc)
	if len(idx) == 0 || len(idx) > maxElevationLines {
		return raw, false
	}

	var pts []weather.LatLon
	samples := make([][]int, len(lines))
	for l, coords := range lines {
		samples[l] = sampleIndexes(len(coords), elevationSamplesPerLine)
		for _, i := range samples[l] {
			pts = append(pts, weather.LatLon{Lat: coords[i][1], Lon: coords[i][0]})
		}
	}

	got := lookup.ElevationsMeters(ctx, pts)
	filled := false
	next := 0
	for l, coords := range lines {
		var okIdx []int
		var ele []float64
		for k, e := range got[next : next+len(samples[l])] {
			if e != nil {
				okIdx = append(okIdx, samples[l][k])
				ele = append(ele, *e)
			}
		}
		next += len(samples[l])
		if len(ele) < 2 || float64(len(ele)) < minSampleShare*float64(len(samples[l])) {
			continue
		}
		withEle, err := json.Marshal(interpolate(coords, okIdx, ele))
		if err != nil {
			continue
		}
		f := &fc.Features[idx[l]]
		f.Geometry.Coordinates = withEle
		if f.Properties == nil {
			f.Properties = map[string]json.RawMessage{}
		}
		f.Properties["elevation_source"] = json.RawMessage(`"usgs"`)
		filled = true
	}
	if !filled {
		return raw, false
	}
	out, err := json.Marshal(fc)
	if err != nil {
		return raw, false
	}
	return out, true
}
