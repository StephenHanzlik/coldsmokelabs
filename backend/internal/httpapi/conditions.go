package httpapi

import (
	"errors"
	"net/http"
	"slices"
	"strconv"

	"coldsmokelabs/internal/weather"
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

// getConditions is the Conditions page's lookup for one point: elevation
// from USGS, and current weather and the forecast from the nearest NWS
// station.
func (s *Server) getConditions(w http.ResponseWriter, r *http.Request) {
	lat, err := strconv.ParseFloat(r.URL.Query().Get("lat"), 64)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid or missing lat")
		return
	}
	lon, err := strconv.ParseFloat(r.URL.Query().Get("lon"), 64)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid or missing lon")
		return
	}

	summary, err := s.weather.PointSummary(r.Context(), lat, lon)
	if errors.Is(err, weather.ErrNoCoverage) {
		writeError(w, http.StatusUnprocessableEntity, "no NWS forecast coverage for this location (US only)")
		return
	}
	if err != nil {
		writeError(w, http.StatusBadGateway, "failed to fetch weather.gov data")
		return
	}
	writeJSON(w, http.StatusOK, summary)
}
