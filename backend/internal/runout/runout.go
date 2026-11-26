// Package runout finds the avalanche paths that reach a planned route, with
// the Flow-Py service (flowpy-service/), and judges the route against the
// plan's terrain exposure.
//
// The work is split in three:
//
//   - Here, the plan's avalanche problems become Flow-Py runs: the aspects
//     an avalanche could start on, and how far and how fast it runs (the
//     alpha angle and the energy cap), from the problem's size and type,
//     and for loose and wet problems, where they start and how they spread.
//     There's no run over general steep terrain: a route is judged only by
//     the problems the plan names.
//   - The service reads the elevations, finds where each run's avalanches
//     reach, and answers the paths as polygons, with the stretches of route
//     that cross them and the stretches on slopes of 30° or more.
//   - Here again, the rules (rules.go) turn that into findings for the
//     plan's terrain exposure. They're applied when a result is read, so
//     changing the exposure needs no new run.
//
// Elevation bands aren't used yet: the app has no treeline elevations, so a
// problem covers its aspects at every elevation.
package runout

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"math"
	"regexp"
	"slices"
	"strconv"
	"strings"
)

// ModelVersion is part of every input hash. Change it when the service's
// calculation or this package's runs change, so stored results are run again.
const ModelVersion = "flowpy-27ad81d/5"

// Aspects in compass order, as the plan's rose names them.
var Aspects = []string{"N", "NE", "E", "SE", "S", "SW", "W", "NW"}

// BufferM is how far around the route the service looks for start zones
// (DefaultModel's MarginM).
const BufferM = 1500.0

// Problem is an avalanche problem from the Plan form
// (frontend/src/api/planForm.ts, AvalancheProblem); only the fields used
// here. Cells are "aspect:band", like "NE:ALP".
type Problem struct {
	ProblemType string   `json:"problem_type"`
	Size        string   `json:"size"`
	Cells       []string `json:"cells"`
}

// Run is one Flow-Py run, as the service takes it. The release floor and
// the exponent replace the model's for this run.
type Run struct {
	ID                 string   `json:"id"`
	AlphaDeg           float64  `json:"alpha_deg"`
	MaxZDeltaM         float64  `json:"max_z_delta_m"`
	ReleaseSlopeMinDeg float64  `json:"release_slope_min_deg"`
	Exponent           float64  `json:"exponent"`
	Aspects            []string `json:"aspects"`
}

// same is whether two runs ask the service the same thing.
func (r Run) same(o Run) bool {
	return r.AlphaDeg == o.AlphaDeg && r.MaxZDeltaM == o.MaxZDeltaM && r.ReleaseSlopeMinDeg == o.ReleaseSlopeMinDeg &&
		r.Exponent == o.Exponent && slices.Equal(r.Aspects, o.Aspects)
}

// Request is what the service is asked.
type Request struct {
	// Each line's positions, [lon, lat].
	Lines   [][][2]float64 `json:"lines"`
	Runs    []Run          `json:"runs"`
	BufferM float64        `json:"buffer_m"`
	Model   Flow           `json:"model"`
	// Which of the service's rules apply. Nil is every one, as a trip's run
	// always asks, and keeps its input hash as it was before filters.
	Filters *Filters `json:"filters,omitempty"`
	// com1DFA's own settings, only for the com1DFA engine. Nil leaves it
	// out, as every other request does, so their input hashes don't change.
	DFA *DFA `json:"dfa,omitempty"`
}

// Filters turn the services' rules on and off (flowpy-service/app/pipeline.py,
// copied in avaframework-service/). Vertex sends them; a trip's run leaves
// them out, which is every rule on.
type Filters struct {
	// Release cells only on the runs' aspects; off, any aspect releases.
	Aspects bool `json:"aspects"`
	// One run per run sent; off, the service merges them into one, with
	// every aspect and the settings that give the largest paths.
	MultiRun bool `json:"multi_run"`
	// Rule 1: only release cells whose path can reach the track.
	ReachRelease bool `json:"reach_release"`
	// Rule 2: only the cells with the energy to go on to the track.
	ReachOnward bool `json:"reach_onward"`
	// Rule 3: only the paths that touch the track.
	ReachTrack bool `json:"reach_track"`
}

// AllFilters is every rule on: what a request with no filters gets.
var AllFilters = Filters{Aspects: true, MultiRun: true, ReachRelease: true, ReachOnward: true, ReachTrack: true}

// Plan is the request a route and a plan's problems make. Which problems
// each run stands for is worked out from the runs themselves (MatchRuns).
type Plan struct {
	Request Request
}

// Hash is the input hash: the same request always hashes the same.
func (p Plan) Hash() string {
	b, err := json.Marshal(p.Request)
	if err != nil {
		// Unreachable: Request has only plain fields.
		panic(err)
	}
	sum := sha256.Sum256(append([]byte(ModelVersion+"\n"), b...))
	return hex.EncodeToString(sum[:])
}

// NewPlan makes the runs for a route's lines and a plan's problems, under
// a model: one per distinct problem. A problem counts once it has a type and
// at least one cell, as the Plan form counts it. Problems that make the same
// run (the same aspects and settings) share it. A plan with
// no counted problem has no runs, and nothing to send the service.
func NewPlan(lines [][][2]float64, problems []Problem, m Model) Plan {
	plan := Plan{Request: Request{Lines: lines, Runs: []Run{}, BufferM: m.MarginM, Model: m.Flow}}
	for _, p := range problems {
		aspects, counted := countedAspects(p)
		if !counted {
			continue
		}
		run := m.RunFor(p)
		run.Aspects = aspects
		if slices.ContainsFunc(plan.Request.Runs, run.same) {
			continue
		}
		run.ID = "p" + strconv.Itoa(len(plan.Request.Runs)+1)
		plan.Request.Runs = append(plan.Request.Runs, run)
	}
	return plan
}

// Counts is whether a problem makes a run: it has a type and at least one
// aspect.
func Counts(p Problem) bool {
	_, ok := countedAspects(p)
	return ok
}

// countedAspects are a problem's aspects, and whether it counts: it has a
// type and at least one cell, as the Plan form counts it.
func countedAspects(p Problem) ([]string, bool) {
	aspects := problemAspects(p)
	return aspects, strings.TrimSpace(p.ProblemType) != "" && len(aspects) > 0
}

// problemAspects are the aspects of a problem's cells, in compass order.
// Bands are dropped (see the package comment).
func problemAspects(p Problem) []string {
	var out []string
	for _, a := range Aspects {
		for _, c := range p.Cells {
			if aspect, _, _ := strings.Cut(c, ":"); aspect == a {
				out = append(out, a)
				break
			}
		}
	}
	return out
}

var sizeNumber = regexp.MustCompile(`\d+(?:\.\d+)?`)

// SizeClass is the size class, 1 to 5, whose settings a problem runs
// with: the largest destructive size its size field names, rounded up
// ("D1.5" is 2, "D2-D3" is 3), or 2 when it names none. A persistent or deep
// persistent slab runs one class larger (up to 5): a buried weak layer
// gives way over a wider area than the surface suggests, so its avalanches
// run farther than others of their size. The type and size are free text.
func SizeClass(p Problem) int {
	class := int(math.Ceil(MaxSize(p.Size)))
	if class == 0 {
		class = 2
	}
	if strings.Contains(strings.ToLower(p.ProblemType), "persistent") {
		class++
	}
	return min(class, 5)
}

// MaxSize is the largest destructive size a size field names, 1 to 5, or 0
// when it names none: "D1.5–2" is 2, "D2-D3" is 3.
func MaxSize(s string) float64 {
	best := 0.0
	for _, m := range sizeNumber.FindAllString(s, -1) {
		v, err := strconv.ParseFloat(m, 64)
		if err == nil && v >= 1 && v <= 5 {
			best = math.Max(best, v)
		}
	}
	return best
}

// RouteLines reads a stored route's LineString positions, [lon, lat], in
// file order. Elevations are dropped: the service reads the ground.
func RouteLines(geojson json.RawMessage) [][][2]float64 {
	var fc struct {
		Features []struct {
			Geometry struct {
				Type        string          `json:"type"`
				Coordinates json.RawMessage `json:"coordinates"`
			} `json:"geometry"`
		} `json:"features"`
	}
	if err := json.Unmarshal(geojson, &fc); err != nil {
		return nil
	}
	var lines [][][2]float64
	for _, f := range fc.Features {
		var coords [][]float64
		if f.Geometry.Type != "LineString" || json.Unmarshal(f.Geometry.Coordinates, &coords) != nil {
			continue
		}
		var line [][2]float64
		for _, c := range coords {
			if len(c) >= 2 {
				line = append(line, [2]float64{c[0], c[1]})
			}
		}
		if len(line) >= 2 {
			lines = append(lines, line)
		}
	}
	return lines
}
