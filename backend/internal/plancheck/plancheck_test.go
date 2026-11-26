package plancheck

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"testing"
	"time"

	"coldsmokelabs/internal/upstream"
	"coldsmokelabs/internal/workersai"
)

// complete is a plan with every required field filled.
const complete = `{
  "group": [{"name": "Sam"}, {"name": "Ana"}],
  "weather_factors": "15 cm new on Tuesday with strong west wind; clearing and cold today.",
  "forecast_danger": 2,
  "avalanche_problems": [{"problem_type": "Wind slab", "size": "D1.5", "cells": ["NE:ALP", "E:ALP"]}],
  "advisory_key_message": "Wind slabs on lee slopes near and above treeline; otherwise generally stable.",
  "terrain_exposure": "limited",
  "avoid_areas": "The wind-loaded bowl under the north ridge.",
  "route": "Skin the summer trail to the bench, then the east ridge.",
  "alternative_route": "Laps in the trees below the bench.",
  "turnaround_time": "12:30",
  "itinerary_shared_with": "Jo, back by 4 p.m.",
  "confidence_statement": "Two of us know this ridge well; we stay off the loaded NE bowl today."
}`

func codes(fs []Finding) string {
	var out []string
	for _, f := range fs {
		out = append(out, f.Code)
	}
	return strings.Join(out, ",")
}

var noon = time.Date(2026, 11, 22, 19, 0, 0, 0, time.UTC)

func TestRulesComplete(t *testing.T) {
	res := Check(context.Background(), Input{Form: ParseForm(json.RawMessage(complete)), RatingSkipped: "none"}, nil, noon)
	if !res.Passed || len(res.Findings) != 0 {
		t.Fatalf("complete plan: %+v", res.Findings)
	}
	if res.TextChecked || res.TextSkipped == "" {
		t.Fatalf("no decider should say the text check didn't run: %+v", res)
	}
	if len(res.Skipped) != 1 || res.Skipped[0].Code != "danger_below_forecast" {
		t.Fatalf("skipped: %+v", res.Skipped)
	}
}

func TestRulesEmpty(t *testing.T) {
	res := Check(context.Background(), Input{}, nil, noon)
	if got := codes(res.Findings); got != "party,danger,problems,exposure,route,turnaround,confidence" {
		t.Fatalf("empty plan: %s", got)
	}
	if res.Passed {
		t.Fatal("an empty plan passed")
	}
	// A planned route stands in for the route's words, and a problem with
	// no size is flagged once.
	f := ParseForm(json.RawMessage(`{"avalanche_problems":[{"problem_type":"Storm slab","cells":["N:ALP"]}]}`))
	res = Check(context.Background(), Input{Form: f, Trip: Trip{HasPlannedRoute: true}}, nil, noon)
	if got := codes(res.Findings); strings.Contains(got, "route") || !strings.Contains(got, "problem_size") {
		t.Fatalf("route and size: %s", got)
	}
}

func TestRulesConflicts(t *testing.T) {
	f := ParseForm(json.RawMessage(complete))
	res := Check(context.Background(), Input{Form: f, Rating: &Rating{Level: 3, Where: "Front Range"}}, nil, noon)
	if codes(res.Findings) != "danger_below_forecast" || !strings.Contains(res.Findings[0].Message, "Moderate, but Front Range is rated Considerable") {
		t.Fatalf("below forecast: %+v", res.Findings)
	}
	// At or above the rating is fine.
	res = Check(context.Background(), Input{Form: f, Rating: &Rating{Level: 2, Where: "Front Range"}}, nil, noon)
	if !res.Passed {
		t.Fatalf("at the rating: %+v", res.Findings)
	}
	three := 3
	f.ForecastDanger, f.TerrainExposure = &three, "committing"
	res = Check(context.Background(), Input{Form: f, RatingSkipped: "x"}, nil, noon)
	if codes(res.Findings) != "exposure_vs_danger" {
		t.Fatalf("committing on Considerable: %+v", res.Findings)
	}
}

func TestParseFormWrongShapes(t *testing.T) {
	f := ParseForm(json.RawMessage(`{"route": 7, "turnaround_time": "13:00", "group": "nobody"}`))
	if f.Route != "" || f.TurnaroundTime != "13:00" || len(f.Group) != 0 {
		t.Fatalf("form: %+v", f)
	}
	if f := ParseForm(json.RawMessage(`[1,2]`)); f.TurnaroundTime != "" {
		t.Fatalf("array: %+v", f)
	}
}

func layer(level int, end string) []byte {
	return []byte(fmt.Sprintf(`{"type":"FeatureCollection","features":[
  {"id":"zone-1","properties":{"name":"Front Range","center_id":"CAIC","danger_level":%d,"timezone":"America/Denver","end_date":%q}},
  {"id":2,"properties":{"name":"Sawatch","center_id":"CAIC","danger_level":2,"timezone":"America/Denver","end_date":%q}},
  {"id":"x","properties":{"name":"Elsewhere","center_id":"UAC","danger_level":1,"timezone":"America/Denver","end_date":%q}}]}`,
		level, end, end, end))
}

func TestRatingFrom(t *testing.T) {
	tomorrow := "2026-11-23T14:00:00"
	// The trip's own zone.
	r, why := RatingFrom(layer(4, tomorrow), "caic", "zone-1", "2026-11-22", noon)
	if r == nil || r.Level != 4 || r.Where != "Front Range" {
		t.Fatalf("zone: %+v %q", r, why)
	}
	// No zone: the lowest of the center's, ignoring other centers.
	r, _ = RatingFrom(layer(4, tomorrow), "caic", "", "2026-11-22", noon)
	if r == nil || r.Level != 2 {
		t.Fatalf("lowest: %+v", r)
	}
	// "Today" is on the zone's clock: 01:00 UTC on the 23rd is still the
	// 22nd in Denver.
	if r, _ := RatingFrom(layer(4, tomorrow), "caic", "zone-1", "2026-11-22", time.Date(2026, 11, 23, 1, 0, 0, 0, time.UTC)); r == nil {
		t.Fatal("Denver's evening should still be the trip's day")
	}
	cases := []struct {
		name, center, zone, date, end string
		level                         int
	}{
		{"no center", "", "", "2026-11-22", tomorrow, 3},
		{"another day", "caic", "zone-1", "2026-11-29", tomorrow, 3},
		{"expired", "caic", "zone-1", "2026-11-22", "2026-11-22T12:00:00", 3},
		{"unrated", "caic", "zone-1", "2026-11-22", tomorrow, -1},
		{"no zones", "nwac", "", "2026-11-22", tomorrow, 3},
	}
	for _, c := range cases {
		if r, why := RatingFrom(layer(c.level, c.end), c.center, c.zone, c.date, noon); r != nil || why == "" {
			t.Errorf("%s: %+v %q", c.name, r, why)
		}
	}
}

// fakeClef answers every question with the probability in yes, by id
// prefix, and 0.9 otherwise.
type fakeClef struct {
	yes   map[string]float64
	err   error
	state any
	asked map[string]workersai.Question
}

func (f *fakeClef) ModelName() string { return "fake-clef" }

func (f *fakeClef) Decide(_ context.Context, state any, qs map[string]workersai.Question) (workersai.Decision, error) {
	f.state, f.asked = state, qs
	if f.err != nil {
		return workersai.Decision{}, f.err
	}
	d := workersai.Decision{Answers: map[string]workersai.Answer{}}
	for id := range qs {
		p := 0.9
		if v, ok := f.yes[id]; ok {
			p = v
		}
		d.Answers[id] = workersai.Answer{Type: "noul", Noul: &p}
	}
	return d, nil
}

func TestClefFindings(t *testing.T) {
	f := ParseForm(json.RawMessage(complete))
	fake := &fakeClef{yes: map[string]float64{
		"route.meaningful":              0.05,
		"confidence_statement.specific": 0.1,
		"advisory_key_message.agrees":   0.5,
	}}
	res := Check(context.Background(), Input{Form: f, RatingSkipped: "x"}, fake, noon)
	if !res.TextChecked || res.Model != "fake-clef" {
		t.Fatalf("text check: %+v", res)
	}
	if got := codes(res.Findings); got != "route.meaningful,confidence_statement.specific" {
		t.Fatalf("findings: %s", got)
	}
	// Every question's raw score comes back, low or not.
	if len(res.Scores) != 11 || res.Scores["route.meaningful"] != 0.05 || res.Scores["weather_factors.meaningful"] != 0.9 || res.Thresholds == nil {
		t.Fatalf("scores: %v %v", res.Scores, res.Thresholds)
	}
	// Eleven questions: seven fields, the sign-off's specificity, competence,
	// and awareness, and the summary against the danger. Competence and
	// awareness are scored only; they make no finding yet.
	if len(fake.asked) != 11 {
		t.Fatalf("asked %d", len(fake.asked))
	}
	for _, id := range []string{"confidence_statement.competent", "confidence_statement.aware"} {
		if _, ok := fake.asked[id]; !ok {
			t.Fatalf("%s not asked", id)
		}
	}
	// No names go to the model.
	b, _ := json.Marshal(fake.state)
	if strings.Contains(string(b), "Sam") || !strings.Contains(string(b), `"party_size":2`) {
		t.Fatalf("state: %s", b)
	}
}

func TestClefSkipsEmptyFieldsAndFailures(t *testing.T) {
	fake := &fakeClef{}
	f := ParseForm(json.RawMessage(`{"route":"Up the gully","confidence_statement":"  "}`))
	Check(context.Background(), Input{Form: f}, fake, noon)
	if len(fake.asked) != 1 {
		t.Fatalf("only the route should be asked about: %v", fake.asked)
	}
	// Filler isn't also called generic.
	fake = &fakeClef{yes: map[string]float64{"confidence_statement.meaningful": 0.01, "confidence_statement.specific": 0.01}}
	res := Check(context.Background(), Input{Form: ParseForm(json.RawMessage(complete))}, fake, noon)
	if codes(res.Findings) != "confidence_statement.meaningful" {
		t.Fatalf("filler: %s", codes(res.Findings))
	}
	// A failed or over-budget call leaves the rules' answer, and says so.
	for _, err := range []error{errors.New("boom"), &upstream.OverBudgetError{Upstream: "workers-ai"}} {
		res := Check(context.Background(), Input{Form: ParseForm(json.RawMessage(complete))}, &fakeClef{err: err}, noon)
		if res.TextChecked || res.TextSkipped == "" || !res.Passed {
			t.Fatalf("%v: %+v", err, res)
		}
	}
}

func TestClipKeepsRunes(t *testing.T) {
	s := strings.Repeat("é", maxFieldChars+10)
	if got := clip(s); len([]rune(got)) != maxFieldChars {
		t.Fatalf("clip: %d", len([]rune(got)))
	}
}
