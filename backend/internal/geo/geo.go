// Package geo holds the small amount of geometry the map layers share: a
// bounding box from a map's view, and distances between points.
package geo

import (
	"errors"
	"math"
	"strconv"
	"strings"
)

// BBox is a map view's bounds in degrees.
type BBox struct {
	West, South, East, North float64
}

var ErrBadBBox = errors.New("bbox must be west,south,east,north in degrees")

// ParseBBox reads "west,south,east,north", as a map's getBounds gives it.
// Views across the antimeridian aren't supported: nothing these layers cover
// is near it.
func ParseBBox(s string) (BBox, error) {
	parts := strings.Split(s, ",")
	if len(parts) != 4 {
		return BBox{}, ErrBadBBox
	}
	var v [4]float64
	for i, p := range parts {
		f, err := strconv.ParseFloat(strings.TrimSpace(p), 64)
		if err != nil || math.IsNaN(f) || math.IsInf(f, 0) {
			return BBox{}, ErrBadBBox
		}
		v[i] = f
	}
	b := BBox{West: v[0], South: v[1], East: v[2], North: v[3]}
	if b.West < -180 || b.East > 180 || b.South < -90 || b.North > 90 || b.West >= b.East || b.South >= b.North {
		return BBox{}, ErrBadBBox
	}
	return b, nil
}

func (b BBox) Contains(lat, lon float64) bool {
	return lat >= b.South && lat <= b.North && lon >= b.West && lon <= b.East
}

func (b BBox) Center() (lat, lon float64) {
	return (b.South + b.North) / 2, (b.West + b.East) / 2
}

// HaversineMiles is the great-circle distance between two points.
func HaversineMiles(lat1, lon1, lat2, lon2 float64) float64 {
	const earthRadiusMiles = 3958.8
	toRad := func(deg float64) float64 { return deg * math.Pi / 180 }
	dLat := toRad(lat2 - lat1)
	dLon := toRad(lon2 - lon1)
	a := math.Sin(dLat/2)*math.Sin(dLat/2) +
		math.Cos(toRad(lat1))*math.Cos(toRad(lat2))*math.Sin(dLon/2)*math.Sin(dLon/2)
	return earthRadiusMiles * 2 * math.Atan2(math.Sqrt(a), math.Sqrt(1-a))
}

// Unit conversions the upstreams need.
const FeetPerMeter = 3.28084

func CToF(c float64) float64 { return c*9/5 + 32 }

// Round1 rounds to one decimal place, so responses don't carry float noise.
func Round1(v float64) float64 { return math.Round(v*10) / 10 }
