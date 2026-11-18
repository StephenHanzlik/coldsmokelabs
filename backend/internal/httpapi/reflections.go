package httpapi

import (
	"encoding/json"
	"net/http"

	"coldsmokelabs/internal/db"
)

type upsertReflectionRequest struct {
	Summary             *string         `json:"summary"`
	DecisionReflections json.RawMessage `json:"decision_reflections"`
	LessonsLearned      *string         `json:"lessons_learned"`
}

func (s *Server) getReflection(w http.ResponseWriter, r *http.Request) {
	tripID, err := tripIDFromRequest(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid trip id")
		return
	}
	reflection, err := s.q.GetReflectionByTrip(r.Context(), tripID)
	if err != nil {
		writeError(w, http.StatusNotFound, "reflection not found")
		return
	}
	writeJSON(w, http.StatusOK, reflection)
}

func (s *Server) upsertReflection(w http.ResponseWriter, r *http.Request) {
	tripID, err := tripIDFromRequest(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid trip id")
		return
	}
	var req upsertReflectionRequest
	if !decodeBodyMax(w, r, maxTextBody, &req) {
		return
	}
	decisions := defaultJSON(req.DecisionReflections, "[]")
	if !jsonIs(decisions, '[') {
		writeError(w, http.StatusBadRequest, "decision_reflections must be a JSON array")
		return
	}

	reflection, err := s.q.UpsertReflection(r.Context(), db.UpsertReflectionParams{
		TripID:              tripID,
		Summary:             req.Summary,
		DecisionReflections: decisions,
		LessonsLearned:      req.LessonsLearned,
	})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to save reflection")
		return
	}
	writeJSON(w, http.StatusOK, reflection)
}

func (s *Server) submitReflection(w http.ResponseWriter, r *http.Request) {
	tripID, err := tripIDFromRequest(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid trip id")
		return
	}
	reflection, err := s.q.SubmitReflection(r.Context(), tripID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to submit reflection")
		return
	}
	writeJSON(w, http.StatusOK, reflection)
}
