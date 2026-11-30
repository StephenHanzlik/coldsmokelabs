package httpapi

import (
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
	// The zone's id within that center; null, missing, or "" for none. Needs a center.
	AvalancheZone *string `json:"avalanche_zone"`
}

// A zone's id as the center's feed gives it: letters, digits, "-", "_".
var zoneID = regexp.MustCompile(`^[A-Za-z0-9_-]{1,64}$`)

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

// tripDetails is a request's details checked and tidied, or the 400 message
// when they don't hold together. Creating a trip and editing one check them
// the same way.
func tripDetails(req createTripRequest) (db.UpdateTripDetailsParams, string) {
	var d db.UpdateTripDetailsParams
	title, msg := tripTitle(req.Title)
	if msg != "" {
		return d, msg
	}
	state, other, center := nonEmpty(req.State), nonEmpty(req.StateOther), nonEmpty(req.AvalancheCenter)
	zone := nonEmpty(req.AvalancheZone)
	if zone != nil && (center == nil || !zoneID.MatchString(*zone)) {
		return d, "avalanche_zone needs an avalanche_center, and must be a zone id"
	}
	// A trip needs a name, a place, and a day. The place is a listed state,
	// whose center may be N/A, or a typed place (Other) with no center. The
	// zone and the start time are optional: Plan's ratings card offers the
	// zone, and with no center Plan points to avalanche.org.
	switch {
	case state != nil && other != nil:
		return d, "give state or state_other, not both"
	case other != nil:
		if utf8.RuneCountInString(*other) > 100 {
			return d, "state_other must be at most 100 characters"
		}
		if center != nil {
			return d, "a trip with state_other has no avalanche_center"
		}
	case state == nil || !usStates[*state]:
		return d, "state must be a two-letter US state code, or give state_other"
	case center != nil && !centerCovers(*center, *state):
		return d, "avalanche_center must be a center that covers the trip's state"
	}
	startDate, err := parseDate(req.StartDate)
	if err != nil {
		return d, "invalid start_date"
	}
	if !startDate.Valid {
		return d, "start_date is required"
	}
	startTime := nonEmpty(req.StartTime)
	if startTime != nil && !clockTime.MatchString(*startTime) {
		return d, "start_time must be HH:MM"
	}
	return db.UpdateTripDetailsParams{
		Title:           title,
		State:           state,
		StateOther:      other,
		StartDate:       startDate,
		StartTime:       startTime,
		AvalancheCenter: center,
		AvalancheZone:   zone,
	}, ""
}

func (s *Server) createTrip(w http.ResponseWriter, r *http.Request) {
	var req createTripRequest
	if !decodeBody(w, r, &req) {
		return
	}
	d, msg := tripDetails(req)
	if msg != "" {
		writeError(w, http.StatusBadRequest, msg)
		return
	}
	trip, err := s.q.CreateTrip(r.Context(), db.CreateTripParams{
		OwnerID:         currentUserID(r),
		Title:           d.Title,
		State:           d.State,
		StateOther:      d.StateOther,
		StartDate:       d.StartDate,
		StartTime:       d.StartTime,
		AvalancheCenter: d.AvalancheCenter,
		AvalancheZone:   d.AvalancheZone,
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

// updateTrip edits a trip's details: its name, place, avalanche center, day,
// and start time. The body has createTrip's fields; any left out keep the
// trip's current values, and null clears one. The result is checked whole,
// as createTrip checks a new trip, so moving a trip to another state sends
// the center with it (or null), and moving it to Other sends state: null.
// Anyone on the trip can, as they can edit its plan; a shared trip's new
// details show on Community straight away, since Community reads them from
// the trip.
// copyText is a new pointer to the same text, or nil.
func copyText(p *string) *string {
	if p == nil {
		return nil
	}
	v := *p
	return &v
}

// sameText reports whether two optional values are both unset, or equal.
func sameText(a, b *string) bool {
	if a == nil || b == nil {
		return a == b
	}
	return *a == *b
}

func (s *Server) updateTrip(w http.ResponseWriter, r *http.Request) {
	trip := currentTrip(r)
	req := createTripRequest{
		Title:      trip.Title,
		State:      trip.State,
		StateOther: trip.StateOther,
		StartTime:  trip.StartTime,
		// Copies: decoding writes through pointers, and the stored trip must keep its values.
		AvalancheCenter: copyText(trip.AvalancheCenter),
		AvalancheZone:   copyText(trip.AvalancheZone),
	}
	if trip.StartDate.Valid {
		day := trip.StartDate.Time.Format("2006-01-02")
		req.StartDate = &day
	}
	// Decoding over the current values replaces only the fields the body has.
	if !decodeBody(w, r, &req) {
		return
	}
	d, msg := tripDetails(req)
	if msg != "" {
		writeError(w, http.StatusBadRequest, msg)
		return
	}
	d.ID = trip.ID
	// A signed-off plan is locked, and its zone is the one its snapshot read.
	if !sameText(d.AvalancheZone, trip.AvalancheZone) {
		if p, err := s.q.GetPlanByTrip(r.Context(), trip.ID); err == nil && p.SignedOffAt.Valid {
			writeError(w, http.StatusConflict, "the plan is signed off, so its zone is locked")
			return
		}
	}
	updated, err := s.q.UpdateTripDetails(r.Context(), d)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to update trip")
		return
	}
	writeJSON(w, http.StatusOK, updated)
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
	if !decodeBody(w, r, &req) {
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
