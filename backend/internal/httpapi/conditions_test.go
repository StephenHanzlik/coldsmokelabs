package httpapi

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"coldsmokelabs/internal/openmeteo"
	"coldsmokelabs/internal/roadweather"
	"coldsmokelabs/internal/snotel"
)

// The layer handlers check their input before touching an upstream, and
// say so when a layer isn't set up. (Sign-in is the router's job, covered
// with the other protected routes.)
func TestLayerHandlers(t *testing.T) {
	configured := &Server{layers: Layers{
		Forecast: openmeteo.NewClient("test"),
		Snotel:   snotel.NewClient("test"),
		Road:     roadweather.NewService(),
	}}
	none := &Server{}

	cases := []struct {
		name    string
		server  *Server
		handler func(*Server) http.HandlerFunc
		query   string
		want    int
	}{
		{"forecast without lon", configured, func(s *Server) http.HandlerFunc { return s.getPointForecast }, "lat=39.8", http.StatusBadRequest},
		{"forecast off the globe", configured, func(s *Server) http.HandlerFunc { return s.getPointForecast }, "lat=95&lon=-105", http.StatusBadRequest},
		{"forecast with feet for metres", configured, func(s *Server) http.HandlerFunc { return s.getPointForecast }, "lat=39.8&lon=-105.8&elevation_m=11300", http.StatusBadRequest},
		{"forecast with a bad elevation", configured, func(s *Server) http.HandlerFunc { return s.getPointForecast }, "lat=39.8&lon=-105.8&elevation_m=high", http.StatusBadRequest},
		{"forecast not set up", none, func(s *Server) http.HandlerFunc { return s.getPointForecast }, "lat=39.8&lon=-105.8", http.StatusServiceUnavailable},
		{"route forecast not set up", none, func(s *Server) http.HandlerFunc { return s.getRouteForecast }, "", http.StatusServiceUnavailable},
		{"snotel without bbox", configured, func(s *Server) http.HandlerFunc { return s.getSnotelStations }, "", http.StatusBadRequest},
		{"snotel not set up", none, func(s *Server) http.HandlerFunc { return s.getSnotelStations }, "bbox=-106,39,-105,40", http.StatusServiceUnavailable},
		{"road without bbox", configured, func(s *Server) http.HandlerFunc { return s.getRoadWeather }, "bbox=x", http.StatusBadRequest},
		{"road not set up", none, func(s *Server) http.HandlerFunc { return s.getRoadWeather }, "bbox=-106,39,-105,40", http.StatusServiceUnavailable},
		// No feeds configured: an empty answer, not an error.
		{"road with no feeds", configured, func(s *Server) http.HandlerFunc { return s.getRoadWeather }, "bbox=-106,39,-105,40", http.StatusOK},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			rec := httptest.NewRecorder()
			c.handler(c.server)(rec, httptest.NewRequest(http.MethodGet, "/?"+c.query, nil))
			if rec.Code != c.want {
				t.Fatalf("got %d (%s), want %d", rec.Code, rec.Body.String(), c.want)
			}
		})
	}
}
