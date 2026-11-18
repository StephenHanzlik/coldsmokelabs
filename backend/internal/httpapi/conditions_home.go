package httpapi

import (
	"log"
	"net/http"

	"coldsmokelabs/internal/openmeteo"
)

type homeResponse struct {
	// Null when the profile has no city, or it couldn't be found.
	Home *openmeteo.Place `json:"home"`
}

// getConditionsHome finds the signed-in user's profile city, where the
// Conditions map opens unless a link names an avalanche center. It only
// ever looks up the caller's own city, so it isn't a general geocoder.
func (s *Server) getConditionsHome(w http.ResponseWriter, r *http.Request) {
	p, err := s.q.GetProfile(r.Context(), currentUserID(r))
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to load profile")
		return
	}
	if p.City == nil || *p.City == "" || s.layers.Forecast == nil {
		writeJSON(w, http.StatusOK, homeResponse{})
		return
	}
	state := ""
	if p.State != nil {
		state = usStateNames[*p.State]
	}
	place, err := s.layers.Forecast.FindUSPlace(r.Context(), *p.City, state)
	if err != nil {
		log.Printf("conditions home: %v", err)
		writeError(w, http.StatusBadGateway, "Open-Meteo didn't answer; try again shortly")
		return
	}
	writeJSON(w, http.StatusOK, homeResponse{Home: place})
}
