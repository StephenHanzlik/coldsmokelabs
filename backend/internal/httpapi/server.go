package httpapi

import (
	"log"
	"net/http"
	"slices"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"

	"coldsmokelabs/internal/auth"
	"coldsmokelabs/internal/avalanche"
	"coldsmokelabs/internal/db"
	"coldsmokelabs/internal/mailer"
	"coldsmokelabs/internal/runout"
	"coldsmokelabs/internal/terrain"
	"coldsmokelabs/internal/workersai"
)

// Options are the deployment-specific security settings.
type Options struct {
	// CookieSecure marks the session cookie Secure (HTTPS only). On
	// everywhere but plain-http local dev.
	CookieSecure bool
	// AllowedOrigins may call the API from another origin with the session
	// cookie: the local Vite dev servers. Empty in production, where the app
	// and API share one origin.
	AllowedOrigins []string
	// AllowSignup opens POST /api/auth/signup and /signup/verify. Off by
	// default: accounts are the seeded ones (db/seed/test_data.sql). Sign-up
	// also needs a Mailer, to send the code that proves the address.
	AllowSignup bool
	// Community turns on the shared trips list, public profiles, and
	// sharing. Off, those routes answer 404 and the profile's
	// features.community tells the app to hide them.
	Community bool
	// Mailer sends the sign-up and password reset codes. Nil turns both off
	// (they answer 503).
	Mailer mailer.Sender
	// Runout finds the avalanche paths over a planned route (the Flow-Py
	// service). Nil turns the routes off (they answer 404), as in
	// production until the app shows them.
	Runout runout.Calculator
	// AvaFrame is Vertex's second engine (the AvaFrame
	// com4FlowPy service). Nil, Vertex runs Flow-Py only.
	AvaFrame runout.Calculator
	// Com1DFA is Vertex's third engine (the AvaFrame com1DFA service).
	// Nil, Vertex doesn't offer it.
	Com1DFA runout.Calculator
	// RunoutUsers, when not empty, limits the avalanche path routes to these
	// usernames (lowercase); everyone else gets 404, as if they didn't exist.
	RunoutUsers []string
	// RunoutTuners are the usernames (lowercase) that may send their own
	// model settings with a run (runoutTuningFor); "*" is everyone. Empty,
	// no one may.
	RunoutTuners []string
	// PlanCheck turns on POST /api/trips/{id}/plan/check and
	// features.plan_check (plan_check.go). Off, the route answers 404.
	PlanCheck bool
	// PlanText reads the plan's free text for the Plan check (Workers AI's
	// Clef-flash). Nil runs the rules alone.
	PlanText workersai.Decider
}

type Server struct {
	q *db.Queries
	// avalanche caches the Avalanche.org forecast zones for the Conditions map.
	avalanche *avalanche.Client
	// Elevation tiles for filling in routes saved without elevations; nil
	// stores such routes without them.
	terrain terrain.TileSource
	// The Conditions page's point forecast and station layers; any of them can be nil.
	layers Layers
	opts   Options
	limits authLimits
	// Per-user limits on the routes that read the free upstreams.
	upstreamLimits upstreamLimits
	// The avalanche path runs (route_runout.go): Options.Runout, the runs
	// each user may start, and the backend's one run at a time.
	runout       runout.Calculator
	runoutStarts *auth.Limiter
	runoutSlots  chan struct{}
	// Each tester's last Vertex run (vertex.go).
	vertex vertexRuns
	// The Plan checks each user may run (plan_check.go).
	planChecks *auth.Limiter
}

func NewRouter(q *db.Queries, tiles terrain.TileSource, layers Layers, opts Options) http.Handler {
	return (&Server{q: q, avalanche: avalanche.NewClient(), terrain: tiles, layers: layers, opts: opts, runout: opts.Runout}).routes()
}

// routes builds the handler for s; tests use it to swap in fakes.
func (s *Server) routes() http.Handler {
	if s.limits.signupByIP == nil {
		s.limits = newAuthLimits()
	}
	if s.upstreamLimits.perMinute == nil {
		s.upstreamLimits = newUpstreamLimits()
	}
	if s.runoutStarts == nil {
		s.runoutStarts = auth.NewLimiter(runoutStartsPerHour, time.Hour)
		s.runoutSlots = make(chan struct{}, runoutSlots)
	}
	if s.planChecks == nil {
		s.planChecks = auth.NewLimiter(planChecksPerHour, time.Hour)
	}

	// Cross-site request forgery: refuse state-changing requests that a
	// browser marks as coming from another site (Sec-Fetch-Site, or Origin
	// against Host where that's missing), except from the allowed dev
	// origins. GET and HEAD pass, so they must never change anything. Paired
	// with the SameSite=Lax cookie, this means another site can't act as a
	// signed-in user.
	csrf := http.NewCrossOriginProtection()
	for _, o := range s.opts.AllowedOrigins {
		if err := csrf.AddTrustedOrigin(o); err != nil {
			log.Printf("ignoring allowed origin %q: %v", o, err)
		}
	}

	r := chi.NewRouter()
	r.Use(middleware.Logger)
	r.Use(middleware.Recoverer)
	r.Use(corsMiddleware(s.opts.AllowedOrigins))
	r.Use(csrf.Handler)
	r.Use(securityHeaders)

	r.Get("/healthz", s.healthz)

	r.Route("/api/auth", func(r chi.Router) {
		r.Get("/options", s.authOptions)
		r.Post("/signup", s.signupIfOpen)
		r.Post("/signup/verify", s.verifySignup)
		r.Post("/login", s.login)
		r.Post("/logout", s.logout)
		r.Post("/password-reset", s.requestPasswordReset)
		r.Post("/password-reset/confirm", s.confirmPasswordReset)
	})

	// The demo (no account) runs the app on sample data in the browser,
	// except the avalanche forecast zones, which it reads here. They're
	// cached for an hour (internal/avalanche), so the demo's visitors cost
	// Avalanche.org no more than signed-in users do. Nothing else is open.
	r.Get("/api/demo/avalanche-zones", s.getAvalancheZones)

	r.Group(func(r chi.Router) {
		r.Use(s.requireUser)

		r.Route("/api/me", func(r chi.Router) {
			r.Get("/", s.getMe)
			r.Put("/", s.updateMe)
			r.Delete("/", s.deleteMe)
			r.Put("/email", s.changeEmail)
			r.Put("/password", s.changePassword)
			r.Put("/product-news", s.setProductNews)
			r.Get("/avatar", s.getAvatar)
			r.Put("/avatar", s.putAvatar)
			r.Delete("/avatar", s.deleteAvatar)
		})

		// The Conditions page's data: where it opens (the profile's city),
		// Avalanche.org's forecast zones, the forecast for a clicked point,
		// and the map's station layers; and the Route planner's forecast for
		// a route that isn't a trip's yet. Open to
		// anyone signed in, like the page; each read spends a free upstream's
		// daily allowance, which the backend's caches stretch. Each user
		// and each upstream has a limit (upstream_limits.go).
		r.Route("/api/conditions", func(r chi.Router) {
			r.Use(s.limitUpstreamReads)
			r.Get("/home", s.getConditionsHome)
			r.Get("/avalanche-zones", s.getAvalancheZones)
			r.Get("/forecast", s.getPointForecast)
			r.Get("/route-forecast", s.getPlannerRouteForecast)
			r.Get("/snotel", s.getSnotelStations)
			r.Get("/road", s.getRoadWeather)
		})

		r.Group(func(r chi.Router) {
			r.Use(s.requireCommunity)
			r.Get("/api/community/trips", s.listCommunityTrips)
			r.Get("/api/users/{username}", s.getPublicProfile)
			r.Get("/api/users/{username}/avatar", s.getUserAvatar)
		})

		// Vertex (vertex.go): the avalanche
		// path model on any route, with no trip, for RUNOUT_TUNERS only.
		r.Route("/api/vertex/run", func(r chi.Router) {
			r.Use(s.requireRunoutTuning)
			r.Get("/", s.getVertexRun)
			r.Post("/", s.postVertexRun)
		})

		r.Route("/api/trips", func(r chi.Router) {
			r.Post("/", s.createTrip)
			r.Get("/", s.listTrips)

			r.Route("/{tripID}", func(r chi.Router) {
				r.Use(s.requireTripAccess)

				r.Get("/", s.getTrip)
				r.Patch("/", s.updateTrip)
				r.Delete("/", s.deleteTrip)
				r.Patch("/status", s.updateTripStatus)

				r.Get("/plan/draft", s.getPlanDraft)
				r.Put("/plan/draft", s.putPlanDraft)
				r.Post("/plan/reopen", s.reopenPlan)
				r.Get("/plan/events", s.listPlanEvents)
				// Did the group actually plan? Rules and a text check on
				// the stored draft (plan_check.go), behind PLAN_CHECK_ENABLED.
				r.With(s.requirePlanCheck).Post("/plan/check", s.postPlanCheck)

				// {kind} is "planned" (Plan) or "recorded" (Reflect).
				r.Get("/routes/{kind}", s.getRoute)
				r.Put("/routes/{kind}", s.putRoute)
				r.Delete("/routes/{kind}", s.deleteRoute)
				// The planned route's forecast on the trip's day
				// (route_forecast.go). Open-Meteo, like the Conditions
				// page's point forecast, but open to anyone on the trip.
				r.With(s.limitUpstreamReads).Get("/routes/planned/forecast", s.getRouteForecast)
				// The avalanche paths that reach the planned route, judged
				// against the plan's terrain exposure (route_runout.go). POST
				// starts a run; GET reads the last one.
				r.With(s.requireRunout).Get("/routes/planned/runout", s.getRouteRunout)
				r.With(s.requireRunout).Post("/routes/planned/runout", s.postRouteRunout)

				r.Get("/observations", s.listObservations)
				r.Post("/observations", s.createObservation)
				r.Put("/observations/{entryID}", s.updateObservation)
				r.Delete("/observations/{entryID}", s.deleteObservation)

				r.Get("/snow-tests", s.listSnowProfileTests)
				r.Post("/snow-tests", s.createSnowProfileTest)
				r.Put("/snow-tests/{entryID}", s.updateSnowProfileTest)
				r.Delete("/snow-tests/{entryID}", s.deleteSnowProfileTest)

				r.Get("/reflection", s.getReflection)
				r.Put("/reflection", s.upsertReflection)
				r.Post("/reflection/submit", s.submitReflection)

				// Shared to the Community tab, or null when private.
				r.With(s.requireCommunity).Get("/share", s.getShare)
				r.With(s.requireCommunity).Put("/share", s.putShare)
				r.With(s.requireCommunity).Delete("/share", s.deleteShare)
			})
		})
	})

	return r
}

// requireCommunity answers 404 for the Community routes while Community is
// off, as if they didn't exist.
func (s *Server) requireCommunity(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !s.opts.Community {
			writeError(w, http.StatusNotFound, "not found")
			return
		}
		next.ServeHTTP(w, r)
	})
}

// runoutFor says whether a user gets the avalanche path check: there's a
// Flow-Py service, and Options.RunoutUsers is empty or names them. The routes
// and the profile's features.runout both read it, so the app shows the panel
// and the technical notes to exactly the users the routes answer.
func (s *Server) runoutFor(username string) bool {
	return s.runout != nil && (len(s.opts.RunoutUsers) == 0 || slices.Contains(s.opts.RunoutUsers, username))
}

// runoutTuningFor says whether a user may send their own model settings
// with a run: they get the check, and Options.RunoutTuners names them, or
// holds "*" for everyone (local development). The POST and the profile's
// features.runout_tuning both read it.
func (s *Server) runoutTuningFor(username string) bool {
	return s.runoutFor(username) &&
		(slices.Contains(s.opts.RunoutTuners, "*") || slices.Contains(s.opts.RunoutTuners, username))
}

// requireRunout answers 404 for the avalanche path routes to anyone
// runoutFor turns away, as if they didn't exist. It sits behind requireUser.
func (s *Server) requireRunout(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if s.runout == nil {
			writeError(w, http.StatusNotFound, "not found")
			return
		}
		u, err := s.q.GetUser(r.Context(), currentUserID(r))
		if err != nil {
			writeError(w, http.StatusInternalServerError, "failed to load the user")
			return
		}
		if !s.runoutFor(u.Username) {
			writeError(w, http.StatusNotFound, "not found")
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (s *Server) healthz(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}
