package runout

import (
	"encoding/json"
	"slices"
)

// Result is the service's answer (flowpy-service/app/runout.py), the parts
// the rules read. The rest is kept in the stored copy and passed on.
type Result struct {
	Steep []Steep     `json:"steep"`
	Runs  []RunResult `json:"runs"`
}

// Steep is a stretch of the route on slopes of 30° or more.
type Steep struct {
	FromM       float64         `json:"from_m"`
	ToM         float64         `json:"to_m"`
	MaxSlopeDeg float64         `json:"max_slope_deg"`
	Aspects     []string        `json:"aspects"`
	Geometry    json.RawMessage `json:"geometry"`
}

type RunResult struct {
	ID                 string   `json:"id"`
	AlphaDeg           float64  `json:"alpha_deg"`
	MaxZDeltaM         float64  `json:"max_z_delta_m"`
	ReleaseSlopeMinDeg float64  `json:"release_slope_min_deg"`
	Exponent           float64  `json:"exponent"`
	Aspects            []string `json:"aspects"`
	Paths              []Path   `json:"paths"`
	// The runs a merged run stands for (Filters.MultiRun off), as sent.
	MergedFrom []Run `json:"merged_from,omitempty"`
}

// asRun is what the run asked, to compare with a problem's.
func (r RunResult) asRun() Run {
	return Run{AlphaDeg: r.AlphaDeg, MaxZDeltaM: r.MaxZDeltaM, ReleaseSlopeMinDeg: r.ReleaseSlopeMinDeg, Exponent: r.Exponent, Aspects: r.Aspects}
}

// standsFor is whether the run answers a problem's run: it is that run, or
// a merged run made from it.
func (r RunResult) standsFor(want Run) bool {
	if len(r.MergedFrom) > 0 {
		return slices.ContainsFunc(r.MergedFrom, want.same)
	}
	return r.asRun().same(want)
}

// Path is an area a run's avalanches reach: one or more merged paths.
type Path struct {
	ID                 string          `json:"id"`
	MaxReleaseSlopeDeg *float64        `json:"max_release_slope_deg"`
	ReleaseAspects     []string        `json:"release_aspects"`
	AreaM2             float64         `json:"area_m2"`
	Crossings          []Stretch       `json:"crossings"`
	Geometry           json.RawMessage `json:"geometry"`
}

// Stretch is a part of the route, by distance along it.
type Stretch struct {
	FromM float64 `json:"from_m"`
	ToM   float64 `json:"to_m"`
}

// The plan's terrain exposure (TERRAIN_EXPOSURES in planForm.ts).
const (
	ExposureAvoid      = "avoid"
	ExposureLimited    = "limited"
	ExposureCommitting = "committing"
)

// RulesFor is the rules a plan's exposure is judged by. A plan with no
// exposure picked is judged as if it avoids avalanche terrain.
func RulesFor(exposure string) string {
	switch exposure {
	case ExposureLimited, ExposureCommitting:
		return exposure
	}
	return ExposureAvoid
}

// Finding kinds, severities, and reasons.
const (
	KindSteepSlope = "steep_slope"
	KindRunoutPath = "runout_path"

	// A flag is something the plan said it would stay out of; a warn is
	// something a committing plan takes on knowingly.
	SeverityFlag = "flag"
	SeverityWarn = "warn"

	// The route is on a slope of 30° or more.
	ReasonAvalancheTerrain = "avalanche_terrain"
	// ... facing an aspect one of the plan's problems is on.
	ReasonProblemAspect = "problem_aspect"
	// ... of 35° or more, whatever it faces.
	ReasonSteep35 = "steep_35"
	// The route crosses where avalanches from a problem's start zones could
	// reach.
	ReasonProblemPath = "problem_path"
)

// SteepLimit is the slope at which "some avalanche terrain" flags a pitch
// even off the problems' aspects.
const SteepLimit = 35.0

// Finding is one thing the rules found on the route.
type Finding struct {
	Kind     string  `json:"kind"`
	Severity string  `json:"severity"`
	Reason   string  `json:"reason"`
	FromM    float64 `json:"from_m"`
	ToM      float64 `json:"to_m"`
	// The plan's problems involved, as indexes into its avalanche_problems:
	// the ones on the slope's aspects, or the ones whose run found the path.
	Problems []int `json:"problems"`
	// For a steep slope.
	MaxSlopeDeg *float64 `json:"max_slope_deg,omitempty"`
	Aspects     []string `json:"aspects,omitempty"`
	// For a runout path.
	PathID string `json:"path_id,omitempty"`
}

// MatchRuns says which of the plan's problems each of a result's runs
// stands for: the problems that make a run with the same aspects and
// settings (NewPlan, under the model the result was run with). Matching by what was run, not by run id, keeps a
// stored result's paths tied to the right problems after the plan's
// problems are reordered or edited; a problem with no matching run (added
// since) has no paths yet. Every run in the result has an entry.
func MatchRuns(res Result, problems []Problem, m Model) map[string][]int {
	out := map[string][]int{}
	for _, run := range res.Runs {
		out[run.ID] = []int{}
	}
	for i, p := range problems {
		aspects, counted := countedAspects(p)
		if !counted {
			continue
		}
		want := m.RunFor(p)
		want.Aspects = aspects
		for _, run := range res.Runs {
			if run.standsFor(want) {
				out[run.ID] = append(out[run.ID], i)
				break
			}
		}
	}
	return out
}

// Findings judges a result by rules (RulesFor), with the plan's problems:
//
//   - avoid flags every steep stretch and every path the route crosses.
//   - limited flags steep stretches on a problem's aspects, steep
//     stretches of SteepLimit or more on any aspect, and the route's
//     crossings of the problems' paths. Moderate pitches off the problems'
//     aspects pass.
//   - committing looks at the same problem aspects and problem paths as
//     limited, but warns instead of flagging, and lets steep pitches off
//     the problems' aspects pass.
func Findings(res Result, rules string, problems []Problem, m Model) []Finding {
	severity := SeverityFlag
	if rules == ExposureCommitting {
		severity = SeverityWarn
	}
	out := []Finding{}

	for _, st := range res.Steep {
		onProblems := problemsFacing(problems, st.Aspects)
		f := Finding{Kind: KindSteepSlope, Severity: severity, FromM: st.FromM, ToM: st.ToM,
			Problems: onProblems, MaxSlopeDeg: &st.MaxSlopeDeg, Aspects: st.Aspects}
		switch {
		case len(onProblems) > 0:
			f.Reason = ReasonProblemAspect
		case rules == ExposureAvoid:
			f.Reason = ReasonAvalancheTerrain
		case rules == ExposureLimited && st.MaxSlopeDeg >= SteepLimit:
			f.Reason = ReasonSteep35
		default:
			continue
		}
		out = append(out, f)
	}

	byRun := MatchRuns(res, problems, m)
	for _, run := range res.Runs {
		ids := byRun[run.ID]
		// A run no current problem matches is a problem's run since
		// removed or changed: it no longer counts.
		if len(ids) == 0 {
			continue
		}
		for _, p := range run.Paths {
			for _, c := range p.Crossings {
				out = append(out, Finding{Kind: KindRunoutPath, Severity: severity, Reason: ReasonProblemPath,
					FromM: c.FromM, ToM: c.ToM, Problems: slices.Clone(ids), PathID: p.ID})
			}
		}
	}

	slices.SortStableFunc(out, func(a, b Finding) int {
		switch {
		case a.FromM < b.FromM:
			return -1
		case a.FromM > b.FromM:
			return 1
		}
		return 0
	})
	return out
}

// problemsFacing is the plan's counted problems on one of these aspects.
func problemsFacing(problems []Problem, aspects []string) []int {
	out := []int{}
	for i, p := range problems {
		pa, counted := countedAspects(p)
		if !counted {
			continue
		}
		for _, a := range pa {
			if slices.Contains(aspects, a) {
				out = append(out, i)
				break
			}
		}
	}
	return out
}
