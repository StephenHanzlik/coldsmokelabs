package plancheck

import (
	"encoding/json"
	"fmt"
	"strings"
	"time"
)

// dangerNames are the North American danger scale's names, 1 to 5, as the
// app shows them (DANGER_LEVELS in frontend/src/api/planForm.ts).
var dangerNames = map[int]string{1: "Low", 2: "Moderate", 3: "Considerable", 4: "High", 5: "Extreme"}

// Considerable is the lowest rating at which committing terrain conflicts
// with the option's own description ("only for days when avalanches are
// unlikely").
const considerable = 3

func filled(s string) bool { return strings.TrimSpace(s) != "" }

// rules are the deterministic checks: instant, free, and one fixed wording
// each. The required fields match the Plan form's own progress
// (sectionProgress in api/planForm.ts), less the ones a group can fairly
// leave thin.
func rules(in Input) ([]Finding, []Skip) {
	f := in.Form
	out := []Finding{}
	skipped := []Skip{}
	missing := func(code, field, msg string) {
		out = append(out, Finding{Code: code, Field: field, Level: Missing, Message: msg})
	}

	named := false
	for _, m := range f.Group {
		named = named || filled(m.Name)
	}
	if !named {
		missing("party", "group", "Name at least one person in the party.")
	}
	danger := 0
	if f.ForecastDanger != nil && dangerNames[*f.ForecastDanger] != "" {
		danger = *f.ForecastDanger
	}
	if danger == 0 {
		missing("danger", "forecast_danger", "Pick the forecast danger.")
	}
	described := 0
	unsized := 0
	for _, p := range f.AvalancheProblems {
		if filled(p.ProblemType) && len(p.Cells) > 0 {
			described++
			if !filled(p.Size) {
				unsized++
			}
		}
	}
	if described == 0 {
		missing("problems", "avalanche_problems", "Describe at least one avalanche problem: its type, and where it is on the rose.")
	} else if unsized > 0 {
		missing("problem_size", "avalanche_problems", "Give each avalanche problem a size.")
	}
	if !filled(f.TerrainExposure) {
		missing("exposure", "terrain_exposure", "Pick how much avalanche terrain the group will take on.")
	}
	if !filled(f.Route) && !in.Trip.HasPlannedRoute {
		missing("route", "route", "Describe the route, or add a planned route.")
	}
	if !filled(f.TurnaroundTime) {
		missing("turnaround", "turnaround_time", "Set a turnaround time.")
	}
	if !filled(f.ConfidenceStatement) {
		missing("confidence", "confidence_statement", "Write the sign-off statement.")
	}

	// The plan against the day's rating.
	switch {
	case danger == 0:
		// Already flagged as missing.
	case in.Rating == nil:
		skipped = append(skipped, Skip{Code: "danger_below_forecast", Reason: in.RatingSkipped})
	case danger < in.Rating.Level:
		out = append(out, Finding{
			Code: "danger_below_forecast", Field: "forecast_danger", Level: Conflict,
			Message: fmt.Sprintf("The plan rates the danger %s, but %s is rated %s today. Check the forecast again.",
				dangerNames[danger], in.Rating.Where, dangerNames[in.Rating.Level]),
		})
	}

	// The plan against itself.
	if f.TerrainExposure == "committing" && danger >= considerable {
		out = append(out, Finding{
			Code: "exposure_vs_danger", Field: "terrain_exposure", Level: Conflict,
			Message: fmt.Sprintf("The plan picks committing terrain on a day it rates %s. Committing terrain is for days when avalanches are unlikely.",
				dangerNames[danger]),
		})
	}
	return out, skipped
}

// Rating is the day's rating the plan is compared with.
type Rating struct {
	Level int
	// Where names it in a finding: "Front Range" (the trip's zone), or
	// "every zone of the trip's avalanche center" (the lowest of them, with
	// no zone set).
	Where string
}

// layerZone is the part of an Avalanche.org map layer feature the check
// reads (ForecastZoneProperties in frontend/src/api/types.ts).
type layerZone struct {
	ID         json.RawMessage `json:"id"`
	Properties struct {
		Name        string  `json:"name"`
		Center      string  `json:"center"`
		CenterID    string  `json:"center_id"`
		DangerLevel int     `json:"danger_level"`
		Timezone    string  `json:"timezone"`
		EndDate     *string `json:"end_date"`
	} `json:"properties"`
}

// layerTime reads the layer's dates: UTC, with no zone mark.
func layerTime(s *string) (time.Time, bool) {
	if s == nil || *s == "" {
		return time.Time{}, false
	}
	t, err := time.Parse("2006-01-02T15:04:05", strings.TrimSuffix(*s, "Z"))
	return t, err == nil
}

// rated is the zone's rating now, or 0 when it has none (unrated, or past
// end_date: Avalanche.org asks that ratings expire, as zoneRating does).
func (z layerZone) rated(now time.Time) int {
	l := z.Properties.DangerLevel
	if l < 1 || l > 5 {
		return 0
	}
	if end, ok := layerTime(z.Properties.EndDate); ok && !end.After(now) {
		return 0
	}
	return l
}

func (z layerZone) id() string {
	var s string
	if json.Unmarshal(z.ID, &s) == nil {
		return s
	}
	return strings.TrimSpace(string(z.ID))
}

// RatingFrom finds the rating to compare the plan with, in the layer the
// Conditions map draws: the trip's zone when it has one, else the lowest
// rating among the center's zones (so a plan is flagged only when it's
// below every one of them). Ratings are today's, so a trip on another day
// gets none. The answer's reason says why there's no rating.
func RatingFrom(layer []byte, center, zone, tripDate string, now time.Time) (*Rating, string) {
	if center == "" {
		return nil, "The trip has no avalanche center."
	}
	var fc struct {
		Features []layerZone `json:"features"`
	}
	if err := json.Unmarshal(layer, &fc); err != nil {
		return nil, "The avalanche center's ratings didn't load."
	}
	var zones []layerZone
	for _, f := range fc.Features {
		if strings.EqualFold(f.Properties.CenterID, center) {
			zones = append(zones, f)
		}
	}
	if len(zones) == 0 {
		return nil, "The avalanche center's ratings didn't load."
	}
	// "Today" on the zones' own clock.
	loc := time.UTC
	if l, err := time.LoadLocation(zones[0].Properties.Timezone); err == nil {
		loc = l
	}
	if tripDate == "" || tripDate != now.In(loc).Format("2006-01-02") {
		return nil, "The trip isn't today, so today's rating doesn't apply."
	}
	if zone != "" {
		for _, z := range zones {
			if z.id() == zone {
				if l := z.rated(now); l > 0 {
					return &Rating{Level: l, Where: z.Properties.Name}, ""
				}
				return nil, "The trip's zone has no current rating."
			}
		}
	}
	lowest := 0
	for _, z := range zones {
		l := z.rated(now)
		if l == 0 {
			// A zone with no rating could be anything: no lowest to trust.
			return nil, "Not every zone of the center has a current rating."
		}
		if lowest == 0 || l < lowest {
			lowest = l
		}
	}
	return &Rating{Level: lowest, Where: "every zone of the trip's avalanche center"}, ""
}
