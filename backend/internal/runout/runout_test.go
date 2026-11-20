package runout

import (
	"encoding/json"
	"slices"
	"testing"
)

var line = [][][2]float64{{{-107.02, 38.86}, {-107.03, 38.87}}}

func TestAlphaAndSize(t *testing.T) {
	for _, c := range []struct {
		p    Problem
		want float64
	}{
		{Problem{ProblemType: "Persistent slab", Size: "D2"}, AlphaLong},
		{Problem{ProblemType: "Deep persistent slab", Size: ""}, AlphaLong},
		{Problem{ProblemType: "Wind slab", Size: "D1.5"}, AlphaShort},
		{Problem{ProblemType: "Storm slab", Size: "D1.5–2"}, AlphaShort},
		{Problem{ProblemType: "Storm slab", Size: "D2-D3"}, AlphaLong},
		{Problem{ProblemType: "Wet slab", Size: "large, D3"}, AlphaLong},
		{Problem{ProblemType: "Glide", Size: "size 12"}, AlphaShort},
	} {
		if got := Alpha(c.p); got != c.want {
			t.Errorf("Alpha(%+v) = %v, want %v", c.p, got, c.want)
		}
	}
}

func TestNewPlanRuns(t *testing.T) {
	problems := []Problem{
		// Bands are dropped: NE above and near treeline is NE.
		{ProblemType: "Wind slab", Size: "D1.5", Cells: []string{"NE:ALP", "E:ALP", "NE:NTL"}},
		{ProblemType: "Persistent slab", Size: "D2", Cells: []string{"N:NTL", "NE:NTL", "N:BTL"}},
		// Not counted: no type, or no cells.
		{ProblemType: "", Cells: []string{"S:ALP"}},
		{ProblemType: "Storm slab"},
		// The same run as the wind slab: shares it.
		{ProblemType: "Storm slab", Size: "D1", Cells: []string{"E:BTL", "NE:BTL"}},
		// All aspects at 23°: the terrain run's.
		{ProblemType: "Dry loose", Cells: cellsAll()},
	}
	p := NewPlan(line, problems, DefaultModel)
	want := []Run{
		{ID: TerrainRunID, AlphaDeg: AlphaShort, Aspects: Aspects},
		{ID: "p1", AlphaDeg: AlphaShort, Aspects: []string{"NE", "E"}},
		{ID: "p2", AlphaDeg: AlphaLong, Aspects: []string{"N", "NE"}},
	}
	if len(p.Request.Runs) != len(want) {
		t.Fatalf("runs %+v", p.Request.Runs)
	}
	for i, r := range want {
		got := p.Request.Runs[i]
		if got.ID != r.ID || got.AlphaDeg != r.AlphaDeg || !slices.Equal(got.Aspects, r.Aspects) {
			t.Errorf("run %d = %+v, want %+v", i, got, r)
		}
	}
	if p.Request.BufferM != BufferM {
		t.Errorf("buffer %v", p.Request.BufferM)
	}

	res := Result{Runs: []RunResult{
		{ID: TerrainRunID, AlphaDeg: AlphaShort, Aspects: Aspects},
		{ID: "p1", AlphaDeg: AlphaShort, Aspects: []string{"NE", "E"}},
		{ID: "p2", AlphaDeg: AlphaLong, Aspects: []string{"N", "NE"}},
	}}
	byRun := MatchRuns(res, problems, DefaultModel)
	if !slices.Equal(byRun[TerrainRunID], []int{5}) || !slices.Equal(byRun["p1"], []int{0, 4}) || !slices.Equal(byRun["p2"], []int{1}) {
		t.Errorf("MatchRuns = %v", byRun)
	}
}

func cellsAll() []string {
	var out []string
	for _, a := range Aspects {
		out = append(out, a+":ALP")
	}
	return out
}

func TestHash(t *testing.T) {
	a := NewPlan(line, []Problem{{ProblemType: "Wind slab", Cells: []string{"NE:ALP"}}}, DefaultModel)
	// Text the runs don't use doesn't change the hash.
	b := NewPlan(line, []Problem{{ProblemType: "wind slab", Size: "D1", Cells: []string{"NE:NTL"}}}, DefaultModel)
	c := NewPlan(line, []Problem{{ProblemType: "Wind slab", Cells: []string{"N:ALP"}}}, DefaultModel)
	if a.Hash() != b.Hash() {
		t.Error("the same runs should hash the same")
	}
	if a.Hash() == c.Hash() || len(a.Hash()) != 64 {
		t.Error("other aspects should hash differently")
	}
}

func TestRouteLines(t *testing.T) {
	raw := json.RawMessage(`{"type":"FeatureCollection","features":[
		{"type":"Feature","geometry":{"type":"Point","coordinates":[-105.86,39.77,3420.5]}},
		{"type":"Feature","geometry":{"type":"LineString","coordinates":[[-105.85,39.76,3164],[-105.86,39.77,3420.5]]}},
		{"type":"Feature","geometry":{"type":"LineString","coordinates":[[-105.85,39.76]]}}]}`)
	got := RouteLines(raw)
	if len(got) != 1 || got[0][1] != [2]float64{-105.86, 39.77} {
		t.Fatalf("got %v", got)
	}
}

// A result with one steep pitch on each kind of slope, and a path from
// each run crossing the route.
func sampleResult() Result {
	return Result{
		Steep: []Steep{
			{FromM: 100, ToM: 150, MaxSlopeDeg: 32, Aspects: []string{"S"}},  // moderate, off the problems
			{FromM: 300, ToM: 350, MaxSlopeDeg: 38, Aspects: []string{"SW"}}, // steep, off the problems
			{FromM: 500, ToM: 520, MaxSlopeDeg: 31, Aspects: []string{"NE"}}, // on the wind slab's aspects
		},
		Runs: []RunResult{
			{ID: TerrainRunID, AlphaDeg: AlphaShort, Aspects: Aspects, Paths: []Path{
				{ID: "terrain-1", Crossings: []Stretch{{FromM: 200, ToM: 260}}},
				{ID: "terrain-2"}, // near the route, but doesn't cross it
			}},
			{ID: "p1", AlphaDeg: AlphaShort, Aspects: []string{"NE", "E"}, Paths: []Path{
				{ID: "p1-1", Crossings: []Stretch{{FromM: 480, ToM: 540}, {FromM: 600, ToM: 610}}},
			}},
		},
	}
}

var windSlab = []Problem{{ProblemType: "Wind slab", Size: "D1.5", Cells: []string{"NE:ALP", "E:ALP"}}}

type brief struct {
	kind, severity, reason string
	from                   float64
}

func briefs(fs []Finding) []brief {
	out := []brief{}
	for _, f := range fs {
		out = append(out, brief{f.Kind, f.Severity, f.Reason, f.FromM})
	}
	return out
}

func TestFindingsByExposure(t *testing.T) {
	res := sampleResult()
	for _, c := range []struct {
		exposure string
		want     []brief
	}{
		{"avoid", []brief{
			{KindSteepSlope, SeverityFlag, ReasonAvalancheTerrain, 100},
			{KindRunoutPath, SeverityFlag, ReasonTerrainPath, 200},
			{KindSteepSlope, SeverityFlag, ReasonAvalancheTerrain, 300},
			{KindRunoutPath, SeverityFlag, ReasonProblemPath, 480},
			{KindSteepSlope, SeverityFlag, ReasonProblemAspect, 500},
			{KindRunoutPath, SeverityFlag, ReasonProblemPath, 600},
		}},
		// No exposure picked: judged as avoid.
		{"", nil},
		{"limited", []brief{
			{KindSteepSlope, SeverityFlag, ReasonSteep35, 300},
			{KindRunoutPath, SeverityFlag, ReasonProblemPath, 480},
			{KindSteepSlope, SeverityFlag, ReasonProblemAspect, 500},
			{KindRunoutPath, SeverityFlag, ReasonProblemPath, 600},
		}},
		{"committing", []brief{
			{KindRunoutPath, SeverityWarn, ReasonProblemPath, 480},
			{KindSteepSlope, SeverityWarn, ReasonProblemAspect, 500},
			{KindRunoutPath, SeverityWarn, ReasonProblemPath, 600},
		}},
	} {
		want := c.want
		if c.exposure == "" {
			want = briefs(Findings(res, ExposureAvoid, windSlab, DefaultModel))
		}
		got := briefs(Findings(res, RulesFor(c.exposure), windSlab, DefaultModel))
		if !slices.Equal(got, want) {
			t.Errorf("%q:\n got %v\nwant %v", c.exposure, got, want)
		}
	}
}

func TestFindingsNameTheProblems(t *testing.T) {
	fs := Findings(sampleResult(), ExposureLimited, windSlab, DefaultModel)
	for _, f := range fs {
		if f.Reason == ReasonSteep35 && len(f.Problems) != 0 {
			t.Errorf("an off-aspect pitch names no problem: %+v", f)
		}
		if (f.Reason == ReasonProblemAspect || f.Reason == ReasonProblemPath) && !slices.Equal(f.Problems, []int{0}) {
			t.Errorf("want the wind slab: %+v", f)
		}
	}
}

// After the wind slab is removed from the plan, its stored run no longer
// counts, and its aspect no longer flags.
func TestFindingsWithoutTheProblem(t *testing.T) {
	got := briefs(Findings(sampleResult(), ExposureLimited, nil, DefaultModel))
	want := []brief{{KindSteepSlope, SeverityFlag, ReasonSteep35, 300}}
	if !slices.Equal(got, want) {
		t.Errorf("got %v, want %v", got, want)
	}
}

// A problem on every aspect at 23° shares the terrain run, so the terrain
// run's paths are its paths, under every exposure.
func TestFindingsForAProblemOnTheTerrainRun(t *testing.T) {
	everywhere := []Problem{{ProblemType: "Dry loose", Size: "D1", Cells: cellsAll()}}
	for _, rules := range []string{ExposureLimited, ExposureCommitting} {
		var paths []Finding
		for _, f := range Findings(sampleResult(), rules, everywhere, DefaultModel) {
			if f.Kind == KindRunoutPath {
				paths = append(paths, f)
			}
		}
		if len(paths) != 1 || paths[0].PathID != "terrain-1" || paths[0].Reason != ReasonProblemPath || !slices.Equal(paths[0].Problems, []int{0}) {
			t.Errorf("%s: got %+v", rules, paths)
		}
	}
}

func TestModel(t *testing.T) {
	if err := DefaultModel.Check(); err != nil {
		t.Fatalf("DefaultModel: %v", err)
	}
	bad := DefaultModel
	bad.ReleaseSlopeMinDeg = 61
	if bad.Check() == nil {
		t.Error("a release minimum over the range passed")
	}
	bad = DefaultModel
	bad.ReleaseSlopeMinDeg, bad.ReleaseSlopeMaxDeg = 45, 40
	if bad.Check() == nil {
		t.Error("a release minimum above the maximum passed")
	}

	// A tuned model changes the runs, what the service is sent, and so the
	// hash, and MatchRuns matches by the tuned alpha.
	line := [][][2]float64{{{-107, 38.9}, {-107.01, 38.9}}}
	problems := []Problem{{ProblemType: "Wind slab", Size: "D1", Cells: []string{"NE:ALP"}}}
	tuned := DefaultModel
	tuned.AlphaShortDeg, tuned.MaxZDeltaM, tuned.MarginM = 27, 15, 1000
	p := NewPlan(line, problems, tuned)
	if p.Request.Runs[1].AlphaDeg != 27 || p.Request.Model.MaxZDeltaM != 15 || p.Request.BufferM != 1000 {
		t.Errorf("tuned plan = %+v", p.Request)
	}
	if p.Hash() == NewPlan(line, problems, DefaultModel).Hash() {
		t.Error("a tuned model hashed the same as the default")
	}
	res := Result{Runs: []RunResult{{ID: "p1", AlphaDeg: 27, Aspects: []string{"NE"}}}}
	if got := MatchRuns(res, problems, tuned)["p1"]; len(got) != 1 {
		t.Errorf("MatchRuns under the tuned model = %v", got)
	}
	if got := MatchRuns(res, problems, DefaultModel)["p1"]; len(got) != 0 {
		t.Errorf("MatchRuns under the default model = %v", got)
	}
}
