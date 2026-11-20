// Package runout finds the avalanche paths that reach a planned route, with
// the Flow-Py service (flowpy-service/), and judges the route against the
// plan's terrain exposure.
//
// The work is split in three:
//
//   - Here, the plan's avalanche problems become Flow-Py runs: the aspects
//     an avalanche could start on and how far it runs (the alpha angle).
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
const ModelVersion = "flowpy-27ad81d/3"

// Aspects in compass order, as the plan's rose names them.
var Aspects = []string{"N", "NE", "E", "SE", "S", "SW", "W", "NW"}

// The alpha angles: how far below its start an avalanche can run, as the
// angle from the top of the start to the end of the runout. Lower runs
// farther. 20° is for the wide-running ones (persistent and deep persistent
// slabs, and anything size 3 or larger); 23° for the rest, and for the
// general terrain run.
const (
	AlphaLong  = 20.0
	AlphaShort = 23.0
)

// BufferM is how far around the route the service looks for start zones
// (DefaultModel's MarginM).
const BufferM = 1500.0

// TerrainRunID names the run over all steep terrain, whatever the problems.
const TerrainRunID = "terrain"

// Problem is an avalanche problem from the Plan form
// (frontend/src/api/planForm.ts, AvalancheProblem); only the fields used
// here. Cells are "aspect:band", like "NE:ALP".
type Problem struct {
	ProblemType string   `json:"problem_type"`
	Size        string   `json:"size"`
	Cells       []string `json:"cells"`
}

// Run is one Flow-Py run, as the service takes it.
type Run struct {
	ID       string   `json:"id"`
	AlphaDeg float64  `json:"alpha_deg"`
	Aspects  []string `json:"aspects"`
}

// Request is what the service is asked.
type Request struct {
	// Each line's positions, [lon, lat].
	Lines   [][][2]float64 `json:"lines"`
	Runs    []Run          `json:"runs"`
	BufferM float64        `json:"buffer_m"`
	Model   Flow           `json:"model"`
}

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
// a model: the terrain run, then one per distinct problem. A problem counts
// once it has a type and at least one cell, as the Plan form counts it.
// Problems that make the same run share it; one that makes the terrain
// run's (all aspects at the short alpha) shares that.
func NewPlan(lines [][][2]float64, problems []Problem, m Model) Plan {
	terrain := Run{ID: TerrainRunID, AlphaDeg: m.AlphaShortDeg, Aspects: slices.Clone(Aspects)}
	plan := Plan{Request: Request{Lines: lines, Runs: []Run{terrain}, BufferM: m.MarginM, Model: m.Flow}}
	for _, p := range problems {
		aspects, counted := countedAspects(p)
		if !counted {
			continue
		}
		run := Run{AlphaDeg: m.Alpha(p), Aspects: aspects}
		if slices.ContainsFunc(plan.Request.Runs, func(r Run) bool {
			return r.AlphaDeg == run.AlphaDeg && slices.Equal(r.Aspects, run.Aspects)
		}) {
			continue
		}
		run.ID = "p" + strconv.Itoa(len(plan.Request.Runs))
		plan.Request.Runs = append(plan.Request.Runs, run)
	}
	return plan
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

// Alpha is a problem's alpha angle under DefaultModel: AlphaLong for a
// persistent or deep persistent slab, or for any problem whose size reaches
// 3 ("D2-D3", "D3"), AlphaShort otherwise. The type and size are free text.
func Alpha(p Problem) float64 { return DefaultModel.Alpha(p) }

// longRunning is a problem that gets the long alpha: a persistent or deep
// persistent slab, or anything size 3 or larger.
func longRunning(p Problem) bool {
	return strings.Contains(strings.ToLower(p.ProblemType), "persistent") || MaxSize(p.Size) >= 3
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
