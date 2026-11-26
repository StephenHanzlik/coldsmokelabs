package httpapi

import (
	"encoding/json"
	"net/http"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"

	"coldsmokelabs/internal/db"
	"coldsmokelabs/internal/runout"
)

// The Flow-Py playground (#/flowpy-playground): the avalanche path model
// with no trip, on one set of inputs: a route, one avalanche problem, and
// the model settings, so testers can try settings on any route. The problem
// makes exactly one run. There's no terrain exposure: the findings are
// judged as "avoid", so every crossing of the problem's paths is flagged
// (and every steep stretch, which the page shows only on request). Only accounts
// in RUNOUT_TUNERS get it; everyone else gets 404.
//
//   - POST starts a run and answers 202 with the pending run. It always
//     runs (there's no stored run to answer instead), and replaces the
//     caller's run still out, whose outcome is then dropped. It counts
//     against the same hourly limit as a trip's runs.
//   - GET answers the caller's last run, or null.
//
// Each user's last run is kept in memory only, which assumes the single
// backend instance (as the rate limits do): a restart forgets it. The page
// keeps a finished run in the browser.
//
// The body's engine picks what runs it: "flowpy" (the default, the Flow-Py
// service the trip check uses) or "avaframe" (the AvaFrame com4FlowPy
// service, Options.AvaFrame), whose answer has paths but no crossings, so
// no findings yet. features.avaframe tells the page whether it's there.

// The playground's engines.
const (
	engineFlowPy   = "flowpy"
	engineAvaFrame = "avaframe"
)

type playgroundRun struct {
	row    db.RouteRunout
	in     runoutInputs
	engine string
}

type playgroundRuns struct {
	mu   sync.Mutex
	runs map[uuid.UUID]*playgroundRun
}

func (p *playgroundRuns) get(user uuid.UUID) *playgroundRun {
	p.mu.Lock()
	defer p.mu.Unlock()
	if run := p.runs[user]; run != nil {
		copied := *run
		return &copied
	}
	return nil
}

func (p *playgroundRuns) put(user uuid.UUID, run *playgroundRun) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.runs == nil {
		p.runs = map[uuid.UUID]*playgroundRun{}
	}
	p.runs[user] = run
}

// finish records a run's outcome, unless a later run replaced it.
func (p *playgroundRuns) finish(user uuid.UUID, run *playgroundRun, status string, result json.RawMessage, errCode *string) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.runs[user] != run {
		return
	}
	run.row.Status, run.row.Result, run.row.Error = status, result, errCode
	run.row.FinishedAt = pgtype.Timestamptz{Time: time.Now(), Valid: true}
}

// requireRunoutTuning answers 404 to anyone runoutTuningFor turns away, as
// if the routes didn't exist. It sits behind requireUser.
func (s *Server) requireRunoutTuning(next http.Handler) http.Handler {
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
		if !s.runoutTuningFor(u.Username) {
			writeError(w, http.StatusNotFound, "not found")
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (s *Server) getRunoutPlayground(w http.ResponseWriter, r *http.Request) {
	run := s.playground.get(currentUserID(r))
	if run == nil {
		writeJSON(w, http.StatusOK, nil)
		return
	}
	writeJSON(w, http.StatusOK, playgroundAnswer(run))
}

func playgroundAnswer(run *playgroundRun) runoutAnswer {
	a := runoutAnswerFor(run.row, run.in, true)
	a.Engine = run.engine
	return a
}

func (s *Server) postRunoutPlayground(w http.ResponseWriter, r *http.Request) {
	var body struct {
		// A GeoJSON FeatureCollection with at least one LineString, as the
		// Route planner keeps it.
		Route   json.RawMessage `json:"route"`
		Problem runout.Problem  `json:"problem"`
		Model   json.RawMessage `json:"model"`
		Engine  string          `json:"engine"`
	}
	if !decodeBodyMax(w, r, maxRouteBodyBytes, &body) {
		return
	}
	engine := s.runout
	switch body.Engine {
	case "", engineFlowPy:
		body.Engine = engineFlowPy
	case engineAvaFrame:
		if s.opts.AvaFrame == nil {
			writeError(w, http.StatusBadRequest, "this server has no AvaFrame service")
			return
		}
		engine = s.opts.AvaFrame
	default:
		writeError(w, http.StatusBadRequest, "the engine must be flowpy or avaframe")
		return
	}
	lines := runout.RouteLines(body.Route)
	if len(lines) == 0 {
		writeError(w, http.StatusBadRequest, "the route needs at least one line")
		return
	}
	model, err := decodeRunoutModel(body.Model)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	problems := []runout.Problem{body.Problem}
	plan := runout.NewPlan(lines, problems, model)
	if len(plan.Request.Runs) == 0 {
		writeError(w, http.StatusBadRequest, "the problem needs a type and at least one aspect")
		return
	}

	user := currentUserID(r)
	if ok, wait := s.runoutStarts.Take(user.String()); !ok {
		setRetryAfter(w, wait)
		writeError(w, http.StatusTooManyRequests, "You’ve run the model a lot in a short time. Try again "+inAbout(wait)+".")
		return
	}
	run := &playgroundRun{
		row: db.RouteRunout{
			InputHash: plan.Hash(),
			Status:    runoutPending,
			StartedAt: pgtype.Timestamptz{Time: time.Now(), Valid: true},
		},
		in:     runoutInputs{model: model, plan: plan, problems: problems},
		engine: body.Engine,
	}
	s.playground.put(user, run)
	answer := playgroundAnswer(run)
	go func() {
		status, result, code := s.calculateRunout(engine, plan.Request, "playground "+body.Engine)
		s.playground.finish(user, run, status, result, code)
	}()
	writeJSON(w, http.StatusAccepted, answer)
}
