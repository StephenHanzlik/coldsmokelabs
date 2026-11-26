package plancheck

import (
	"context"
	"fmt"
	"sort"
	"strings"
	"unicode/utf8"

	"coldsmokelabs/internal/workersai"
)

// Thresholds are the probabilities of "yes" below which a question flags.
// Set to flag rarely (actionable, not alarmist), from the first run of
// Clef-flash on seven plans (November 22, 2026): real answers scored at
// least 0.309 (meaningful), 0.277 (specific), and 0.55 (agrees); see
// docs/plan-check.md, Validation. A larger fixture set should revisit them.
type Thresholds struct {
	// Meaningful: the text is a real answer, not filler or gibberish.
	Meaningful float64 `json:"meaningful"`
	// Specific: the sign-off is about this trip; Agrees: the forecast
	// summary fits the danger picked.
	Specific float64 `json:"specific"`
	Agrees   float64 `json:"agrees"`
}

var DefaultThresholds = Thresholds{Meaningful: 0.2, Specific: 0.2, Agrees: 0.3}

// maxFieldChars keeps each field well inside Clef-flash's 24,576-token
// context, so a whole plan fits.
const maxFieldChars = 2000

// textField is a free-text field the model reads: what it's for (sent to the
// model), and the finding's wording when it reads as filler.
type textField struct {
	key     string
	about   string
	message string
	value   func(Form) string
}

var textFields = []textField{
	{"weather_factors", "recent and forecast weather and how it affects the snowpack",
		"The weather notes read as filler. Say what the weather has done and will do, and what it means for the snow.",
		func(f Form) string { return f.WeatherFactors }},
	{"advisory_key_message", "a summary of the day's avalanche forecast",
		"The forecast summary reads as filler. Sum up what the forecast says in your own words.",
		func(f Form) string { return f.AdvisoryKeyMessage }},
	{"route", "the planned ski touring route: where it starts, the way up, and the descent",
		"The route description reads as filler. Say where you start, how you go up, and how you come down.",
		func(f Form) string { return f.Route }},
	{"alternative_route", "a different, more conservative route to use if conditions are worse than expected",
		"The alternative route reads as filler. Name the route you'll take instead if conditions are worse.",
		func(f Form) string { return f.AlternativeRoute }},
	{"avoid_areas", "slopes, terrain features, or areas the group will stay off",
		"The slopes to avoid read as filler. Name the slopes or features you'll stay off.",
		func(f Form) string { return f.AvoidAreas }},
	{"itinerary_shared_with", "who outside the group knows the plan and when to expect the group back",
		"The note on who knows the plan reads as filler. Say who knows, and when they expect you back.",
		func(f Form) string { return f.ItinerarySharedWith }},
	{"confidence_statement", "the group's statement of why this plan suits them, this place, and today's conditions",
		"The sign-off statement reads as filler. Say why this plan suits the group and the day.",
		func(f Form) string { return f.ConfidenceStatement }},
}

func clip(s string) string {
	s = strings.TrimSpace(s)
	if utf8.RuneCountInString(s) <= maxFieldChars {
		return s
	}
	return string([]rune(s)[:maxFieldChars])
}

// clefState is what the model reads: the plan's text and its choices, the
// trip's place and day. No names: the party goes in as a head count.
func clefState(in Input) map[string]any {
	f := in.Form
	party := 0
	for _, m := range f.Group {
		if filled(m.Name) {
			party++
		}
	}
	plan := map[string]any{"party_size": party}
	if f.ForecastDanger != nil && dangerNames[*f.ForecastDanger] != "" {
		plan["forecast_danger"] = dangerNames[*f.ForecastDanger]
	}
	if filled(f.TerrainExposure) {
		plan["terrain_exposure"] = f.TerrainExposure
	}
	var problems []string
	for _, p := range f.AvalancheProblems {
		if filled(p.ProblemType) {
			problems = append(problems, strings.TrimSpace(p.ProblemType))
		}
	}
	if len(problems) > 0 {
		plan["avalanche_problems"] = problems
	}
	for _, tf := range textFields {
		if v := clip(tf.value(f)); v != "" {
			plan[tf.key] = v
		}
	}
	trip := map[string]any{"activity": "backcountry ski touring"}
	if in.Trip.Place != "" {
		trip["place"] = in.Trip.Place
	}
	if in.Trip.Center != "" {
		trip["avalanche_center"] = strings.ToUpper(in.Trip.Center)
	}
	if in.Trip.Date != "" {
		trip["date"] = in.Trip.Date
	}
	return map[string]any{"trip": trip, "plan": plan}
}

// clefQuestions asks about each filled text field, and two more about the
// sign-off and the forecast summary. An empty field gets no question: the
// rules flag the required ones, and optional notes are never judged.
func clefQuestions(in Input) map[string]workersai.Question {
	f := in.Form
	qs := map[string]workersai.Question{}
	for _, tf := range textFields {
		if !filled(tf.value(f)) {
			continue
		}
		qs[tf.key+".meaningful"] = workersai.Question{
			Type: "noul",
			Instructions: fmt.Sprintf("Is plan.%s a real, on-topic answer about %s? Short answers are fine. "+
				"Answer no only for gibberish, random characters, placeholders (such as \"n/a\", \"tbd\", \"asdf\", or \"see above\"), or text about something else.",
				tf.key, tf.about),
		}
	}
	if filled(f.ConfidenceStatement) {
		qs["confidence_statement.specific"] = workersai.Question{
			Type: "noul",
			Instructions: "Does plan.confidence_statement refer to something particular to this trip: the group, the place or route, " +
				"or the day's conditions or avalanche problems? Answer no only if it is generic enough to fit any trip on any day.",
		}

		qs["confidence_statement.competent"] = workersai.Question{
			Type:         "noul",
			Instructions: "Does plan.confidence_statement sound like the group is prepared and competent? Answer no if there is no specific evidence that is convincing the group can take on a challenging backcountry ski objective in dangerous conditions",
		}

		qs["confidence_statement.aware"] = workersai.Question{
			Type:         "noul",
			Instructions: "Does plan.confidence_statement sound like the group has anticipated avalanche problems and has techinques to manage them? Answer no if there is no specific evidence that the group has a specific plan to navigate complex and dangerous avalanche terrain",
		}
	}
	if filled(f.AdvisoryKeyMessage) && f.ForecastDanger != nil && dangerNames[*f.ForecastDanger] != "" {
		qs["advisory_key_message.agrees"] = workersai.Question{
			Type: "noul",
			Instructions: "Is plan.advisory_key_message consistent with the plan's forecast_danger rating? " +
				"Answer no only if the summary clearly describes a much higher or much lower danger than the rating.",
		}
	}
	return qs
}

// askClef asks the questions and turns low answers into findings, in the
// form's field order. It also answers every question's raw probability.
func askClef(ctx context.Context, in Input, d workersai.Decider, th Thresholds) ([]Finding, map[string]float64, error) {
	scores := map[string]float64{}
	qs := clefQuestions(in)
	if len(qs) == 0 {
		return nil, scores, nil
	}
	dec, err := d.Decide(ctx, clefState(in), qs)
	if err != nil {
		return nil, nil, err
	}
	for id, a := range dec.Answers {
		if a.Noul != nil {
			scores[id] = *a.Noul
		}
	}
	yes := func(id string) (float64, bool) {
		a, ok := dec.Answers[id]
		if !ok || a.Noul == nil {
			return 0, false
		}
		return *a.Noul, true
	}
	var out []Finding
	for _, tf := range textFields {
		if p, ok := yes(tf.key + ".meaningful"); ok && p < th.Meaningful {
			out = append(out, Finding{Code: tf.key + ".meaningful", Field: tf.key, Level: Weak, Message: tf.message})
			// Filler is filler: no point also calling it generic.
			continue
		}
		switch tf.key {
		case "confidence_statement":
			if p, ok := yes("confidence_statement.specific"); ok && p < th.Specific {
				out = append(out, Finding{Code: "confidence_statement.specific", Field: tf.key, Level: Weak,
					Message: "The sign-off statement could fit any trip. Say why this plan suits this group, this place, and today."})
			}
		case "advisory_key_message":
			if p, ok := yes("advisory_key_message.agrees"); ok && p < th.Agrees {
				out = append(out, Finding{Code: "advisory_key_message.agrees", Field: "forecast_danger", Level: Conflict,
					Message: "The forecast summary doesn't seem to match the danger picked. Check the two against the forecast."})
			}
		}
	}
	return out, scores, nil
}

// Probabilities lists each question's probability of yes, sorted by id, for
// tuning the thresholds (cmd/plancheck).
func Probabilities(dec workersai.Decision) []string {
	var out []string
	for id, a := range dec.Answers {
		if a.Noul != nil {
			out = append(out, fmt.Sprintf("%-36s %.3f", id, *a.Noul))
		}
	}
	sort.Strings(out)
	return out
}

// Ask is askClef's request without the findings: the raw decision, for
// tuning.
func Ask(ctx context.Context, in Input, d workersai.Decider) (workersai.Decision, error) {
	qs := clefQuestions(in)
	if len(qs) == 0 {
		return workersai.Decision{}, nil
	}
	return d.Decide(ctx, clefState(in), qs)
}
