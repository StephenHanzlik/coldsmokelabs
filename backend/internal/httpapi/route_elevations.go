package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"math"
	"time"

	"coldsmokelabs/internal/db"
	"coldsmokelabs/internal/terrain"
)

// Routes drawn in a mapping tool (CalTopo, for example) often have no
// elevations. The browser fills those lines in from the AWS Terrain Tiles
// when the file is parsed and sends them marked "elevation_source":
// "terrain", so most saves arrive complete and are stored as they are. A line
// that still arrives with no elevations is filled in here, by the same method
// (package terrain), after the save: the route is stored with
// elevation_lookup "pending", and the lookup records "done" or "failed".

// How long a background fill may run before it's given up. A route reads a
// handful of tiles, each a second or so at worst.
const elevationLookupTimeout = 2 * time.Minute

// A lookup still pending after this long was cut off (by a restart, say) and
// is reported as failed. Longer than elevationLookupTimeout, with room to spare.
const elevationLookupStale = 3 * time.Minute

var (
	lookupPending = "pending"
	lookupDone    = "done"
	lookupFailed  = "failed"
)

// The range of a terrain elevation, in meters: below the Dead Sea's shore to
// above Everest, with room to spare.
const (
	minElevationM = -500
	maxElevationM = 9000
)

// checkTerrainLine checks a line the browser filled in: one elevation for
// every position, each a plausible one. Elevations from the user's own file
// aren't checked this way; they're stored as the file had them.
func checkTerrainLine(coords [][]float64) error {
	for _, c := range coords {
		if len(c) != 3 {
			return errors.New(`a line marked "elevation_source": "terrain" needs an elevation for every position`)
		}
		if math.IsNaN(c[2]) || math.IsInf(c[2], 0) || c[2] < minElevationM || c[2] > maxElevationM {
			return errors.New("terrain elevations must be between -500 and 9,000 meters")
		}
	}
	return nil
}

// lookUpRouteElevations fills in a just-saved route's missing elevations and
// records the outcome. It runs after the save's response is sent, so it uses
// its own context. If the route was replaced meanwhile, the result is dropped.
func (s *Server) lookUpRouteElevations(route db.TripRoute) {
	ctx, cancel := context.WithTimeout(context.Background(), elevationLookupTimeout)
	defer cancel()

	geojson, filled, err := terrain.FillRoute(ctx, route.Geojson, s.terrain)
	status := &lookupDone
	if !filled {
		status = &lookupFailed
		log.Printf("route %s: filling in elevations: %v", route.ID, err)
	}
	// A fresh context: the lookup's may have run out, but the result still
	// needs recording.
	saveCtx, saveCancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer saveCancel()
	if _, err := s.q.FinishTripRouteElevationLookup(saveCtx, db.FinishTripRouteElevationLookupParams{
		ID:              route.ID,
		UpdatedAt:       route.UpdatedAt,
		Geojson:         geojson,
		ElevationLookup: status,
	}); err != nil {
		log.Printf("route %s: recording elevation lookup: %v", route.ID, err)
	}
}

// routeLineSource reads a feature's elevation_source, or "" if it has none.
func routeLineSource(props map[string]json.RawMessage) string {
	var src string
	if raw, ok := props["elevation_source"]; ok {
		_ = json.Unmarshal(raw, &src)
	}
	return src
}
