package httpapi

import (
	"bytes"
	"encoding/json"
	"errors"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"coldsmokelabs/internal/db"
)

// The Plan draft: the browser's Plan form, saved with the trip so it follows
// the account to any browser. The browser keeps its own copy and syncs on
// open; whichever was saved later wins.

type planDraft struct {
	Form        json.RawMessage `json:"form"`
	SavedAt     *string         `json:"saved_at"`
	SignedOffAt *string         `json:"signed_off_at"`
}

// A plan form is a few kilobytes; slopes drawn on the map add a little.
const maxPlanDraft = 512 << 10

func timeString(t pgtype.Timestamptz) *string {
	if !t.Valid {
		return nil
	}
	s := t.Time.UTC().Format(time.RFC3339Nano)
	return &s
}

func parseTimestamp(s *string) (pgtype.Timestamptz, error) {
	if s == nil || *s == "" {
		return pgtype.Timestamptz{}, nil
	}
	t, err := time.Parse(time.RFC3339Nano, *s)
	if err != nil {
		return pgtype.Timestamptz{}, err
	}
	return pgtype.Timestamptz{Time: t, Valid: true}, nil
}

func writePlanDraft(w http.ResponseWriter, p db.Plan) {
	if len(p.Draft) == 0 {
		writeJSON(w, http.StatusOK, nil)
		return
	}
	writeJSON(w, http.StatusOK, planDraft{Form: p.Draft, SavedAt: timeString(p.DraftSavedAt), SignedOffAt: timeString(p.SignedOffAt)})
}

// getPlanDraft answers null when the trip has no saved draft yet.
func (s *Server) getPlanDraft(w http.ResponseWriter, r *http.Request) {
	p, err := s.q.GetPlanByTrip(r.Context(), currentTrip(r).ID)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			writeJSON(w, http.StatusOK, nil)
			return
		}
		writeError(w, http.StatusInternalServerError, "failed to load plan")
		return
	}
	writePlanDraft(w, p)
}

// putPlanDraft saves the draft unless a later one is already stored, and
// answers with whichever draft is now current.
func (s *Server) putPlanDraft(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, maxPlanDraft)
	var req planDraft
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid plan draft")
		return
	}
	if form := bytes.TrimSpace(req.Form); len(form) == 0 || form[0] != '{' {
		writeError(w, http.StatusBadRequest, "form must be a JSON object")
		return
	}
	savedAt, err := parseTimestamp(req.SavedAt)
	if err != nil || !savedAt.Valid {
		writeError(w, http.StatusBadRequest, "saved_at must be an RFC 3339 time")
		return
	}
	signedOffAt, err := parseTimestamp(req.SignedOffAt)
	if err != nil {
		writeError(w, http.StatusBadRequest, "signed_off_at must be an RFC 3339 time")
		return
	}
	tripID := currentTrip(r).ID
	p, err := s.q.UpsertPlanDraft(r.Context(), db.UpsertPlanDraftParams{
		TripID:       tripID,
		Draft:        req.Form,
		DraftSavedAt: savedAt,
		SignedOffAt:  signedOffAt,
	})
	if errors.Is(err, pgx.ErrNoRows) {
		// A later draft is already stored: hand that one back.
		p, err = s.q.GetPlanByTrip(r.Context(), tripID)
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to save plan")
		return
	}
	writePlanDraft(w, p)
}
