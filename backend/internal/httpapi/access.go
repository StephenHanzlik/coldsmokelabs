package httpapi

import (
	"context"
	"errors"
	"net/http"

	"github.com/jackc/pgx/v5"

	"coldsmokelabs/internal/db"
)

const tripKey ctxKey = 100

// requireTripAccess guards every /api/trips/{tripID} route: the signed-in
// user must own the trip or be a member of it. Anyone else gets the same 404
// as a trip that doesn't exist, so trip IDs can't be probed.
func (s *Server) requireTripAccess(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		id, err := tripIDFromRequest(r)
		if err != nil {
			writeError(w, http.StatusNotFound, "trip not found")
			return
		}
		trip, err := s.q.GetTripForUser(r.Context(), db.GetTripForUserParams{ID: id, UserID: currentUserID(r)})
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				writeError(w, http.StatusNotFound, "trip not found")
				return
			}
			writeError(w, http.StatusInternalServerError, "failed to load trip")
			return
		}
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), tripKey, trip)))
	})
}

// currentTrip is the trip requireTripAccess loaded.
func currentTrip(r *http.Request) db.Trip {
	t, _ := r.Context().Value(tripKey).(db.Trip)
	return t
}
