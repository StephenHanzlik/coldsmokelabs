package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"coldsmokelabs/internal/db"
	"coldsmokelabs/internal/runout"
)

// The avalanche paths over a trip's planned route (internal/runout, and the
// Flow-Py service in flowpy-service/). A run takes minutes, so it's a job:
//
//   - POST starts a run for the route and the plan as stored now, and
//     answers 202 with the pending run. If the trip's last run was for the
//     same route and problems, it answers that instead (200 when it's done,
//     202 while it's still out), and nothing runs. While the backend is
//     still filling in the route's elevations, it answers 409 with
//     Retry-After: the fill densifies the lines, which changes the hash.
//     With ?force=true it skips the stored run and always runs again, even
//     over one still out (whose outcome is then dropped).
//   - GET answers the trip's last run, or null before the first. Each
//     answer is judged against the plan's terrain exposure as stored now,
//     and says whether the route or the problems have changed since the
//     run ("stale").
//
// The run reads the planned route from trip_routes and the problems and
// exposure from the Plan draft the browser syncs (plans.draft), so it sees
// the plan as last synced. Anyone on the trip can start a run.

// One run at a time across the backend: the service has one CPU's worth,
// so more would only queue there.
const runoutSlots = 1

// A run may wait this long for the slot, then runout.Timeout to run. One
// still pending after both, and a margin, was cut off (by a restart, say):
// it's reported as failed, and a POST starts it again.
const (
	runoutQueueWait = runout.Timeout
	runoutStale     = runoutQueueWait + runout.Timeout + 5*time.Minute
)

const (
	runoutPending = "pending"
	runoutDone    = "done"
	runoutFailed  = "failed"
)

// The error a failed run reports besides the service's refusals.
const runoutErrFailed = "failed"

// Each user may start this many runs an hour; answers from a stored run
// don't count.
const runoutStartsPerHour = 20

type runoutAnswer struct {
	Status string  `json:"status"`
	Error  *string `json:"error"`
	// The route or the plan's problems have changed since this run: a POST
	// runs it again.
	Stale      bool    `json:"stale"`
	StartedAt  *string `json:"started_at"`
	FinishedAt *string `json:"finished_at"`
	// The plan's exposure as stored ("" when none is picked), and the rules
	// it was judged by: an unpicked exposure is judged as "avoid".
	TerrainExposure string `json:"terrain_exposure"`
	Rules           string `json:"rules"`
	// Only when done.
	Findings []runout.Finding `json:"findings"`
	Paths    *featureSet      `json:"paths"`
	Steep    *featureSet      `json:"steep"`
	// The route's length, and what the service used: the elevation data,
	// Flow-Py's commit, and its parameters.
	Route  json.RawMessage `json:"route,omitempty"`
	Source *runoutSource   `json:"source,omitempty"`
}

type runoutSource struct {
	ServiceVersion json.RawMessage `json:"service_version"`
	FlowPyCommit   json.RawMessage `json:"flowpy_commit"`
	DEM            json.RawMessage `json:"dem"`
	Parameters     json.RawMessage `json:"parameters"`
	Runs           []runoutRunInfo `json:"runs"`
}

type runoutRunInfo struct {
	ID       string   `json:"id"`
	AlphaDeg float64  `json:"alpha_deg"`
	Aspects  []string `json:"aspects"`
	Problems []int    `json:"problems"`
}

type featureSet struct {
	Type     string    `json:"type"`
	Features []feature `json:"features"`
}

type feature struct {
	Type       string          `json:"type"`
	Properties any             `json:"properties"`
	Geometry   json.RawMessage `json:"geometry"`
}

type pathProperties struct {
	ID                 string           `json:"id"`
	Run                string           `json:"run"`
	AlphaDeg           float64          `json:"alpha_deg"`
	Problems           []int            `json:"problems"`
	MaxReleaseSlopeDeg *float64         `json:"max_release_slope_deg"`
	ReleaseAspects     []string         `json:"release_aspects"`
	AreaM2             float64          `json:"area_m2"`
	Crossings          []runout.Stretch `json:"crossings"`
}

type steepProperties struct {
	FromM       float64  `json:"from_m"`
	ToM         float64  `json:"to_m"`
	MaxSlopeDeg float64  `json:"max_slope_deg"`
	Aspects     []string `json:"aspects"`
}

// runoutInputs is what a run for the trip would be asked now, the plan's
// problems, and its exposure. ok is false when the trip has no planned
// route with a line.
type runoutInputs struct {
	plan     runout.Plan
	problems []runout.Problem
	exposure string
	// The backend is still filling in the route's elevations, which
	// densifies its lines (route_elevations.go): a run now would be stale
	// as soon as the fill lands.
	filling bool
}

func (s *Server) loadRunoutInputs(ctx context.Context, tripID uuid.UUID) (in runoutInputs, ok bool, err error) {
	route, err := s.q.GetTripRoute(ctx, db.GetTripRouteParams{TripID: tripID, Kind: db.RouteKindPlanned})
	if errors.Is(err, pgx.ErrNoRows) {
		return in, false, nil
	}
	if err != nil {
		return in, false, err
	}
	lines := runout.RouteLines(route.Geojson)
	if len(lines) == 0 {
		return in, false, nil
	}
	var draft struct {
		AvalancheProblems []runout.Problem `json:"avalanche_problems"`
		TerrainExposure   string           `json:"terrain_exposure"`
	}
	plan, err := s.q.GetPlanByTrip(ctx, tripID)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
	case err != nil:
		return in, false, err
	default:
		// A draft whose fields have the wrong shape counts as empty.
		_ = json.Unmarshal(plan.Draft, &draft)
	}
	return runoutInputs{
		plan:     runout.NewPlan(lines, draft.AvalancheProblems),
		problems: draft.AvalancheProblems,
		exposure: draft.TerrainExposure,
		filling:  route.ElevationLookup != nil && *route.ElevationLookup == lookupPending,
	}, true, nil
}

func (s *Server) getRouteRunout(w http.ResponseWriter, r *http.Request) {
	tripID := currentTrip(r).ID
	row, err := s.q.GetRouteRunout(r.Context(), tripID)
	if errors.Is(err, pgx.ErrNoRows) {
		writeJSON(w, http.StatusOK, nil)
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to load the avalanche paths")
		return
	}
	in, ok, err := s.loadRunoutInputs(r.Context(), tripID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to load the route")
		return
	}
	writeJSON(w, http.StatusOK, runoutAnswerFor(row, in, ok))
}

func (s *Server) postRouteRunout(w http.ResponseWriter, r *http.Request) {
	tripID := currentTrip(r).ID
	in, ok, err := s.loadRunoutInputs(r.Context(), tripID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to load the route")
		return
	}
	if !ok {
		writeError(w, http.StatusConflict, "the trip needs a planned route first")
		return
	}
	if in.filling {
		w.Header().Set("Retry-After", "10")
		writeError(w, http.StatusConflict, "the route's elevations are still being filled in; try again in a few seconds")
		return
	}
	hash := in.plan.Hash()
	force := r.URL.Query().Get("force") == "true"

	row, err := s.q.GetRouteRunout(r.Context(), tripID)
	switch {
	case errors.Is(err, pgx.ErrNoRows), force && err == nil:
	case err != nil:
		writeError(w, http.StatusInternalServerError, "failed to load the avalanche paths")
		return
	case row.InputHash == hash && row.Status == runoutDone:
		writeJSON(w, http.StatusOK, runoutAnswerFor(row, in, true))
		return
	case row.InputHash == hash && row.Status == runoutPending && !runoutCutOff(row):
		writeJSON(w, http.StatusAccepted, runoutAnswerFor(row, in, true))
		return
	}

	if ok, wait := s.runoutStarts.Take(currentUserID(r).String()); !ok {
		setRetryAfter(w, wait)
		writeError(w, http.StatusTooManyRequests, "You’ve checked a lot of routes in a short time. Try again "+inAbout(wait)+".")
		return
	}
	row, err = s.q.StartRouteRunout(r.Context(), db.StartRouteRunoutParams{TripID: tripID, InputHash: hash})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to start the avalanche paths")
		return
	}
	go s.runRouteRunout(row, in.plan.Request)
	writeJSON(w, http.StatusAccepted, runoutAnswerFor(row, in, true))
}

// runoutCutOff is a pending run that has been out too long to still be
// running.
func runoutCutOff(row db.RouteRunout) bool {
	return row.Status == runoutPending && time.Since(row.StartedAt.Time) > runoutStale
}

// runRouteRunout runs a started run and records the outcome. It runs after
// the POST's response is sent, so it uses its own context. If a later run
// replaced it meanwhile, the outcome is dropped.
func (s *Server) runRouteRunout(row db.RouteRunout, req runout.Request) {
	queued, cancelQueue := context.WithTimeout(context.Background(), runoutQueueWait)
	defer cancelQueue()

	params := db.FinishRouteRunoutParams{TripID: row.TripID, InputHash: row.InputHash, StartedAt: row.StartedAt, Status: runoutDone}
	select {
	case s.runoutSlots <- struct{}{}:
		defer func() { <-s.runoutSlots }()
		ctx, cancel := context.WithTimeout(context.Background(), runout.Timeout)
		defer cancel()
		result, err := s.runout.Calculate(ctx, req)
		if err == nil {
			params.Result = result
			break
		}
		code := runoutErrFailed
		var refused *runout.RefusedError
		if errors.As(err, &refused) {
			code = refused.Code
		} else {
			log.Printf("trip %s: avalanche paths: %v", row.TripID, err)
		}
		params.Status, params.Error = runoutFailed, &code
	case <-queued.Done():
		code := runoutErrFailed
		log.Printf("trip %s: avalanche paths: timed out waiting for another run", row.TripID)
		params.Status, params.Error = runoutFailed, &code
	}

	// A fresh context: the run's may have run out, but the outcome still
	// needs recording.
	saveCtx, saveCancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer saveCancel()
	if _, err := s.q.FinishRouteRunout(saveCtx, params); err != nil {
		log.Printf("trip %s: recording avalanche paths: %v", row.TripID, err)
	}
}

// runoutAnswerFor builds the answer for a stored run, judged against the
// plan as it's stored now. hasRoute is false when the trip has no planned
// route any more, which makes every run stale.
func runoutAnswerFor(row db.RouteRunout, in runoutInputs, hasRoute bool) runoutAnswer {
	rules := runout.RulesFor(in.exposure)
	a := runoutAnswer{
		Status:          row.Status,
		Error:           row.Error,
		Stale:           !hasRoute || row.InputHash != in.plan.Hash(),
		StartedAt:       timeString(row.StartedAt),
		FinishedAt:      timeString(row.FinishedAt),
		TerrainExposure: in.exposure,
		Rules:           rules,
		Findings:        []runout.Finding{},
	}
	if runoutCutOff(row) {
		code := runoutErrFailed
		a.Status, a.Error = runoutFailed, &code
	}
	if row.Status != runoutDone {
		return a
	}

	var res runout.Result
	var extra struct {
		ServiceVersion json.RawMessage `json:"service_version"`
		FlowPyCommit   json.RawMessage `json:"flowpy_commit"`
		DEM            json.RawMessage `json:"dem"`
		Parameters     json.RawMessage `json:"parameters"`
		Route          json.RawMessage `json:"route"`
	}
	if err := json.Unmarshal(row.Result, &res); err != nil {
		log.Printf("trip %s: reading stored avalanche paths: %v", row.TripID, err)
	}
	_ = json.Unmarshal(row.Result, &extra)

	a.Findings = runout.Findings(res, rules, in.problems)
	byRun := runout.MatchRuns(res, in.problems)

	paths := &featureSet{Type: "FeatureCollection", Features: []feature{}}
	source := &runoutSource{ServiceVersion: extra.ServiceVersion, FlowPyCommit: extra.FlowPyCommit, DEM: extra.DEM, Parameters: extra.Parameters, Runs: []runoutRunInfo{}}
	for _, run := range res.Runs {
		ids := byRun[run.ID]
		source.Runs = append(source.Runs, runoutRunInfo{ID: run.ID, AlphaDeg: run.AlphaDeg, Aspects: run.Aspects, Problems: ids})
		for _, p := range run.Paths {
			crossings := p.Crossings
			if crossings == nil {
				crossings = []runout.Stretch{}
			}
			paths.Features = append(paths.Features, feature{Type: "Feature", Geometry: p.Geometry, Properties: pathProperties{
				ID: p.ID, Run: run.ID, AlphaDeg: run.AlphaDeg, Problems: ids, MaxReleaseSlopeDeg: p.MaxReleaseSlopeDeg,
				ReleaseAspects: p.ReleaseAspects, AreaM2: p.AreaM2, Crossings: crossings,
			}})
		}
	}
	steep := &featureSet{Type: "FeatureCollection", Features: []feature{}}
	for _, st := range res.Steep {
		steep.Features = append(steep.Features, feature{Type: "Feature", Geometry: st.Geometry, Properties: steepProperties{
			FromM: st.FromM, ToM: st.ToM, MaxSlopeDeg: st.MaxSlopeDeg, Aspects: st.Aspects,
		}})
	}
	a.Paths, a.Steep, a.Route, a.Source = paths, steep, extra.Route, source
	return a
}
