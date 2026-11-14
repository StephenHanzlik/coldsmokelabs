package httpapi

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"

	"companion/internal/db"
)

// A trip's route map. The frontend parses the GPX, KML, or GeoJSON file the
// user picked and sends its line(s) and waypoints as a GeoJSON
// FeatureCollection of LineString and Point features. The backend checks that
// shape and stores it as-is, one route per trip.

// Large enough for a long recorded track; small enough to stop a stray upload.
const maxRouteBodyBytes = 10 << 20

type putRouteRequest struct {
	FileName string          `json:"file_name"`
	GeoJSON  json.RawMessage `json:"geojson"`
}

func (s *Server) getRoute(w http.ResponseWriter, r *http.Request) {
	tripID, err := tripIDFromRequest(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid trip id")
		return
	}
	route, err := s.q.GetTripRoute(r.Context(), tripID)
	if errors.Is(err, pgx.ErrNoRows) {
		// No route yet is a normal state, not an error: answer null.
		writeJSON(w, http.StatusOK, nil)
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to load route")
		return
	}
	writeJSON(w, http.StatusOK, route)
}

func (s *Server) putRoute(w http.ResponseWriter, r *http.Request) {
	tripID, err := tripIDFromRequest(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid trip id")
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, maxRouteBodyBytes)
	var req putRouteRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		var tooBig *http.MaxBytesError
		if errors.As(err, &tooBig) {
			writeError(w, http.StatusRequestEntityTooLarge, "route is larger than 10 MB")
			return
		}
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}
	fileName := strings.TrimSpace(req.FileName)
	if fileName == "" || utf8.RuneCountInString(fileName) > 255 {
		writeError(w, http.StatusBadRequest, "file_name is required and must be at most 255 characters")
		return
	}
	if err := validateRouteGeoJSON(req.GeoJSON); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if _, err := s.q.GetTrip(r.Context(), tripID); err != nil {
		writeError(w, http.StatusNotFound, "trip not found")
		return
	}

	route, err := s.q.UpsertTripRoute(r.Context(), db.UpsertTripRouteParams{
		TripID:   tripID,
		FileName: fileName,
		Geojson:  req.GeoJSON,
	})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to save route")
		return
	}
	writeJSON(w, http.StatusOK, route)
}

func (s *Server) deleteRoute(w http.ResponseWriter, r *http.Request) {
	tripID, err := tripIDFromRequest(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid trip id")
		return
	}
	if err := s.q.DeleteTripRoute(r.Context(), tripID); err != nil {
		writeError(w, http.StatusInternalServerError, "failed to remove route")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

type routeFeature struct {
	Type     string `json:"type"`
	Geometry *struct {
		Type        string          `json:"type"`
		Coordinates json.RawMessage `json:"coordinates"`
	} `json:"geometry"`
}

// validateRouteGeoJSON accepts a FeatureCollection holding at least one
// LineString, plus any number of Point waypoints. Positions are
// [lon, lat] or [lon, lat, elevation_m].
func validateRouteGeoJSON(raw json.RawMessage) error {
	if len(raw) == 0 {
		return errors.New("geojson is required")
	}
	var fc struct {
		Type     string         `json:"type"`
		Features []routeFeature `json:"features"`
	}
	if err := json.Unmarshal(raw, &fc); err != nil {
		return errors.New("geojson must be a GeoJSON FeatureCollection")
	}
	if fc.Type != "FeatureCollection" {
		return errors.New("geojson must be a GeoJSON FeatureCollection")
	}
	lines := 0
	for i, f := range fc.Features {
		if f.Type != "Feature" || f.Geometry == nil {
			return fmt.Errorf("feature %d is not a GeoJSON Feature with a geometry", i)
		}
		switch f.Geometry.Type {
		case "LineString":
			var coords [][]float64
			if err := json.Unmarshal(f.Geometry.Coordinates, &coords); err != nil || len(coords) < 2 {
				return fmt.Errorf("feature %d: a LineString needs at least two positions", i)
			}
			for _, c := range coords {
				if err := checkPosition(c); err != nil {
					return fmt.Errorf("feature %d: %w", i, err)
				}
			}
			lines++
		case "Point":
			var c []float64
			if err := json.Unmarshal(f.Geometry.Coordinates, &c); err != nil {
				return fmt.Errorf("feature %d: invalid Point position", i)
			}
			if err := checkPosition(c); err != nil {
				return fmt.Errorf("feature %d: %w", i, err)
			}
		default:
			return fmt.Errorf("feature %d: geometry type %q is not supported", i, f.Geometry.Type)
		}
	}
	if lines == 0 {
		return errors.New("geojson needs at least one LineString")
	}
	return nil
}

func checkPosition(c []float64) error {
	if len(c) < 2 || len(c) > 3 {
		return errors.New("positions must be [lon, lat] or [lon, lat, elevation]")
	}
	if c[0] < -180 || c[0] > 180 || c[1] < -90 || c[1] > 90 {
		return errors.New("position is outside valid longitude and latitude")
	}
	return nil
}
