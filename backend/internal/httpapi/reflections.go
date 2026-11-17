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
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}

	reflection, err := s.q.UpsertReflection(r.Context(), db.UpsertReflectionParams{
		TripID:              tripID,
		Summary:             req.Summary,
		DecisionReflections: defaultJSON(req.DecisionReflections, "[]"),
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
