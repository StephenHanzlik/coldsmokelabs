package httpapi

import (
	"encoding/json"
	"net/http"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"

	"coldsmokelabs/internal/db"
)

func tripIDFromRequest(r *http.Request) (uuid.UUID, error) {
	return uuid.Parse(chi.URLParam(r, "tripID"))
}

// The owner is always the signed-in user; any owner_id in the body is ignored.
// A trip is in a State, or somewhere typed as StateOther, never both.
type createTripRequest struct {
	Title      string  `json:"title"`
	State      *string `json:"state"`       // two-letter US state code, e.g. "CO"
	StateOther *string `json:"state_other"` // free text, e.g. "Vermont"
	StartDate  *string `json:"start_date"`  // YYYY-MM-DD
	StartTime  *string `json:"start_time"`  // HH:MM, local clock time
	// An id from avalanche_centers.json that covers State; null, missing, or
	// "" for none (N/A). A StateOther trip has none.
	AvalancheCenter *string `json:"avalanche_center"`
}

// The longest trip name, in characters; the frontend's inputs stop there too.
const maxTripTitle = 120

// tripTitle is a trip's name trimmed, or the 400 message when it's blank or
// too long. Creating and renaming a trip check it the same way.
func tripTitle(s string) (string, string) {
	t := strings.TrimSpace(s)
	switch {
	case t == "":
		return "", "title is required"
	case utf8.RuneCountInString(t) > maxTripTitle:
		return "", "title must be at most 120 characters"
	}
	return t, ""
}

// A time of day as the browser's time input sends it: "06:30".
var clockTime = regexp.MustCompile(`^([01][0-9]|2[0-3]):[0-5][0-9]$`)

// nonEmpty is s trimmed, or nil when it's missing or blank.
func nonEmpty(s *string) *string {
	if s == nil {
		return nil
	}
	t := strings.TrimSpace(*s)
	if t == "" {
		return nil
	}
	return &t
}

func parseDate(s *string) (pgtype.Date, error) {
	if s == nil || *s == "" {
		return pgtype.Date{}, nil
	}
	t, err := time.Parse("2006-01-02", *s)
	if err != nil {
		return pgtype.Date{}, err
	}
	return pgtype.Date{Time: t, Valid: true}, nil
}

func (s *Server) createTrip(w http.ResponseWriter, r *http.Request) {
	var req createTripRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}
	title, msg := tripTitle(req.Title)
	if msg != "" {
		writeError(w, http.StatusBadRequest, msg)
		return
	}
	state, other, center := nonEmpty(req.State), nonEmpty(req.StateOther), nonEmpty(req.AvalancheCenter)
	switch {
	case state != nil && other != nil:
		writeError(w, http.StatusBadRequest, "give state or state_other, not both")
		return
	case other != nil:
		if utf8.RuneCountInString(*other) > 100 {
			writeError(w, http.StatusBadRequest, "state_other must be at most 100 characters")
			return
		}
		if center != nil {
			writeError(w, http.StatusBadRequest, "a trip with state_other has no avalanche_center")
			return
		}
	case state == nil || !usStates[*state]:
		writeError(w, http.StatusBadRequest, "state must be a two-letter US state code, or give state_other")
		return
	case center != nil && !centerCovers(*center, *state):
		writeError(w, http.StatusBadRequest, "avalanche_center must be a center that covers the trip's state")
		return
	}
	startDate, err := parseDate(req.StartDate)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid start_date")
		return
	}
	startTime := nonEmpty(req.StartTime)
	if startTime != nil && !clockTime.MatchString(*startTime) {
		writeError(w, http.StatusBadRequest, "start_time must be HH:MM")
		return
	}

	trip, err := s.q.CreateTrip(r.Context(), db.CreateTripParams{
		OwnerID:         currentUserID(r),
		Title:           title,
		State:           state,
		StateOther:      other,
		StartDate:       startDate,
		StartTime:       startTime,
		AvalancheCenter: center,
	})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to create trip")
		return
	}
	writeJSON(w, http.StatusCreated, trip)
}

func (s *Server) listTrips(w http.ResponseWriter, r *http.Request) {
	trips, err := s.q.ListTripsForUser(r.Context(), currentUserID(r))
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to list trips")
		return
	}
	if trips == nil {
		trips = []db.Trip{}
	}
	writeJSON(w, http.StatusOK, trips)
}

func (s *Server) getTrip(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, currentTrip(r))
}

// Only the name can change so far; the place and the day are set when the
// trip is created.
type updateTripRequest struct {
	Title *string `json:"title"`
}

// updateTrip renames a trip. Anyone on the trip can, as they can edit its
// plan; a shared trip's new name shows on Community straight away, since
// Community reads it from the trip.
func (s *Server) updateTrip(w http.ResponseWriter, r *http.Request) {
	var req updateTripRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}
	if req.Title == nil {
		writeError(w, http.StatusBadRequest, "title is required")
		return
	}
	title, msg := tripTitle(*req.Title)
	if msg != "" {
		writeError(w, http.StatusBadRequest, msg)
		return
	}
	trip, err := s.q.UpdateTripTitle(r.Context(), db.UpdateTripTitleParams{ID: currentTrip(r).ID, Title: title})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to rename trip")
		return
	}
	writeJSON(w, http.StatusOK, trip)
}

type updateTripStatusRequest struct {
	Status string `json:"status"`
}

var validTripStatuses = map[string]bool{"plan": true, "tour": true, "reflect": true, "submitted": true}

func (s *Server) updateTripStatus(w http.ResponseWriter, r *http.Request) {
	id, err := tripIDFromRequest(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid trip id")
		return
	}
	var req updateTripStatusRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}
	if !validTripStatuses[req.Status] {
		writeError(w, http.StatusBadRequest, "invalid status")
		return
	}

	trip, err := s.q.UpdateTripStatus(r.Context(), db.UpdateTripStatusParams{
		ID:     id,
		Status: db.TripStatus(req.Status),
	})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to update trip status")
		return
	}
	writeJSON(w, http.StatusOK, trip)
}

// deleteTrip removes a trip and, through the schema's cascades, everything
// recorded under it, its Community share included. There is no undo; the
// frontend asks first. Only the owner can delete a trip: a member gets 403,
// and anyone else the 404 requireTripAccess gives.
func (s *Server) deleteTrip(w http.ResponseWriter, r *http.Request) {
	if !requireOwner(w, r) {
		return
	}
	n, err := s.q.DeleteTrip(r.Context(), currentTrip(r).ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to delete trip")
		return
	}
	if n == 0 {
		writeError(w, http.StatusNotFound, "trip not found")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
