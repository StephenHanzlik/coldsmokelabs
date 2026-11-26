package httpapi

import (
	"bytes"
	"encoding/json"
	"errors"
	"net/http"
	"slices"
	"strconv"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"

	"coldsmokelabs/internal/db"
	"coldsmokelabs/internal/runout"
)

// Vertex (#/vertex): the Vertex engine, the avalanche path model,
// with no trip, on one set of inputs: a route, up to vertexMaxProblems
// avalanche problems, the model settings, and the filters, so testers can
// try settings on any route. Each distinct problem makes one run (unless
// the filters merge them). There's no terrain exposure: the findings are
// judged as "avoid", so every crossing of the problems' paths is flagged
// (and every steep stretch, which the page shows only on request). Only
// accounts in RUNOUT_TUNERS get it; everyone else gets 404.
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
// service the trip check uses), "avaframe" (the AvaFrame com4FlowPy
// service, Options.AvaFrame), or "com1dfa" (the AvaFrame com1DFA service,
// Options.Com1DFA). All three take the same request and answer the same
// shape, findings included. features.avaframe and features.com1dfa tell the
// page which are there. The body's filters (runout.Filters) go to any of
// them; any left out are on. Only com1DFA reads the body's dfa (its own
// settings, runout.DFA, any left out at their defaults); the others refuse
// one.

// The most problems a Vertex run takes: one run each, and the services
// take at most 8 runs.
const vertexMaxProblems = 8

// Vertex's engines.
const (
	engineFlowPy   = "flowpy"
	engineAvaFrame = "avaframe"
	engineCom1DFA  = "com1dfa"
)

type vertexRun struct {
	row    db.RouteRunout
	in     runoutInputs
	engine string
	// com1DFA's settings, for a com1DFA run only.
	dfa *runout.DFA
}

type vertexRuns struct {
	mu   sync.Mutex
	runs map[uuid.UUID]*vertexRun
}

func (p *vertexRuns) get(user uuid.UUID) *vertexRun {
	p.mu.Lock()
	defer p.mu.Unlock()
	if run := p.runs[user]; run != nil {
		copied := *run
		return &copied
	}
	return nil
}

func (p *vertexRuns) put(user uuid.UUID, run *vertexRun) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.runs == nil {
		p.runs = map[uuid.UUID]*vertexRun{}
	}
	p.runs[user] = run
}

// finish records a run's outcome, unless a later run replaced it.
func (p *vertexRuns) finish(user uuid.UUID, run *vertexRun, status string, result json.RawMessage, errCode *string) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.runs[user] != run {
		return
	}
	run.row.Status, run.row.Result, run.row.Error = status, result, errCode
	run.row.FinishedAt = pgtype.Timestamptz{Time: time.Now(), Valid: true}
}

// decodeRunoutFilters reads a body's filters: every one left out is on, and
// an unknown one is refused.
func decodeRunoutFilters(raw json.RawMessage) (runout.Filters, error) {
	f := runout.AllFilters
	if len(raw) == 0 || string(raw) == "null" {
		return f, nil
	}
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&f); err != nil {
		return f, errors.New("invalid filters")
	}
	return f, nil
}

// decodeDFA reads a body's dfa: every setting left out is the default, and
// an unknown one is refused.
func decodeDFA(raw json.RawMessage) (runout.DFA, error) {
	d := runout.DefaultDFA
	if len(raw) == 0 || string(raw) == "null" {
		return d, nil
	}
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&d); err != nil {
		return d, errors.New("invalid dfa settings")
	}
	return d, d.Check()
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

func (s *Server) getVertexRun(w http.ResponseWriter, r *http.Request) {
	run := s.vertex.get(currentUserID(r))
	if run == nil {
		writeJSON(w, http.StatusOK, nil)
		return
	}
	writeJSON(w, http.StatusOK, vertexAnswer(run))
}

func vertexAnswer(run *vertexRun) runoutAnswer {
	a := runoutAnswerFor(run.row, run.in, true)
	a.Engine = run.engine
	a.DFA = run.dfa
	if run.dfa != nil {
		d := runout.DefaultDFA
		a.DefaultDFA = &d
	}
	return a
}

func (s *Server) postVertexRun(w http.ResponseWriter, r *http.Request) {
	var body struct {
		// A GeoJSON FeatureCollection with at least one LineString, as the
		// Route planner keeps it.
		Route    json.RawMessage  `json:"route"`
		Problems []runout.Problem `json:"problems"`
		Model    json.RawMessage  `json:"model"`
		Filters  json.RawMessage  `json:"filters"`
		Engine   string           `json:"engine"`
		DFA      json.RawMessage  `json:"dfa"`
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
	case engineCom1DFA:
		if s.opts.Com1DFA == nil {
			writeError(w, http.StatusBadRequest, "this server has no com1DFA service")
			return
		}
		engine = s.opts.Com1DFA
	default:
		writeError(w, http.StatusBadRequest, "the engine must be flowpy, avaframe, or com1dfa")
		return
	}
	var dfa *runout.DFA
	if body.Engine == engineCom1DFA {
		d, err := decodeDFA(body.DFA)
		if err != nil {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
		dfa = &d
	} else if len(body.DFA) > 0 && string(body.DFA) != "null" {
		writeError(w, http.StatusBadRequest, "only the com1dfa engine takes dfa settings")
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
	filters, err := decodeRunoutFilters(body.Filters)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	problems := body.Problems
	if len(problems) == 0 || len(problems) > vertexMaxProblems {
		writeError(w, http.StatusBadRequest, "send from 1 to "+strconv.Itoa(vertexMaxProblems)+" problems")
		return
	}
	if slices.ContainsFunc(problems, func(p runout.Problem) bool { return !runout.Counts(p) }) {
		writeError(w, http.StatusBadRequest, "each problem needs a type and at least one aspect")
		return
	}
	plan := runout.NewPlan(lines, problems, model)
	plan.Request.Filters = &filters
	plan.Request.DFA = dfa

	user := currentUserID(r)
	if ok, wait := s.runoutStarts.Take(user.String()); !ok {
		setRetryAfter(w, wait)
		writeError(w, http.StatusTooManyRequests, "You’ve run the model a lot in a short time. Try again "+inAbout(wait)+".")
		return
	}
	run := &vertexRun{
		row: db.RouteRunout{
			InputHash: plan.Hash(),
			Status:    runoutPending,
			StartedAt: pgtype.Timestamptz{Time: time.Now(), Valid: true},
		},
		in:     runoutInputs{model: model, plan: plan, problems: problems},
		engine: body.Engine,
		dfa:    dfa,
	}
	s.vertex.put(user, run)
	answer := vertexAnswer(run)
	go func() {
		status, result, code := s.calculateRunout(engine, plan.Request, "vertex "+body.Engine)
		s.vertex.finish(user, run, status, result, code)
	}()
	writeJSON(w, http.StatusAccepted, answer)
}
