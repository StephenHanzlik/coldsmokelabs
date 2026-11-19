package httpapi

import (
	"encoding/json"
	"errors"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"coldsmokelabs/internal/db"
)

var validSnowTestTypes = map[string]bool{
	"compression_test": true, "extended_column_test": true, "propagation_saw_test": true,
	"pit_profile": true, "other": true,
}

// The eight aspects the Tour form's compass offers.
var validAspects = map[string]bool{
	"N": true, "NE": true, "E": true, "SE": true, "S": true, "SW": true, "W": true, "NW": true,
}

// The body of a create, and of an edit, which replaces the whole test. An
// edit ignores observation_id and keeps whatever the test is tied to.
type snowProfileTestRequest struct {
	ObservationID *string         `json:"observation_id"`
	TestType      string          `json:"test_type"`
	RecordedAt    *string         `json:"recorded_at"` // RFC3339; a new test defaults to now, an edit keeps its time
	Latitude      *float64        `json:"latitude"`
	Longitude     *float64        `json:"longitude"`
	ElevationM    *float64        `json:"elevation_m"`
	Aspect        *string         `json:"aspect"`
	SlopeAngleDeg *float64        `json:"slope_angle_deg"`
	Results       json.RawMessage `json:"results"`
	Notes         *string         `json:"notes"`
}

// decodeSnowTest reads and checks the body, with results defaulting to {}
// and an empty aspect to none. The time is invalid (not Valid) when none was
// sent. On a bad body it has written the 400.
func decodeSnowTest(w http.ResponseWriter, r *http.Request) (snowProfileTestRequest, pgtype.Timestamptz, bool) {
	var req snowProfileTestRequest
	if !decodeBodyMax(w, r, maxTextBody, &req) {
		return req, pgtype.Timestamptz{}, false
	}
	if !validSnowTestTypes[req.TestType] {
		writeError(w, http.StatusBadRequest, "invalid test_type")
		return req, pgtype.Timestamptz{}, false
	}
	at, ok := optionalTime(req.RecordedAt)
	if !ok {
		writeError(w, http.StatusBadRequest, "invalid recorded_at")
		return req, pgtype.Timestamptz{}, false
	}
	req.Aspect = nonEmpty(req.Aspect)
	req.Results = defaultJSON(req.Results, "{}")
	if msg := checkSnowTest(&req); msg != "" {
		writeError(w, http.StatusBadRequest, msg)
		return req, pgtype.Timestamptz{}, false
	}
	return req, at, true
}

// checkSnowTest is the 400 message for a test's place, aspect, slope, and
// results, or "" when they hold together. The schema checks the same.
func checkSnowTest(req *snowProfileTestRequest) string {
	if msg := checkPlace(req.Latitude, req.Longitude, req.ElevationM); msg != "" {
		return msg
	}
	if req.Aspect != nil && !validAspects[*req.Aspect] {
		return "aspect must be one of N, NE, E, SE, S, SW, W, and NW"
	}
	if req.SlopeAngleDeg != nil && (*req.SlopeAngleDeg < 0 || *req.SlopeAngleDeg > 90) {
		return "slope_angle_deg must be between 0 and 90"
	}
	if !jsonIs(req.Results, '{') {
		return "results must be a JSON object"
	}
	return ""
}

func (s *Server) listSnowProfileTests(w http.ResponseWriter, r *http.Request) {
	tripID, err := tripIDFromRequest(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid trip id")
		return
	}
	tests, err := s.q.ListSnowProfileTestsByTrip(r.Context(), tripID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to list snow profile tests")
		return
	}
	if tests == nil {
		tests = []db.SnowProfileTest{}
	}
	writeJSON(w, http.StatusOK, tests)
}

func (s *Server) createSnowProfileTest(w http.ResponseWriter, r *http.Request) {
	tripID, err := tripIDFromRequest(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid trip id")
		return
	}
	req, recordedAt, ok := decodeSnowTest(w, r)
	if !ok {
		return
	}
	if !recordedAt.Valid {
		recordedAt = pgtype.Timestamptz{Time: time.Now().UTC(), Valid: true}
	}

	var observationID pgtype.UUID
	if req.ObservationID != nil && *req.ObservationID != "" {
		id, err := parseUUIDField(*req.ObservationID)
		if err != nil {
			writeError(w, http.StatusBadRequest, "invalid observation_id")
			return
		}
		// Only an observation on this same trip, so a test can't be tied to
		// someone else's.
		if obs, err := s.q.GetObservation(r.Context(), id); err != nil || obs.TripID != tripID {
			writeError(w, http.StatusBadRequest, "invalid observation_id")
			return
		}
		observationID = pgtype.UUID{Bytes: [16]byte(id), Valid: true}
	}

	test, err := s.q.CreateSnowProfileTest(r.Context(), db.CreateSnowProfileTestParams{
		TripID:        tripID,
		ObservationID: observationID,
		CreatedBy:     currentUserID(r),
		TestType:      db.SnowTestType(req.TestType),
		RecordedAt:    recordedAt,
		Latitude:      req.Latitude,
		Longitude:     req.Longitude,
		ElevationM:    req.ElevationM,
		Aspect:        req.Aspect,
		SlopeAngleDeg: req.SlopeAngleDeg,
		Results:       req.Results,
		Notes:         req.Notes,
	})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to create snow profile test")
		return
	}
	writeJSON(w, http.StatusCreated, test)
}

// updateSnowProfileTest replaces a test or profile with the body. Anyone on
// the trip can edit any of its entries, as they can add them.
func (s *Server) updateSnowProfileTest(w http.ResponseWriter, r *http.Request) {
	tripID, err := tripIDFromRequest(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid trip id")
		return
	}
	id, err := entryIDFromRequest(r)
	if err != nil {
		writeError(w, http.StatusNotFound, "snow profile test not found")
		return
	}
	req, recordedAt, ok := decodeSnowTest(w, r)
	if !ok {
		return
	}

	test, err := s.q.UpdateSnowProfileTest(r.Context(), db.UpdateSnowProfileTestParams{
		ID:            id,
		TripID:        tripID,
		TestType:      db.SnowTestType(req.TestType),
		RecordedAt:    recordedAt,
		Latitude:      req.Latitude,
		Longitude:     req.Longitude,
		ElevationM:    req.ElevationM,
		Aspect:        req.Aspect,
		SlopeAngleDeg: req.SlopeAngleDeg,
		Results:       req.Results,
		Notes:         req.Notes,
	})
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			writeError(w, http.StatusNotFound, "snow profile test not found")
			return
		}
		writeError(w, http.StatusInternalServerError, "failed to update snow profile test")
		return
	}
	writeJSON(w, http.StatusOK, test)
}

func (s *Server) deleteSnowProfileTest(w http.ResponseWriter, r *http.Request) {
	tripID, err := tripIDFromRequest(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid trip id")
		return
	}
	id, err := entryIDFromRequest(r)
	if err != nil {
		writeError(w, http.StatusNotFound, "snow profile test not found")
		return
	}
	n, err := s.q.DeleteSnowProfileTest(r.Context(), db.DeleteSnowProfileTestParams{ID: id, TripID: tripID})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to delete snow profile test")
		return
	}
	if n == 0 {
		writeError(w, http.StatusNotFound, "snow profile test not found")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
