package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"math"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"coldsmokelabs/internal/db"
	"coldsmokelabs/internal/geo"
	"coldsmokelabs/internal/openmeteo"
)

// The weather on a trip's planned route around the trip's day, for the
// Route planner's view of a trip (#/route-planner/<tripId>, which Plan's
// Conditions section links to), at three elevations: the trailhead, the
// summit (the route's high point), and mid-route (halfway between them in
// elevation, where the route first reaches it). All three come from the
// route's own elevations and are forecast in one request. It needs trip
// access. Nothing is stored. A route that isn't a trip's yet, in the Route
// planner, is forecast by getPlannerRouteForecast below.

// Roles of the points, in the order they're answered.
const (
	roleTrailhead = "trailhead"
	roleMidRoute  = "mid_route"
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
	// Along the route's lines, in file order, as the browser's profile
	// measures it.
	DistanceM *float64 `json:"distance_m"`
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

// A position along the route with its elevation.
type routeSample struct {
	lon, lat, eleM, distM float64
}

// routeSamples reads a stored route's positions with elevations. Distances
// count only along the lines, as the browser's profile does; only lines
// with an elevation at every position give samples.
func routeSamples(raw json.RawMessage) []routeSample {
	var fc struct {
		Features []struct {
			Geometry struct {
				Type        string          `json:"type"`
				Coordinates json.RawMessage `json:"coordinates"`
			} `json:"geometry"`
		} `json:"features"`
	}
	if err := json.Unmarshal(raw, &fc); err != nil {
		return nil
	}
	var samples []routeSample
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
				samples = append(samples, routeSample{c[0], c[1], c[2], dist})
			}
		}
	}
	return samples
}

func routePoint(role string, lat, lon, eleFt float64, distM *float64) routeForecastPoint {
	return routeForecastPoint{Role: role, Latitude: lat, Longitude: lon, ElevationFt: math.Round(eleFt), DistanceM: distM}
}

func sampleDist(s routeSample) *float64 {
	d := math.Round(s.distM)
	return &d
}

// routeEnds picks the trailhead (the first position) and the summit (the
// highest; the first of equals).
func routeEnds(samples []routeSample) (trailhead, high routeForecastPoint) {
	hi := 0
	for i, s := range samples {
		if s.eleM > samples[hi].eleM {
			hi = i
		}
	}
	th, top := samples[0], samples[hi]
	return routePoint(roleTrailhead, th.lat, th.lon, th.eleM*geo.FeetPerMeter, sampleDist(th)),
		routePoint(roleHighPoint, top.lat, top.lon, top.eleM*geo.FeetPerMeter, sampleDist(top))
}

// midPoint is halfway between the trailhead's and the summit's elevations,
// where the route first reaches it, interpolated between the two positions
// either side. The route starts at the trailhead and reaches the summit, so
// it always gets there.
func midPoint(samples []routeSample, trailhead, high routeForecastPoint) routeForecastPoint {
	ft := (trailhead.ElevationFt + high.ElevationFt) / 2
	m := ft / geo.FeetPerMeter
	for i, s := range samples {
		if s.eleM >= m && i == 0 {
			return routePoint(roleMidRoute, s.lat, s.lon, ft, sampleDist(s))
		}
		if i == 0 {
			continue
		}
		a := samples[i-1]
		if a.eleM < m && s.eleM >= m {
			t := (m - a.eleM) / (s.eleM - a.eleM)
			lerp := func(x, y float64) float64 { return x + (y-x)*t }
			d := math.Round(lerp(a.distM, s.distM))
			return routePoint(roleMidRoute, lerp(a.lat, s.lat), lerp(a.lon, s.lon), ft, &d)
		}
	}
	// Unreachable: the summit is at least this high.
	return routePoint(roleMidRoute, high.Latitude, high.Longitude, ft, high.DistanceM)
}

// dayFunc forecasts a day at some spots: the Open-Meteo client's Day.
type dayFunc func(ctx context.Context, spots []openmeteo.Spot, date string) (*openmeteo.DayForecast, error)

func spotOf(p routeForecastPoint) openmeteo.Spot {
	return openmeteo.Spot{Lat: p.Latitude, Lon: p.Longitude, ElevationM: p.ElevationFt / geo.FeetPerMeter}
}

// buildRouteForecast forecasts the route's trailhead, mid-route, and
// summit around date, in one request.
func buildRouteForecast(ctx context.Context, samples []routeSample, date string, day dayFunc) (routeForecast, error) {
	th, top := routeEnds(samples)
	mid := midPoint(samples, th, top)
	return forecastRoutePoints(ctx, [3]routeForecastPoint{th, mid, top}, date, day)
}

// forecastRoutePoints forecasts three placed points (trailhead, mid-route,
// and summit, in that order) around date, in one request.
func forecastRoutePoints(ctx context.Context, pts [3]routeForecastPoint, date string, day dayFunc) (routeForecast, error) {
	th, mid, top := pts[0], pts[1], pts[2]
	f, err := day(ctx, []openmeteo.Spot{spotOf(th), spotOf(mid), spotOf(top)}, date)
	if err != nil {
		return routeForecast{}, err
	}
	out := routeForecast{
		Status:        f.Status,
		Date:          f.Date,
		AvailableFrom: f.AvailableFrom,
		Timezone:      f.Timezone,
		Model:         f.Model,
		Attribution:   f.Attribution,
		Points:        []routeForecastPoint{th, mid, top},
	}
	if f.Status != openmeteo.DayReady || len(f.Spots) != 3 {
		return out, nil
	}
	th.Forecast, mid.Forecast, top.Forecast = &f.Spots[0], &f.Spots[1], &f.Spots[2]
	out.Points = []routeForecastPoint{th, mid, top}
	for _, sp := range f.Spots {
		if v := sp.FreezingLevelFt; v != nil && (out.FreezingLevelFt == nil || *v > *out.FreezingLevelFt) {
			out.FreezingLevelFt = v
		}
	}
	return out, nil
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

	samples := routeSamples(route.Geojson)
	if len(samples) == 0 {
		writeJSON(w, http.StatusOK, routeForecast{Status: routeForecastNoElevations, Points: []routeForecastPoint{}})
		return
	}
	date := ""
	if trip.StartDate.Valid {
		date = trip.StartDate.Time.Format("2006-01-02")
	}
	out, err := buildRouteForecast(r.Context(), samples, date, s.layers.Forecast.Day)
	if errors.Is(err, openmeteo.ErrBadElevation) {
		writeError(w, http.StatusUnprocessableEntity, "the route's elevations are out of range for a forecast")
		return
	}
	if err != nil {
		log.Printf("route forecast: %v", err)
		writeUpstreamError(w, err, "Open-Meteo didn't answer; try again shortly")
		return
	}
	writeJSON(w, http.StatusOK, out)
}

// The Route planner's route, before it's a trip's: the same forecast, for a
// day the planner picks. The browser places the three points itself, exactly
// as routeEnds and midPoint do (frontend/src/api/routeForecast.ts, kept in
// step by both sides' tests), and sends each as "lat,lon,elevation_m" under
// its role: trailhead, mid_route, and high_point. date is "" for today. It
// sits under /api/conditions, so the same per-user limits apply, and nothing
// is stored. Distances stay with the browser, which has the line.
func (s *Server) getPlannerRouteForecast(w http.ResponseWriter, r *http.Request) {
	if s.layers.Forecast == nil {
		writeError(w, http.StatusServiceUnavailable, "the model forecast isn't set up on this server")
		return
	}
	q := r.URL.Query()
	pts, err := parseRoutePoints(q)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	date := q.Get("date")
	if date != "" {
		if _, err := time.Parse("2006-01-02", date); err != nil {
			writeError(w, http.StatusBadRequest, "date must be YYYY-MM-DD")
			return
		}
	}
	out, err := forecastRoutePoints(r.Context(), pts, date, s.layers.Forecast.Day)
	if errors.Is(err, openmeteo.ErrBadElevation) {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if err != nil {
		log.Printf("planner route forecast: %v", err)
		writeUpstreamError(w, err, "Open-Meteo didn't answer; try again shortly")
		return
	}
	writeJSON(w, http.StatusOK, out)
}

// parseRoutePoints reads the planner's three points, each "lat,lon,elevation_m"
// under its role.
func parseRoutePoints(q url.Values) ([3]routeForecastPoint, error) {
	var out [3]routeForecastPoint
	for i, role := range [3]string{roleTrailhead, roleMidRoute, roleHighPoint} {
		f := strings.Split(q.Get(role), ",")
		if len(f) != 3 {
			return out, fmt.Errorf("%s must be lat,lon,elevation_m", role)
		}
		var n [3]float64
		for j, v := range f {
			x, err := strconv.ParseFloat(strings.TrimSpace(v), 64)
			if err != nil || math.IsNaN(x) || math.IsInf(x, 0) {
				return out, fmt.Errorf("%s must be lat,lon,elevation_m", role)
			}
			n[j] = x
		}
		lat, lon, ele := n[0], n[1], n[2]
		if lat < -90 || lat > 90 || lon < -180 || lon > 180 {
			return out, fmt.Errorf("%s is off the globe", role)
		}
		if ele < openmeteo.MinElevationM || ele > openmeteo.MaxElevationM {
			return out, openmeteo.ErrBadElevation
		}
		out[i] = routePoint(role, lat, lon, ele*geo.FeetPerMeter, nil)
	}
	return out, nil
}
