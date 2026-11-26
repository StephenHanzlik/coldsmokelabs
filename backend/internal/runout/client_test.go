package runout

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// Both engines' clients send the same request, filters included, and read
// the same answer and refusals.
func TestClients(t *testing.T) {
	var got map[string]json.RawMessage
	answer, status := `{"runs":[]}`, http.StatusOK
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/runout" {
			t.Errorf("path %s", r.URL.Path)
		}
		got = nil
		_ = json.NewDecoder(r.Body).Decode(&got)
		w.WriteHeader(status)
		_, _ = w.Write([]byte(answer))
	}))
	defer srv.Close()

	plan := NewPlan([][][2]float64{{{-107, 38.9}, {-107.01, 38.9}}},
		[]Problem{{ProblemType: "Persistent slab", Size: "D2", Cells: []string{"N:ALP"}}}, DefaultModel)
	for _, c := range []*Client{NewClient(srv.URL), NewAvaFrameClient(srv.URL), NewCom1DFAClient(srv.URL)} {
		status, answer = http.StatusOK, `{"runs":[]}`
		req := plan.Request
		if _, err := c.Calculate(context.Background(), req); err != nil {
			t.Fatal(err)
		}
		if _, ok := got["filters"]; ok {
			t.Errorf("%s: a trip's request sent filters", c.Name)
		}
		if _, ok := got["dfa"]; ok {
			t.Errorf("%s: a trip's request sent dfa", c.Name)
		}
		f := AllFilters
		f.Aspects = false
		req.Filters = &f
		if _, err := c.Calculate(context.Background(), req); err != nil {
			t.Fatal(err)
		}
		if string(got["filters"]) != `{"aspects":false,"multi_run":true,"reach_release":true,"reach_onward":true,"reach_track":true}` {
			t.Errorf("%s: filters %s", c.Name, got["filters"])
		}

		status, answer = http.StatusUnprocessableEntity, `{"error":"too_large","message":"too big"}`
		var refused *RefusedError
		if _, err := c.Calculate(context.Background(), req); !errors.As(err, &refused) || refused.Code != RefusedTooLarge {
			t.Errorf("%s: refusal %v", c.Name, err)
		}
		status = http.StatusBadRequest
		if _, err := c.Calculate(context.Background(), req); err == nil || !strings.HasPrefix(err.Error(), c.Name+": ") {
			t.Errorf("%s: error %v", c.Name, err)
		}
	}
}

// Filters change the input hash; no filters hash as before.
func TestFiltersHash(t *testing.T) {
	plan := NewPlan([][][2]float64{{{-107, 38.9}, {-107.01, 38.9}}},
		[]Problem{{ProblemType: "Wind slab", Size: "D2", Cells: []string{"N:ALP"}}}, DefaultModel)
	before := plan.Hash()
	f := AllFilters
	plan.Request.Filters = &f
	if plan.Hash() == before {
		t.Error("filters didn't change the hash")
	}
}

// A merged run stands for every problem whose run it was made from.
func TestMatchRunsMerged(t *testing.T) {
	problems := []Problem{
		{ProblemType: "Wind slab", Size: "D2", Cells: []string{"N:ALP"}},
		{ProblemType: "Persistent slab", Size: "D3", Cells: []string{"E:ALP"}},
		{ProblemType: "Wind slab", Size: "D2", Cells: []string{"S:ALP"}},
	}
	plan := NewPlan(nil, problems[:2], DefaultModel)
	res := Result{Runs: []RunResult{{ID: "merged", AlphaDeg: 1, Aspects: []string{"N", "E"}, MergedFrom: plan.Request.Runs}}}
	if got := MatchRuns(res, problems, DefaultModel)["merged"]; len(got) != 2 || got[0] != 0 || got[1] != 1 {
		t.Errorf("merged run stands for %v", got)
	}
}
