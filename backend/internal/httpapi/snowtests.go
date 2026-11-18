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

// decodeSnowTest reads and checks the body. The time is invalid (not Valid)
// when none was sent. On a bad body it has written the 400.
func decodeSnowTest(w http.ResponseWriter, r *http.Request) (snowProfileTestRequest, pgtype.Timestamptz, bool) {
	var req snowProfileTestRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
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
	return req, at, true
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
		Results:       defaultJSON(req.Results, "{}"),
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
		Results:       defaultJSON(req.Results, "{}"),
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
