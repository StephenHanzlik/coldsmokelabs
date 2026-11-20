package runout

import (
	"encoding/json"
	"slices"
	"testing"
)

var line = [][][2]float64{{{-107.02, 38.86}, {-107.03, 38.87}}}

func TestSizeClass(t *testing.T) {
	for _, c := range []struct {
		p    Problem
		want int
	}{
		{Problem{ProblemType: "Wind slab", Size: "D1"}, 1},
		// Half sizes round up.
		{Problem{ProblemType: "Wind slab", Size: "D1.5"}, 2},
		{Problem{ProblemType: "Storm slab", Size: "D1.5–2"}, 2},
		{Problem{ProblemType: "Storm slab", Size: "D2-D3"}, 3},
		{Problem{ProblemType: "Wet slab", Size: "large, D3"}, 3},
		// No size named: D2.
		{Problem{ProblemType: "Glide", Size: "size 12"}, 2},
		// A persistent slab runs one class larger, up to D5.
		{Problem{ProblemType: "Persistent slab", Size: "D2"}, 3},
		{Problem{ProblemType: "Deep persistent slab", Size: ""}, 3},
		{Problem{ProblemType: "Deep persistent slab", Size: "D4.5"}, 5},
	} {
		if got := SizeClass(c.p); got != c.want {
			t.Errorf("SizeClass(%+v) = %v, want %v", c.p, got, c.want)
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
		// The same run as the wind slab (D2, NE and E): shares it.
		{ProblemType: "Storm slab", Size: "D2", Cells: []string{"E:BTL", "NE:BTL"}},
		// The same aspects as the wind slab, but smaller: a run of its own.
		{ProblemType: "Storm slab", Size: "D1", Cells: []string{"E:BTL", "NE:BTL"}},
	}
	p := NewPlan(line, problems, DefaultModel)
	run := func(id string, alpha, z float64, aspects ...string) Run {
		return Run{ID: id, AlphaDeg: alpha, MaxZDeltaM: z, ReleaseSlopeMinDeg: 30, Exponent: 8, Aspects: aspects}
	}
	want := []Run{
		run("p1", 27, 18, "NE", "E"),
		run("p2", 23, 50, "N", "NE"),
		run("p3", 30, 10, "NE", "E"),
	}
	if len(p.Request.Runs) != len(want) {
		t.Fatalf("runs %+v", p.Request.Runs)
	}
	for i, r := range want {
		if got := p.Request.Runs[i]; !got.same(r) || got.ID != r.ID {
			t.Errorf("run %d = %+v, want %+v", i, got, r)
		}
	}
	if p.Request.BufferM != BufferM {
		t.Errorf("buffer %v", p.Request.BufferM)
	}

	var res Result
	for _, r := range want {
		res.Runs = append(res.Runs, RunResult{ID: r.ID, AlphaDeg: r.AlphaDeg, MaxZDeltaM: r.MaxZDeltaM,
			ReleaseSlopeMinDeg: r.ReleaseSlopeMinDeg, Exponent: r.Exponent, Aspects: r.Aspects})
	}
	byRun := MatchRuns(res, problems, DefaultModel)
	if !slices.Equal(byRun["p1"], []int{0, 4}) || !slices.Equal(byRun["p2"], []int{1}) || !slices.Equal(byRun["p3"], []int{5}) {
		t.Errorf("MatchRuns = %v", byRun)
	}

	// No counted problem: nothing to run.
	if runs := NewPlan(line, problems[2:4], DefaultModel).Request.Runs; len(runs) != 0 {
		t.Errorf("runs with no problem: %+v", runs)
	}
}

func cellsAll() []string {
	var out []string
	for _, a := range Aspects {
		out = append(out, a+":ALP")
	}
	return out
}

// A loose problem starts on steeper slopes, and a wet one spreads less;
// wet loose does both. Other types keep the model's own settings.
func TestLooseAndWet(t *testing.T) {
	for _, c := range []struct {
		typ       string
		floor, ex float64
	}{
		{"Dry loose", 35, 8},
		{"Wet loose", 35, 12},
		{"Wet slab", 30, 12},
		{"Wind slab", 30, 8},
		{"Persistent slab", 30, 8},
	} {
		r := DefaultModel.RunFor(Problem{ProblemType: c.typ, Size: "D2"})
		if r.ReleaseSlopeMinDeg != c.floor || r.Exponent != c.ex {
			t.Errorf("%s: floor %v exponent %v, want %v and %v", c.typ, r.ReleaseSlopeMinDeg, r.Exponent, c.floor, c.ex)
		}
	}

	// The same size and aspects but another type: a run of its own, and
	// each run matches only its own problem.
	problems := []Problem{
		{ProblemType: "Storm slab", Size: "D2", Cells: []string{"N:ALP"}},
		{ProblemType: "Dry loose", Size: "D2", Cells: []string{"N:ALP"}},
		{ProblemType: "Wet slab", Size: "D2", Cells: []string{"N:ALP"}},
	}
	p := NewPlan(line, problems, DefaultModel)
	if len(p.Request.Runs) != 3 {
		t.Fatalf("runs %+v", p.Request.Runs)
	}
	var res Result
	for _, r := range p.Request.Runs {
		res.Runs = append(res.Runs, RunResult{ID: r.ID, AlphaDeg: r.AlphaDeg, MaxZDeltaM: r.MaxZDeltaM,
			ReleaseSlopeMinDeg: r.ReleaseSlopeMinDeg, Exponent: r.Exponent, Aspects: r.Aspects})
	}
	byRun := MatchRuns(res, problems, DefaultModel)
	for i, r := range p.Request.Runs {
		if !slices.Equal(byRun[r.ID], []int{i}) {
			t.Errorf("MatchRuns = %v", byRun)
		}
	}

	bad := DefaultModel
	bad.LooseReleaseSlopeMinDeg = 60
	if bad.Check() == nil {
		t.Error("a loose release floor at the maximum passed")
	}
}

func TestHash(t *testing.T) {
	a := NewPlan(line, []Problem{{ProblemType: "Wind slab", Cells: []string{"NE:ALP"}}}, DefaultModel)
	// Text the runs don't use doesn't change the hash.
	b := NewPlan(line, []Problem{{ProblemType: "wind slab", Size: "D2", Cells: []string{"NE:NTL"}}}, DefaultModel)
	c := NewPlan(line, []Problem{{ProblemType: "Wind slab", Cells: []string{"N:ALP"}}}, DefaultModel)
	if a.Hash() != b.Hash() {
		t.Error("the same runs should hash the same")
	}
	if a.Hash() == c.Hash() || len(a.Hash()) != 64 {
		t.Error("other aspects should hash differently")
	}
	d := NewPlan(line, []Problem{{ProblemType: "Wind slab", Size: "D3", Cells: []string{"NE:ALP"}}}, DefaultModel)
	if a.Hash() == d.Hash() {
		t.Error("another size should hash differently")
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
// the wind slab's run crossing the route.
func sampleResult() Result {
	return Result{
		Steep: []Steep{
			{FromM: 100, ToM: 150, MaxSlopeDeg: 32, Aspects: []string{"S"}},  // moderate, off the problems
			{FromM: 300, ToM: 350, MaxSlopeDeg: 38, Aspects: []string{"SW"}}, // steep, off the problems
			{FromM: 500, ToM: 520, MaxSlopeDeg: 31, Aspects: []string{"NE"}}, // on the wind slab's aspects
		},
		Runs: []RunResult{
			{ID: "p1", AlphaDeg: 27, MaxZDeltaM: 18, ReleaseSlopeMinDeg: 30, Exponent: 8, Aspects: []string{"NE", "E"}, Paths: []Path{
				{ID: "p1-1", Crossings: []Stretch{{FromM: 480, ToM: 540}, {FromM: 600, ToM: 610}}},
				{ID: "p1-2"}, // near the route, but doesn't cross it
			}},
			// A run from a problem since removed from the plan.
			{ID: "p2", AlphaDeg: 23, MaxZDeltaM: 50, ReleaseSlopeMinDeg: 30, Exponent: 8, Aspects: []string{"N"}, Paths: []Path{
				{ID: "p2-1", Crossings: []Stretch{{FromM: 200, ToM: 260}}},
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

	bad = DefaultModel
	bad.MaxZDeltaD4M = 0
	if bad.Check() == nil {
		t.Error("a D4 energy cap under the range passed")
	}

	// A tuned model changes the runs, what the service is sent, and so the
	// hash, and MatchRuns matches by the tuned alpha and energy cap.
	line := [][][2]float64{{{-107, 38.9}, {-107.01, 38.9}}}
	problems := []Problem{{ProblemType: "Wind slab", Size: "D1", Cells: []string{"NE:ALP"}}}
	tuned := DefaultModel
	tuned.AlphaD1Deg, tuned.MaxZDeltaD1M, tuned.MarginM = 27, 15, 1000
	// Another size's settings don't touch a D1 run.
	tuned.AlphaD3Deg = 15
	p := NewPlan(line, problems, tuned)
	if r := p.Request.Runs[0]; r.AlphaDeg != 27 || r.MaxZDeltaM != 15 || p.Request.BufferM != 1000 {
		t.Errorf("tuned plan = %+v", p.Request)
	}
	if p.Hash() == NewPlan(line, problems, DefaultModel).Hash() {
		t.Error("a tuned model hashed the same as the default")
	}
	res := Result{Runs: []RunResult{{ID: "p1", AlphaDeg: 27, MaxZDeltaM: 15, ReleaseSlopeMinDeg: 30, Exponent: 8, Aspects: []string{"NE"}}}}
	if got := MatchRuns(res, problems, tuned)["p1"]; len(got) != 1 {
		t.Errorf("MatchRuns under the tuned model = %v", got)
	}
	if got := MatchRuns(res, problems, DefaultModel)["p1"]; len(got) != 0 {
		t.Errorf("MatchRuns under the default model = %v", got)
	}
}
