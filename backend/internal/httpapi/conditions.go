package httpapi

import (
	"net/http"
	"slices"
)

// canSeeConditions reports whether username may open the Conditions page.
// It's an early, exploratory page, so it's open only to the usernames in
// Options.ConditionsUsers.
func (s *Server) canSeeConditions(username string) bool {
	return slices.Contains(s.opts.ConditionsUsers, username)
}

// requireConditionsAccess answers 404 to anyone signed in but not on the
// Conditions list, as if the page didn't exist. It runs after requireUser.
func (s *Server) requireConditionsAccess(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		p, err := s.q.GetProfile(r.Context(), currentUserID(r))
		if err != nil {
			writeError(w, http.StatusInternalServerError, "failed to load profile")
			return
		}
		if !s.canSeeConditions(p.Username) {
			writeError(w, http.StatusNotFound, "not found")
			return
		}
		next.ServeHTTP(w, r)
	})
}

// getAvalancheZones serves the Avalanche.org forecast zone polygons for the
// Conditions map, as the upstream GeoJSON. Clients may cache it for ten minutes.
func (s *Server) getAvalancheZones(w http.ResponseWriter, r *http.Request) {
	body, err := s.avalanche.Layer(r.Context())
	if err != nil {
		writeError(w, http.StatusBadGateway, "failed to fetch avalanche.org forecast zones")
		return
	}
	w.Header().Set("Content-Type", "application/geo+json")
	w.Header().Set("Cache-Control", "private, max-age=600")
	_, _ = w.Write(body)
}
