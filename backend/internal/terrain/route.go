package terrain

import (
	"context"
	"encoding/json"
	"errors"
)

// Source is the elevation_source a filled line is marked with.
const Source = "terrain"

type feature struct {
	Type       string                     `json:"type"`
	Properties map[string]json.RawMessage `json:"properties"`
	Geometry   struct {
		Type        string          `json:"type"`
		Coordinates json.RawMessage `json:"coordinates"`
	} `json:"geometry"`
}

type collection struct {
	Type     string    `json:"type"`
	Features []feature `json:"features"`
}

// missing reports whether no position in a line has an elevation. A line
// with even one keeps what the file gave it.
func missing(coords [][]float64) bool {
	for _, c := range coords {
		if len(c) >= 3 {
			return false
		}
	}
	return true
}

// NeedsElevations reports whether some LineString in a route has no
// elevations at all.
func NeedsElevations(raw json.RawMessage) bool {
	var fc collection
	if err := json.Unmarshal(raw, &fc); err != nil {
		return false
	}
	for _, f := range fc.Features {
		if f.Geometry.Type != "LineString" {
			continue
		}
		var coords [][]float64
		if json.Unmarshal(f.Geometry.Coordinates, &coords) == nil && missing(coords) {
			return true
		}
	}
	return false
}

// ErrTooManyPoints means filling the route would take it past MaxPoints.
var ErrTooManyPoints = errors.New("route has too many points to fill in elevations")

// FillRoute adds elevations to every LineString of a GeoJSON
// FeatureCollection that has none, densifying it first, and marks each one
// with "elevation_source": "terrain". Lines that already have elevations, and
// all other features, are left as they are. A line's coordTimes, if any, are
// interpolated to match. It returns the route unchanged and an error if any
// line couldn't be filled; then nothing is filled.
func FillRoute(ctx context.Context, raw json.RawMessage, src TileSource) (json.RawMessage, bool, error) {
	var fc collection
	if err := json.Unmarshal(raw, &fc); err != nil {
		return raw, false, err
	}
	type plan struct {
		feature int
		coords  [][]float64
		seg     []int
		frac    []float64
	}
	var plans []plan
	total := 0
	for i, f := range fc.Features {
		var coords [][]float64
		if f.Geometry.Type == "LineString" && json.Unmarshal(f.Geometry.Coordinates, &coords) == nil && missing(coords) && len(coords) >= 2 {
			dense, seg, frac := Densify(coords)
			plans = append(plans, plan{i, dense, seg, frac})
			total += len(dense)
		} else if f.Geometry.Type == "LineString" {
			total += len(coords)
		}
	}
	if len(plans) == 0 {
		return raw, false, nil
	}
	if total > MaxPoints {
		return raw, false, ErrTooManyPoints
	}

	sampler := NewSampler(src)
	for _, p := range plans {
		withEle := make([][]float64, len(p.coords))
		for k, c := range p.coords {
			e, err := sampler.Elevation(ctx, c[0], c[1])
			if err != nil {
				return raw, false, err
			}
			withEle[k] = []float64{c[0], c[1], e}
		}
		f := &fc.Features[p.feature]
		coords, err := json.Marshal(withEle)
		if err != nil {
			return raw, false, err
		}
		f.Geometry.Coordinates = coords
		if f.Properties == nil {
			f.Properties = map[string]json.RawMessage{}
		}
		f.Properties["elevation_source"] = json.RawMessage(`"` + Source + `"`)
		if rawTimes, ok := f.Properties["coordTimes"]; ok {
			var times []*string
			if json.Unmarshal(rawTimes, &times) == nil && len(times) == len(p.seg)-countAdded(p.frac) {
				t, err := json.Marshal(interpolateTimes(times, p.seg, p.frac))
				if err != nil {
					return raw, false, err
				}
				f.Properties["coordTimes"] = t
			}
		}
	}
	out, err := json.Marshal(fc)
	if err != nil {
		return raw, false, err
	}
	return out, true, nil
}

func countAdded(frac []float64) int {
	n := 0
	for _, f := range frac {
		if f != 0 && f != 1 {
			n++
		}
	}
	return n
}
