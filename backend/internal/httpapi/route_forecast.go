package httpapi

import (
	"encoding/json"
	"errors"
	"log"
	"math"
	"net/http"
	"sort"

	"github.com/jackc/pgx/v5"

	"coldsmokelabs/internal/db"
	"coldsmokelabs/internal/geo"
	"coldsmokelabs/internal/openmeteo"
)

// The forecast for a trip's planned route, on the trip's day, for Plan's
// overview column: three points read from the route's own elevations (its
// trailhead, the point where it first reaches its median elevation, and its
// high point), each forecast by Open-Meteo at that elevation. It needs only
// trip access, not the Conditions list: it's part of planning the trip, and
// one request covers all three points. Nothing is stored.

// Roles of the three points, in the order they're answered.
const (
	roleTrailhead = "trailhead"
	roleMiddle    = "middle"
	roleHighPoint = "high_point"
)

// A route with no elevations can't be placed on the profile or forecast by
// elevation; the browser or the backend fills them in, so this is a route
// whose lookup is still pending or failed.
const routeForecastNoElevations = "no_elevations"

type routeForecastPoint struct {
	Role        string  `json:"role"`
	Latitude    float64 `json:"latitude"`
	Longitude   float64 `json:"longitude"`
	ElevationFt float64 `json:"elevation_ft"`
	// Along the route's lines, in file order, as the browser's profile measures it.
	DistanceM float64 `json:"distance_m"`
	// Null unless the forecast's status is "ready".
	Forecast *openmeteo.DaySummary `json:"forecast"`
}

type routeForecast struct {
	// "ready", "too_far" (with available_from), "past", or "no_elevations".
	Status        string `json:"status"`
	Date          string `json:"date,omitempty"`
	AvailableFrom string `json:"available_from,omitempty"`
	Timezone      string `json:"timezone,omitempty"`
	Model         string `json:"model,omitempty"`
	Attribution   string `json:"attribution,omitempty"`
	// The highest of the points' touring-hours freezing levels.
	FreezingLevelFt *float64             `json:"freezing_level_ft"`
	Points          []routeForecastPoint `json:"points"`
}

// Matches the browser's haversine (frontend/src/api/routeFile.ts), so
// distances land on its profile.
const earthRadiusM = 6_371_008.8

func haversineM(a, b []float64) float64 {
	rad := math.Pi / 180
	dLat := (b[1] - a[1]) * rad
	dLon := (b[0] - a[0]) * rad
	h := math.Pow(math.Sin(dLat/2), 2) + math.Cos(a[1]*rad)*math.Cos(b[1]*rad)*math.Pow(math.Sin(dLon/2), 2)
	return 2 * earthRadiusM * math.Asin(math.Min(1, math.Sqrt(h)))
}

// routeForecastPoints picks the trailhead, middle, and high point from a
// stored route's lines. Distances count only along the lines, as the
// browser's profile does; only lines with an elevation at every position
// give points. ok is false when no line has elevations.
func routeForecastPoints(raw json.RawMessage) (points []routeForecastPoint, ok bool) {
	var fc struct {
		Features []struct {
			Geometry struct {
				Type        string          `json:"type"`
				Coordinates json.RawMessage `json:"coordinates"`
			} `json:"geometry"`
		} `json:"features"`
	}
	if err := json.Unmarshal(raw, &fc); err != nil {
		return nil, false
	}
	type sample struct {
		lon, lat, eleM, distM float64
	}
	var samples []sample
	var dist float64
	for _, f := range fc.Features {
		if f.Geometry.Type != "LineString" {
			continue
		}
		var cs [][]float64
		if err := json.Unmarshal(f.Geometry.Coordinates, &cs); err != nil {
			continue
		}
		hasEle := true
		for _, c := range cs {
			if len(c) < 3 {
				hasEle = false
				break
			}
		}
		for i, c := range cs {
			if len(c) < 2 {
				continue
			}
			if i > 0 && len(cs[i-1]) >= 2 {
				dist += haversineM(cs[i-1], c)
			}
			if hasEle {
				samples = append(samples, sample{c[0], c[1], c[2], dist})
			}
		}
	}
	if len(samples) == 0 {
		return nil, false
	}

	high := 0
	eles := make([]float64, len(samples))
	for i, s := range samples {
		eles[i] = s.eleM
		if s.eleM > samples[high].eleM {
			high = i
		}
	}
	sort.Float64s(eles)
	median := eles[len(eles)/2]
	if len(eles)%2 == 0 {
		median = (eles[len(eles)/2-1] + eles[len(eles)/2]) / 2
	}
	// The first time the route reaches its median elevation: on the way up,
	// for a route that starts low.
	middle := 0
	for i, s := range samples {
		if s.eleM >= median {
			middle = i
			break
		}
	}
	at := func(role string, i int) routeForecastPoint {
		s := samples[i]
		return routeForecastPoint{
			Role:        role,
			Latitude:    s.lat,
			Longitude:   s.lon,
			ElevationFt: math.Round(s.eleM * geo.FeetPerMeter),
			DistanceM:   math.Round(s.distM),
		}
	}
	return []routeForecastPoint{at(roleTrailhead, 0), at(roleMiddle, middle), at(roleHighPoint, high)}, true
}

// getRouteForecast answers the planned route's forecast, or null when the
// trip has no planned route.
func (s *Server) getRouteForecast(w http.ResponseWriter, r *http.Request) {
	if s.layers.Forecast == nil {
		writeError(w, http.StatusServiceUnavailable, "the model forecast isn't set up on this server")
		return
	}
	tripID, err := tripIDFromRequest(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid trip id")
		return
	}
	route, err := s.q.GetTripRoute(r.Context(), db.GetTripRouteParams{TripID: tripID, Kind: db.RouteKindPlanned})
	if errors.Is(err, pgx.ErrNoRows) {
		writeJSON(w, http.StatusOK, nil)
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to load route")
		return
	}
	trip, err := s.q.GetTrip(r.Context(), tripID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to load trip")
		return
	}

	points, ok := routeForecastPoints(route.Geojson)
	if !ok {
		writeJSON(w, http.StatusOK, routeForecast{Status: routeForecastNoElevations, Points: []routeForecastPoint{}})
		return
	}
	date := ""
	if trip.StartDate.Valid {
		date = trip.StartDate.Time.Format("2006-01-02")
	}
	spots := make([]openmeteo.Spot, len(points))
	for i, p := range points {
		spots[i] = openmeteo.Spot{Lat: p.Latitude, Lon: p.Longitude, ElevationM: p.ElevationFt / geo.FeetPerMeter}
	}
	day, err := s.layers.Forecast.Day(r.Context(), spots, date)
	if errors.Is(err, openmeteo.ErrBadElevation) {
		writeError(w, http.StatusUnprocessableEntity, "the route's elevations are out of range for a forecast")
		return
	}
	if err != nil {
		log.Printf("route forecast: %v", err)
		writeError(w, http.StatusBadGateway, "Open-Meteo didn't answer; try again shortly")
		return
	}

	out := routeForecast{
		Status:        day.Status,
		Date:          day.Date,
		AvailableFrom: day.AvailableFrom,
		Timezone:      day.Timezone,
		Model:         day.Model,
		Attribution:   day.Attribution,
		Points:        points,
	}
	if day.Status == openmeteo.DayReady && len(day.Spots) == len(points) {
		for i := range out.Points {
			sp := day.Spots[i]
			out.Points[i].Forecast = &sp
			if v := sp.FreezingLevelFt; v != nil && (out.FreezingLevelFt == nil || *v > *out.FreezingLevelFt) {
				out.FreezingLevelFt = v
			}
		}
	}
	writeJSON(w, http.StatusOK, out)
}
