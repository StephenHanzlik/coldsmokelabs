package httpapi

import (
	"bytes"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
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
	// What the group read at sign-off (see migration 0005). Sent with the
	// sign-off; answered on every read, null before one.
	Snapshot json.RawMessage `json:"snapshot"`
}

// A reopen note is a line or two, not an essay.
const maxPlanNote = 500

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

// snapshotFor answers the trip's sign-off snapshot, or nil when there is none.
func (s *Server) snapshotFor(r *http.Request, tripID uuid.UUID) (json.RawMessage, error) {
	snap, err := s.q.GetPlanSnapshot(r.Context(), tripID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return snap.Snapshot, nil
}

func writePlanDraft(w http.ResponseWriter, p db.Plan, snapshot json.RawMessage) {
	writeJSON(w, http.StatusOK, planDraft{Form: p.Draft, SavedAt: timeString(p.DraftSavedAt), SignedOffAt: timeString(p.SignedOffAt), Snapshot: snapshot})
}

// getPlanDraft answers null when the trip has no saved draft yet.
func (s *Server) getPlanDraft(w http.ResponseWriter, r *http.Request) {
	tripID := currentTrip(r).ID
	p, err := s.q.GetPlanByTrip(r.Context(), tripID)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			writeJSON(w, http.StatusOK, nil)
			return
		}
		writeError(w, http.StatusInternalServerError, "failed to load plan")
		return
	}
	snap, err := s.snapshotFor(r, tripID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to load plan")
		return
	}
	writePlanDraft(w, p, snap)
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
	stored, err := s.q.GetPlanByTrip(r.Context(), tripID)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusInternalServerError, "failed to save plan")
		return
	}
	wasSigned := err == nil && stored.SignedOffAt.Valid
	if wasSigned {
		// Locked: a signed-off plan changes only by reopening it. Answer what
		// is stored, so the browser's copy catches up.
		snap, err := s.snapshotFor(r, tripID)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "failed to load plan")
			return
		}
		writePlanDraft(w, stored, snap)
		return
	}
	signing := signedOffAt.Valid
	if signing && !isSnapshotObject(req.Snapshot) {
		writeError(w, http.StatusBadRequest, "a sign-off needs the snapshot the group read")
		return
	}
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
	var snap json.RawMessage
	if signing && p.SignedOffAt.Valid {
		// The sign-off just took: keep what the group read, and log it.
		if err := s.q.UpsertPlanSnapshot(r.Context(), db.UpsertPlanSnapshotParams{TripID: tripID, Snapshot: req.Snapshot, TakenAt: p.SignedOffAt}); err != nil {
			writeError(w, http.StatusInternalServerError, "failed to save plan")
			return
		}
		snap = req.Snapshot
		if err := s.q.InsertPlanEvent(r.Context(), db.InsertPlanEventParams{TripID: tripID, Kind: "signed_off"}); err != nil {
			writeError(w, http.StatusInternalServerError, "failed to save plan")
			return
		}
	} else if snap, err = s.snapshotFor(r, tripID); err != nil {
		writeError(w, http.StatusInternalServerError, "failed to save plan")
		return
	}
	writePlanDraft(w, p, snap)
}

// isSnapshotObject reports whether a body holds a JSON object, the snapshot's shape.
func isSnapshotObject(raw json.RawMessage) bool {
	raw = bytes.TrimSpace(raw)
	return len(raw) > 0 && raw[0] == '{'
}

type planReopen struct {
	Note string `json:"note"`
}

// reopenPlan unlocks a signed-off plan, with a note saying why. The snapshot
// stays as the record until the next sign-off replaces it.
func (s *Server) reopenPlan(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, maxPlanDraft)
	var req planReopen
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid reopen note")
		return
	}
	note := strings.TrimSpace(req.Note)
	if utf8.RuneCountInString(note) > maxPlanNote {
		writeError(w, http.StatusBadRequest, "the note is too long")
		return
	}
	tripID := currentTrip(r).ID
	p, err := s.q.ReopenPlan(r.Context(), tripID)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusConflict, "the plan is not signed off")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to reopen plan")
		return
	}
	if err := s.q.InsertPlanEvent(r.Context(), db.InsertPlanEventParams{TripID: tripID, Kind: "reopened", Note: note}); err != nil {
		writeError(w, http.StatusInternalServerError, "failed to reopen plan")
		return
	}
	snap, err := s.snapshotFor(r, tripID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to reopen plan")
		return
	}
	writePlanDraft(w, p, snap)
}

type planEventOut struct {
	Kind      string  `json:"kind"`
	Note      string  `json:"note"`
	CreatedAt *string `json:"created_at"`
}

// listPlanEvents answers the plan's log, oldest first.
func (s *Server) listPlanEvents(w http.ResponseWriter, r *http.Request) {
	events, err := s.q.ListPlanEvents(r.Context(), currentTrip(r).ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to load plan events")
		return
	}
	out := make([]planEventOut, 0, len(events))
	for _, e := range events {
		out = append(out, planEventOut{Kind: e.Kind, Note: e.Note, CreatedAt: timeString(e.CreatedAt)})
	}
	writeJSON(w, http.StatusOK, out)
}
