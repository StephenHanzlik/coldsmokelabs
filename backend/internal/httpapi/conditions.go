package httpapi

import (
	"net/http"
)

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
