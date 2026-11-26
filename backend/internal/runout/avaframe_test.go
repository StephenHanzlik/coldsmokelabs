package runout

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestAvaFrameClient(t *testing.T) {
	var got avaFrameRequest
	answer := `{"type":"FeatureCollection","features":[{"type":"Feature","geometry":{"type":"Polygon","coordinates":[[[0,0],[1,0],[1,1],[0,0]]]},"properties":{"runout_area_m2":1200}}],"summary":{"tiles":["n39w107"]}}`
	status := http.StatusOK
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/runout" {
			t.Errorf("path %s", r.URL.Path)
		}
		_ = json.NewDecoder(r.Body).Decode(&got)
		w.WriteHeader(status)
		_, _ = w.Write([]byte(answer))
	}))
	defer srv.Close()

	c := NewAvaFrameClient(srv.URL)
	plan := NewPlan([][][2]float64{{{-107, 38.9}, {-107.01, 38.9}}},
		[]Problem{{ProblemType: "Persistent slab", Size: "D2", Cells: []string{"N:ALP"}}}, DefaultModel)
	run := plan.Request.Runs[0]

	data, err := c.Calculate(context.Background(), plan.Request)
	if err != nil {
		t.Fatal(err)
	}
	if got.Alpha != run.AlphaDeg || got.MaxZDelta != run.MaxZDeltaM || got.Exp != run.Exponent ||
		got.MinSlopeDeg != run.ReleaseSlopeMinDeg || got.RunoutPadM != DefaultModel.MarginM || len(got.Lines) != 1 {
		t.Errorf("sent %+v for run %+v", got, run)
	}
	var res Result
	if err := json.Unmarshal(data, &res); err != nil {
		t.Fatal(err)
	}
	if len(res.Runs) != 1 || res.Runs[0].ID != run.ID || len(res.Runs[0].Paths) != 1 || res.Runs[0].Paths[0].AreaM2 != 1200 {
		t.Errorf("result %s", data)
	}

	// No release terrain is an answer with no paths.
	status, answer = http.StatusBadRequest, `{"error":"bad_request","message":"No valid avalanche release terrain found along the specified route"}`
	data, err = c.Calculate(context.Background(), plan.Request)
	if err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(data, &res); err != nil || len(res.Runs) != 1 || len(res.Runs[0].Paths) != 0 {
		t.Errorf("no release: %s", data)
	}

	// The service's refusals keep their codes.
	answer = `{"error":"bad_request","message":"no 3DEP elevation data covers this route"}`
	_, err = c.Calculate(context.Background(), plan.Request)
	var refused *RefusedError
	if !errors.As(err, &refused) || refused.Code != RefusedNoElevation {
		t.Errorf("no elevation: %v", err)
	}
}
