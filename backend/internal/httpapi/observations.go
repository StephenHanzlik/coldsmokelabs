package httpapi

import (
	"encoding/json"
	"errors"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"coldsmokelabs/internal/db"
)

var validObservationTypes = map[string]bool{
	"weather": true, "terrain": true, "avalanche": true, "red_flag": true, "general": true,
}

// The body of a create, and of an edit, which replaces the whole entry.
type observationRequest struct {
	ObservationType string          `json:"observation_type"`
	ObservedAt      *string         `json:"observed_at"` // RFC3339; a new entry defaults to now, an edit keeps its time
	Latitude        *float64        `json:"latitude"`
	Longitude       *float64        `json:"longitude"`
	ElevationMeters *float64        `json:"elevation_m"`
	Notes           *string         `json:"notes"`
	Data            json.RawMessage `json:"data"`
}

// decodeObservation reads and checks the body, with data defaulting to {}.
// The time is invalid (not Valid) when none was sent. On a bad body it has
// written the 400.
func decodeObservation(w http.ResponseWriter, r *http.Request) (observationRequest, pgtype.Timestamptz, bool) {
	var req observationRequest
	if !decodeBodyMax(w, r, maxTextBody, &req) {
		return req, pgtype.Timestamptz{}, false
	}
	if !validObservationTypes[req.ObservationType] {
		writeError(w, http.StatusBadRequest, "invalid observation_type")
		return req, pgtype.Timestamptz{}, false
	}
	at, ok := optionalTime(req.ObservedAt)
	if !ok {
		writeError(w, http.StatusBadRequest, "invalid observed_at")
		return req, pgtype.Timestamptz{}, false
	}
	if msg := checkPlace(req.Latitude, req.Longitude, req.ElevationMeters); msg != "" {
		writeError(w, http.StatusBadRequest, msg)
		return req, pgtype.Timestamptz{}, false
	}
	if req.Data = defaultJSON(req.Data, "{}"); !jsonIs(req.Data, '{') {
		writeError(w, http.StatusBadRequest, "data must be a JSON object")
		return req, pgtype.Timestamptz{}, false
	}
	return req, at, true
}

// checkPlace is the 400 message for an entry's point and elevation, or ""
// when they hold together: both coordinates or neither, each in range, and
// an elevation somewhere on Earth. The schema checks the same.
func checkPlace(lat, lon, elevationM *float64) string {
	switch {
	case (lat == nil) != (lon == nil):
		return "give both latitude and longitude, or neither"
	case lat != nil && (*lat < -90 || *lat > 90):
		return "latitude must be between -90 and 90"
	case lon != nil && (*lon < -180 || *lon > 180):
		return "longitude must be between -180 and 180"
	case elevationM != nil && (*elevationM < -500 || *elevationM > 9000):
		return "elevation_m must be between -500 and 9000"
	}
	return ""
}

// optionalTime parses an RFC3339 time; nil or empty gives an invalid
// (unset) one, and a malformed one reports false.
func optionalTime(raw *string) (pgtype.Timestamptz, bool) {
	if raw == nil || *raw == "" {
		return pgtype.Timestamptz{}, true
	}
	t, err := time.Parse(time.RFC3339, *raw)
	if err != nil {
		return pgtype.Timestamptz{}, false
	}
	return pgtype.Timestamptz{Time: t, Valid: true}, true
}

// entryIDFromRequest is the {entryID} of an observation or snow test route.
func entryIDFromRequest(r *http.Request) (uuid.UUID, error) {
	return uuid.Parse(chi.URLParam(r, "entryID"))
}

func (s *Server) listObservations(w http.ResponseWriter, r *http.Request) {
	tripID, err := tripIDFromRequest(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid trip id")
		return
	}
	observations, err := s.q.ListObservationsByTrip(r.Context(), tripID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to list observations")
		return
	}
	if observations == nil {
		observations = []db.Observation{}
	}
	writeJSON(w, http.StatusOK, observations)
}

func (s *Server) createObservation(w http.ResponseWriter, r *http.Request) {
	tripID, err := tripIDFromRequest(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid trip id")
		return
	}
	req, observedAt, ok := decodeObservation(w, r)
	if !ok {
		return
	}
	if !observedAt.Valid {
		observedAt = pgtype.Timestamptz{Time: time.Now().UTC(), Valid: true}
	}

	observation, err := s.q.CreateObservation(r.Context(), db.CreateObservationParams{
		TripID:          tripID,
		CreatedBy:       currentUserID(r),
		ObservationType: db.ObservationType(req.ObservationType),
		ObservedAt:      observedAt,
		Latitude:        req.Latitude,
		Longitude:       req.Longitude,
		ElevationM:      req.ElevationMeters,
		Notes:           req.Notes,
		Data:            req.Data,
	})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to create observation")
		return
	}
	writeJSON(w, http.StatusCreated, observation)
}

// updateObservation replaces an entry with the body, as a create would write
// it. Anyone on the trip can edit any of its entries, as they can add them.
func (s *Server) updateObservation(w http.ResponseWriter, r *http.Request) {
	tripID, err := tripIDFromRequest(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid trip id")
		return
	}
	id, err := entryIDFromRequest(r)
	if err != nil {
		writeError(w, http.StatusNotFound, "observation not found")
		return
	}
	req, observedAt, ok := decodeObservation(w, r)
	if !ok {
		return
	}

	observation, err := s.q.UpdateObservation(r.Context(), db.UpdateObservationParams{
		ID:              id,
		TripID:          tripID,
		ObservationType: db.ObservationType(req.ObservationType),
		ObservedAt:      observedAt,
		Latitude:        req.Latitude,
		Longitude:       req.Longitude,
		ElevationM:      req.ElevationMeters,
		Notes:           req.Notes,
		Data:            req.Data,
	})
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			writeError(w, http.StatusNotFound, "observation not found")
			return
		}
		writeError(w, http.StatusInternalServerError, "failed to update observation")
		return
	}
	writeJSON(w, http.StatusOK, observation)
}

// deleteObservation removes an entry. A snow test tied to it stays, untied
// (ON DELETE SET NULL).
func (s *Server) deleteObservation(w http.ResponseWriter, r *http.Request) {
	tripID, err := tripIDFromRequest(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid trip id")
		return
	}
	id, err := entryIDFromRequest(r)
	if err != nil {
		writeError(w, http.StatusNotFound, "observation not found")
		return
	}
	n, err := s.q.DeleteObservation(r.Context(), db.DeleteObservationParams{ID: id, TripID: tripID})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to delete observation")
		return
	}
	if n == 0 {
		writeError(w, http.StatusNotFound, "observation not found")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
