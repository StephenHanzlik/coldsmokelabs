package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"math"
	"net/http"

	"github.com/jackc/pgx/v5"

	"coldsmokelabs/internal/db"
	"coldsmokelabs/internal/geo"
	"coldsmokelabs/internal/openmeteo"
)

// The weather on a trip's planned route, on the trip's day, for Plan 3.0's
// profile under the route map, in three bands: the trailhead, the summit
// (the route's high point), and the freezing level. The trailhead and summit
// come from the route's own elevations and are forecast together; the
// freezing level comes from that forecast, and where the route first
// crosses it is forecast at that elevation in a second request. A freezing
// level above or below the whole route has no weather of its own. It needs
// only trip access, not the Conditions list: it's part of planning the trip.
// Nothing is stored.

// Roles of the bands, in the order they're answered (the browser sorts them
// by elevation).
const (
	roleTrailhead     = "trailhead"
	roleFreezingLevel = "freezing_level"
	roleHighPoint     = "high_point"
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
	// measures it. Null for a freezing level off the route.
	DistanceM *float64 `json:"distance_m"`
	// Null unless the forecast's status is "ready", and for a freezing level
	// off the route.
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
	// The higher of the trailhead's and summit's touring-hours freezing levels.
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

// freezingPoint places the freezing level on the route: where the route
// first reaches it, interpolated between the two positions either side.
// onRoute is false when the whole route is above or below it; the point is
// then the route's lowest or highest position, with no distance.
func freezingPoint(samples []routeSample, flFt float64) (p routeForecastPoint, onRoute bool) {
	flM := flFt / geo.FeetPerMeter
	lo, hi := 0, 0
	for i, s := range samples {
		if s.eleM < samples[lo].eleM {
			lo = i
		}
		if s.eleM > samples[hi].eleM {
			hi = i
		}
	}
	if flM > samples[hi].eleM || flM < samples[lo].eleM {
		end := samples[lo]
		if flM > samples[hi].eleM {
			end = samples[hi]
		}
		return routePoint(roleFreezingLevel, end.lat, end.lon, flFt, nil), false
	}
	for i, s := range samples {
		if s.eleM == flM {
			return routePoint(roleFreezingLevel, s.lat, s.lon, flFt, sampleDist(s)), true
		}
		if i == 0 {
			continue
		}
		a := samples[i-1]
		if (a.eleM < flM) != (s.eleM < flM) {
			t := (flM - a.eleM) / (s.eleM - a.eleM)
			lerp := func(x, y float64) float64 { return x + (y-x)*t }
			d := math.Round(lerp(a.distM, s.distM))
			return routePoint(roleFreezingLevel, lerp(a.lat, s.lat), lerp(a.lon, s.lon), flFt, &d), true
		}
	}
	// Unreachable: within the route's range, some step reaches it.
	return routePoint(roleFreezingLevel, samples[hi].lat, samples[hi].lon, flFt, nil), false
}

// dayFunc forecasts a day at some spots: the Open-Meteo client's Day.
type dayFunc func(ctx context.Context, spots []openmeteo.Spot, date string) (*openmeteo.DayForecast, error)

func spotOf(p routeForecastPoint) openmeteo.Spot {
	return openmeteo.Spot{Lat: p.Latitude, Lon: p.Longitude, ElevationM: p.ElevationFt / geo.FeetPerMeter}
}

// buildRouteForecast forecasts the route's trailhead and summit on date, then
// the freezing level where the route crosses it. The freezing level's own
// request failing leaves its band without weather rather than failing the
// whole answer.
func buildRouteForecast(ctx context.Context, samples []routeSample, date string, day dayFunc) (routeForecast, error) {
	th, top := routeEnds(samples)
	f, err := day(ctx, []openmeteo.Spot{spotOf(th), spotOf(top)}, date)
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
		Points:        []routeForecastPoint{th, top},
	}
	if f.Status != openmeteo.DayReady || len(f.Spots) != 2 {
		return out, nil
	}
	th.Forecast, top.Forecast = &f.Spots[0], &f.Spots[1]
	out.Points = []routeForecastPoint{th, top}
	for _, sp := range f.Spots {
		if v := sp.FreezingLevelFt; v != nil && (out.FreezingLevelFt == nil || *v > *out.FreezingLevelFt) {
			out.FreezingLevelFt = v
		}
	}
	if out.FreezingLevelFt == nil {
		return out, nil
	}
	fp, onRoute := freezingPoint(samples, *out.FreezingLevelFt)
	if onRoute {
		ff, err := day(ctx, []openmeteo.Spot{spotOf(fp)}, f.Date)
		switch {
		case err != nil:
			log.Printf("route forecast: freezing level: %v", err)
		case ff.Status == openmeteo.DayReady && len(ff.Spots) == 1:
			fp.Forecast = &ff.Spots[0]
		}
	}
	out.Points = []routeForecastPoint{th, fp, top}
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
		writeError(w, http.StatusBadGateway, "Open-Meteo didn't answer; try again shortly")
		return
	}
	writeJSON(w, http.StatusOK, out)
}
