// Package plancheck is the Plan check (docs/plan-check.md): a light check at
// sign-off that the group actually planned. Rules in plain code find empty
// required fields and plain conflicts with the day's rating (rules.go); a
// Clef decision model reads whether the free text means something
// (clef.go). It never says a plan is good: a finding says what to look at
// again, and no findings means only that nothing was found missing.
package plancheck

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"coldsmokelabs/internal/upstream"
	"coldsmokelabs/internal/workersai"
)

// Levels of a finding.
const (
	// Missing: a required field is empty.
	Missing = "missing"
	// Weak: the model reads the text as filler, off topic, or generic.
	Weak = "weak"
	// Conflict: the plan disagrees with itself or with the day's rating.
	Conflict = "conflict"
)

type Finding struct {
	Code string `json:"code"`
	// Field is the Plan form's field the finding is about, for the screen to
	// link to.
	Field   string `json:"field"`
	Level   string `json:"level"`
	Message string `json:"message"`
}

// Skip is a rule that couldn't run, and why, so a missing check never reads
// as a clean one.
type Skip struct {
	Code   string `json:"code"`
	Reason string `json:"reason"`
}

type Result struct {
	// Passed: no findings. For the gate on the path check and Buddy Check,
	// not for the screen, which shows the findings or "nothing missing."
	Passed   bool      `json:"passed"`
	Findings []Finding `json:"findings"`
	Skipped  []Skip    `json:"skipped"`
	// TextChecked: the model read the free text. False with TextSkipped's
	// reason when it couldn't (no token, an error, the budget spent).
	TextChecked bool   `json:"text_checked"`
	TextSkipped string `json:"text_skipped,omitempty"`
	Model       string `json:"model,omitempty"`
	// Scores are the model's raw answers: each question's probability of
	// "yes," by question id, before the thresholds. Empty when the text
	// check didn't run. For tuning and for seeing why a finding fired.
	Scores map[string]float64 `json:"scores"`
	// Thresholds are the cut-offs the scores were compared with.
	Thresholds *Thresholds `json:"thresholds,omitempty"`
	CheckedAt  string      `json:"checked_at"`
}

// Problem is one avalanche problem on the Plan form.
type Problem struct {
	ProblemType       string   `json:"problem_type"`
	Size              string   `json:"size"`
	Cells             []string `json:"cells"`
	TerrainFeatures   string   `json:"terrain_features"`
	DangerTrendTiming string   `json:"danger_trend_timing"`
}

// Form is the part of the Plan draft (plans.draft, the browser's
// PlanningForm) the check reads. Fields of the wrong shape read as empty.
type Form struct {
	Group []struct {
		Name string `json:"name"`
	} `json:"group"`
	WeatherFactors      string            `json:"weather_factors"`
	ForecastDanger      *int              `json:"forecast_danger"`
	AvalancheProblems   []Problem         `json:"avalanche_problems"`
	AdvisoryKeyMessage  string            `json:"advisory_key_message"`
	TerrainExposure     string            `json:"terrain_exposure"`
	AvoidAreas          string            `json:"avoid_areas"`
	AvoidMapAreas       []json.RawMessage `json:"avoid_map_areas"`
	Route               string            `json:"route"`
	AlternativeRoute    string            `json:"alternative_route"`
	TurnaroundPoint     string            `json:"turnaround_point"`
	TurnaroundTime      string            `json:"turnaround_time"`
	ItinerarySharedWith string            `json:"itinerary_shared_with"`
	ConfidenceStatement string            `json:"confidence_statement"`
}

// ParseForm reads a stored draft. encoding/json skips a field of the wrong
// shape and reads the rest, so such a field reads as empty; a draft that
// isn't an object reads as an empty form.
func ParseForm(raw json.RawMessage) Form {
	var f Form
	_ = json.Unmarshal(raw, &f)
	return f
}

// Trip is what the check knows about the trip besides its plan.
type Trip struct {
	// Place is the state's name, or the planner's own place for "Other".
	Place  string
	Center string
	// Date is the trip's day, "2006-01-02", or "" without one.
	Date            string
	HasPlannedRoute bool
}

// Input is everything one check reads.
type Input struct {
	Form Form
	Trip Trip
	// Rating is the day's rating for the trip, from the Avalanche.org layer
	// (RatingFrom), or nil with RatingSkipped saying why not.
	Rating        *Rating
	RatingSkipped string
}

// Check runs the rules, then (with a decider) the text questions. now is
// the check's time.
func Check(ctx context.Context, in Input, decider workersai.Decider, now time.Time) Result {
	res := Result{Findings: []Finding{}, Skipped: []Skip{}, Scores: map[string]float64{}, CheckedAt: now.UTC().Format(time.RFC3339)}
	res.Findings, res.Skipped = rules(in)
	if decider == nil {
		res.TextSkipped = "The text check isn't set up here."
	} else {
		res.Model = decider.ModelName()
		found, scores, err := askClef(ctx, in, decider, DefaultThresholds)
		switch {
		case errors.Is(err, upstream.ErrOverBudget):
			res.TextSkipped = "The text check is busy. Try again later."
		case err != nil:
			res.TextSkipped = "The text check didn't answer."
		default:
			res.TextChecked = true
			res.Findings = append(res.Findings, found...)
			res.Scores = scores
			th := DefaultThresholds
			res.Thresholds = &th
		}
	}
	res.Passed = len(res.Findings) == 0
	return res
}
