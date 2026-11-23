package httpapi_test

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"coldsmokelabs/internal/httpapi"
	"coldsmokelabs/internal/workersai"
)

// fillerClef reads every text field as filler.
type fillerClef struct{}

func (fillerClef) ModelName() string { return "fake-clef" }

func (fillerClef) Decide(_ context.Context, _ any, qs map[string]workersai.Question) (workersai.Decision, error) {
	d := workersai.Decision{Answers: map[string]workersai.Answer{}}
	zero := 0.0
	for id := range qs {
		d.Answers[id] = workersai.Answer{Type: "noul", Noul: &zero}
	}
	return d, nil
}

func TestPlanCheck(t *testing.T) {
	q := setupTestDB(t)
	inbox.clear()
	h := httpapi.NewRouter(q, nil, httpapi.Layers{}, httpapi.Options{
		AllowedOrigins: []string{"http://localhost:5173"}, AllowSignup: true, Mailer: inbox,
		PlanCheck: true, PlanText: fillerClef{},
	})
	owner, _ := signUp(t, h, "checker@example.org", "checker")
	stranger, _ := signUp(t, h, "stranger@example.org", "stranger")

	if rec := owner.do(http.MethodGet, "/api/me", ""); !strings.Contains(rec.Body.String(), `"plan_check":true`) {
		t.Fatalf("features: %s", rec.Body.String())
	}

	// Years away, so today's ratings don't apply and Avalanche.org isn't called.
	rec := owner.do(http.MethodPost, "/api/trips", `{"title":"Checked","state":"CO","avalanche_center":"caic","avalanche_zone":"zone-1","start_date":"2031-01-04","start_time":"06:30"}`)
	var trip struct {
		ID string `json:"id"`
	}
	if rec.Code != http.StatusCreated {
		t.Fatalf("create trip: %d %s", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &trip)
	path := "/api/trips/" + trip.ID + "/plan/check"

	type result struct {
		Passed   bool `json:"passed"`
		Findings []struct {
			Code  string `json:"code"`
			Level string `json:"level"`
		} `json:"findings"`
		Skipped     []struct{ Code, Reason string } `json:"skipped"`
		TextChecked bool                            `json:"text_checked"`
	}
	check := func() result {
		t.Helper()
		rec := owner.do(http.MethodPost, path, "")
		if rec.Code != http.StatusOK {
			t.Fatalf("check: %d %s", rec.Code, rec.Body.String())
		}
		var res result
		_ = json.Unmarshal(rec.Body.Bytes(), &res)
		return res
	}

	// No draft yet: every required field is missing.
	res := check()
	if res.Passed || len(res.Findings) != 7 || res.Findings[0].Level != "missing" {
		t.Fatalf("no draft: %+v", res)
	}
	if len(res.Skipped) != 0 {
		t.Fatalf("no danger picked, so no rating rule to skip: %+v", res.Skipped)
	}

	draft := `{"form":{"group":[{"name":"Sam"}],"forecast_danger":2,
		"avalanche_problems":[{"problem_type":"Wind slab","size":"D1","cells":["NE:ALP"]}],
		"terrain_exposure":"limited","route":"asdf","turnaround_time":"12:00",
		"confidence_statement":"asdf"},"saved_at":"2026-11-22T10:00:00Z"}`
	if rec := owner.do(http.MethodPut, "/api/trips/"+trip.ID+"/plan/draft", draft); rec.Code != http.StatusOK {
		t.Fatalf("save draft: %d %s", rec.Code, rec.Body.String())
	}
	res = check()
	if !res.TextChecked || res.Passed || len(res.Findings) != 2 {
		t.Fatalf("filler: %+v", res)
	}
	for _, f := range res.Findings {
		if f.Level != "weak" {
			t.Errorf("finding %+v", f)
		}
	}
	if len(res.Skipped) != 1 || res.Skipped[0].Reason != "The trip isn't today, so today's rating doesn't apply." {
		t.Fatalf("skipped: %+v", res.Skipped)
	}

	// Someone not on the trip gets 404, as for every trip route.
	if rec := stranger.do(http.MethodPost, path, ""); rec.Code != http.StatusNotFound {
		t.Fatalf("stranger: %d", rec.Code)
	}

	// Off, the route doesn't exist and the feature reads false.
	off := newRouter(q)
	offOwner := &client{t: t, h: off, cookie: owner.cookie}
	if rec := offOwner.do(http.MethodPost, path, ""); rec.Code != http.StatusNotFound {
		t.Fatalf("off: %d %s", rec.Code, rec.Body.String())
	}
	if rec := offOwner.do(http.MethodGet, "/api/me", ""); !strings.Contains(rec.Body.String(), `"plan_check":false`) {
		t.Fatalf("features off: %s", rec.Body.String())
	}
}
