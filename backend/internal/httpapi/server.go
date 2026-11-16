package httpapi

import (
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"

	"companion/internal/db"
	"companion/internal/terrain"
	"companion/internal/weather"
)

type Server struct {
	q       *db.Queries
	weather *weather.Client
	// Elevation tiles for filling in routes saved without elevations; nil
	// stores such routes without them.
	terrain terrain.TileSource
}

func NewRouter(q *db.Queries, weatherClient *weather.Client, tiles terrain.TileSource) http.Handler {
	return (&Server{q: q, weather: weatherClient, terrain: tiles}).routes()
}

// routes builds the handler for s; tests use it to swap in fakes.
func (s *Server) routes() http.Handler {
	r := chi.NewRouter()
	r.Use(middleware.Logger)
	r.Use(middleware.Recoverer)
	r.Use(corsMiddleware)

	r.Get("/healthz", s.healthz)
	r.Get("/api/weather", s.getWeather)

	r.Route("/api/trips", func(r chi.Router) {
		r.Post("/", s.createTrip)
		r.Get("/", s.listTrips)

		r.Route("/{tripID}", func(r chi.Router) {
			r.Get("/", s.getTrip)
			r.Delete("/", s.deleteTrip)
			r.Patch("/status", s.updateTripStatus)

			r.Get("/plan", s.getPlan)
			r.Put("/plan", s.upsertPlan)
			r.Post("/plan/sign-off", s.signOffPlan)

			// {kind} is "planned" (Plan) or "recorded" (Debrief).
			r.Get("/routes/{kind}", s.getRoute)
			r.Put("/routes/{kind}", s.putRoute)
			r.Delete("/routes/{kind}", s.deleteRoute)

			r.Get("/observations", s.listObservations)
			r.Post("/observations", s.createObservation)

			r.Get("/snow-tests", s.listSnowProfileTests)
			r.Post("/snow-tests", s.createSnowProfileTest)

			r.Get("/debrief", s.getDebrief)
			r.Put("/debrief", s.upsertDebrief)
			r.Post("/debrief/submit", s.submitDebrief)
		})
	})

	return r
}

func (s *Server) healthz(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}
