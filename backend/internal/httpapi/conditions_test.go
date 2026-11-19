package httpapi

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"coldsmokelabs/internal/openmeteo"
	"coldsmokelabs/internal/roadweather"
	"coldsmokelabs/internal/snotel"
)

// The Route planner's points, trailhead to summit, as the browser sends them.
const plannerPoints = "trailhead=38.86,-107.02,2800&mid_route=38.88,-107.02,3285&high_point=38.9,-107.02,3770"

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
		{"planner route forecast not set up", none, func(s *Server) http.HandlerFunc { return s.getPlannerRouteForecast }, plannerPoints, http.StatusServiceUnavailable},
		{"planner route forecast without points", configured, func(s *Server) http.HandlerFunc { return s.getPlannerRouteForecast }, "", http.StatusBadRequest},
		{"planner route forecast with two points", configured, func(s *Server) http.HandlerFunc { return s.getPlannerRouteForecast }, "trailhead=38.86,-107.02,2800&high_point=38.9,-107.02,3770", http.StatusBadRequest},
		{"planner route forecast with feet for metres", configured, func(s *Server) http.HandlerFunc { return s.getPlannerRouteForecast }, "trailhead=38.86,-107.02,2800&mid_route=38.88,-107.02,3285&high_point=38.9,-107.02,12370", http.StatusBadRequest},
		{"planner route forecast with a bad date", configured, func(s *Server) http.HandlerFunc { return s.getPlannerRouteForecast }, "date=Saturday&" + plannerPoints, http.StatusBadRequest},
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
