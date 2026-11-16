package httpapi

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"

	"companion/internal/db"
)

// Sharing a trip to the Community tab. The owner sets it from Debrief, and
// can make the trip private again at any time. A trip set to share before
// it's debriefed waits: Community lists only debriefed trips, so it shows
// there once the debrief is submitted. The
// route, field record, and debrief are read live from their own tables; the
// share row holds the summary the browser assembled from the plan (see
// trip_shares in db/schema.sql).

type tripShare struct {
	Code     string          `json:"code"`
	SharedAt string          `json:"shared_at"`
	Zone     string          `json:"zone"`
	Danger   string          `json:"danger"`
	Party    *int32          `json:"party"`
	Problems json.RawMessage `json:"problems"`
	Excerpt  string          `json:"excerpt"`
}

func shareCode(number *int32) string {
	if number == nil {
		return ""
	}
	return fmt.Sprintf("C-%04d", *number)
}

func toTripShare(s db.TripShare) tripShare {
	return tripShare{
		Code:     shareCode(s.Number),
		SharedAt: s.SharedAt.Time.UTC().Format(time.RFC3339),
		Zone:     s.Zone,
		Danger:   s.Danger,
		Party:    s.Party,
		Problems: defaultJSON(s.Problems, "[]"),
		Excerpt:  s.Excerpt,
	}
}

type shareProblem struct {
	Type  string   `json:"type"`
	Cells []string `json:"cells"`
}

type putShareRequest struct {
	Zone     string         `json:"zone"`
	Danger   string         `json:"danger"`
	Party    *int32         `json:"party"`
	Problems []shareProblem `json:"problems"`
	Excerpt  string         `json:"excerpt"`
}

// The limits match trip_shares' CHECK constraints, counted in characters as
// Postgres's char_length does.
func (req *putShareRequest) validate() error {
	req.Zone = strings.TrimSpace(req.Zone)
	req.Danger = strings.TrimSpace(req.Danger)
	req.Excerpt = strings.TrimSpace(req.Excerpt)
	switch {
	case utf8.RuneCountInString(req.Zone) > 100:
		return errors.New("zone must be at most 100 characters")
	case utf8.RuneCountInString(req.Danger) > 60:
		return errors.New("danger must be at most 60 characters")
	case utf8.RuneCountInString(req.Excerpt) > 2000:
		return errors.New("excerpt must be at most 2000 characters")
	case req.Party != nil && (*req.Party < 1 || *req.Party > 50):
		return errors.New("party must be between 1 and 50")
	case len(req.Problems) > 20:
		return errors.New("at most 20 problems")
	}
	for i := range req.Problems {
		p := &req.Problems[i]
		p.Type = strings.TrimSpace(p.Type)
		if p.Type == "" || utf8.RuneCountInString(p.Type) > 60 {
			return errors.New("each problem needs a type of at most 60 characters")
		}
		// Eight aspects in three elevation bands.
		if len(p.Cells) > 24 {
			return errors.New("a problem has at most 24 cells")
		}
		if p.Cells == nil {
			p.Cells = []string{}
		}
		for _, c := range p.Cells {
			if len(c) > 8 {
				return errors.New("invalid problem cell")
			}
		}
	}
	return nil
}

// Only the owner can share a trip or make it private; a member can see
// whether it's shared.
func requireOwner(w http.ResponseWriter, r *http.Request) bool {
	if currentTrip(r).OwnerID != currentUserID(r) {
		writeError(w, http.StatusForbidden, "only the trip's owner can change who sees it")
		return false
	}
	return true
}

// getShare answers null when the trip is private.
func (s *Server) getShare(w http.ResponseWriter, r *http.Request) {
	share, err := s.q.GetTripShare(r.Context(), currentTrip(r).ID)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			writeJSON(w, http.StatusOK, nil)
			return
		}
		writeError(w, http.StatusInternalServerError, "failed to load share")
		return
	}
	writeJSON(w, http.StatusOK, toTripShare(share))
}

// putShare sets a trip to share, or refreshes the summary of one that's
// already set to.
func (s *Server) putShare(w http.ResponseWriter, r *http.Request) {
	if !requireOwner(w, r) {
		return
	}
	trip := currentTrip(r)
	r.Body = http.MaxBytesReader(w, r.Body, 64<<10)
	var req putShareRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}
	if err := req.validate(); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if req.Problems == nil {
		req.Problems = []shareProblem{}
	}
	problems, err := json.Marshal(req.Problems)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid problems")
		return
	}
	share, err := s.q.UpsertTripShare(r.Context(), db.UpsertTripShareParams{
		TripID:   trip.ID,
		Zone:     req.Zone,
		Danger:   req.Danger,
		Party:    req.Party,
		Problems: problems,
		Excerpt:  req.Excerpt,
		// Not on Community yet, so it hasn't really been shared yet.
		Restamp: trip.Status != db.TripStatusDebriefed,
	})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to share trip")
		return
	}
	writeJSON(w, http.StatusOK, toTripShare(share))
}

// deleteShare makes a trip private again. It's fine to call on a trip
// that's already private.
func (s *Server) deleteShare(w http.ResponseWriter, r *http.Request) {
	if !requireOwner(w, r) {
		return
	}
	if err := s.q.DeleteTripShare(r.Context(), currentTrip(r).ID); err != nil {
		writeError(w, http.StatusInternalServerError, "failed to make trip private")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
