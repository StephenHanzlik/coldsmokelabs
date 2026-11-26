package httpapi_test

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"coldsmokelabs/internal/httpapi"
	"coldsmokelabs/internal/runout"
)

// fakeRunout stands in for the Flow-Py service. Each run answers one path
// crossing the route per run asked, and one steep pitch facing NE. While
// hold is set, a run waits for it to close.
type fakeRunout struct {
	mu      sync.Mutex
	asked   []runout.Request
	hold    chan struct{}
	refuse  string
	started chan struct{}
}

func (f *fakeRunout) Calculate(ctx context.Context, req runout.Request) (json.RawMessage, error) {
	f.mu.Lock()
	f.asked = append(f.asked, req)
	hold, refuse, started := f.hold, f.refuse, f.started
	f.mu.Unlock()
	if started != nil {
		started <- struct{}{}
	}
	if hold != nil {
		select {
		case <-hold:
		case <-ctx.Done():
			return nil, ctx.Err()
		}
	}
	if refuse != "" {
		return nil, &runout.RefusedError{Code: refuse, Message: "refused"}
	}
	var runs []string
	for i, r := range req.Runs {
		aspects, _ := json.Marshal(r.Aspects)
		runs = append(runs, fmt.Sprintf(`{"id":%q,"alpha_deg":%v,"max_z_delta_m":%v,"release_slope_min_deg":%v,"exponent":%v,"aspects":%s,"release_cells":10,"seconds":1,"paths":[
			{"id":"%s-1","max_release_slope_deg":38,"release_aspects":%s,"area_m2":5000,
			 "crossings":[{"from_m":%d,"to_m":%d}],
			 "geometry":{"type":"Polygon","coordinates":[[[-105.85,39.76],[-105.86,39.76],[-105.86,39.77],[-105.85,39.76]]]}}]}`,
			r.ID, r.AlphaDeg, r.MaxZDeltaM, r.ReleaseSlopeMinDeg, r.Exponent, aspects, r.ID, aspects, 100*(i+1), 100*(i+1)+40))
	}
	return json.RawMessage(`{"service_version":"1","flowpy_commit":"27ad81d","parameters":{},"dem":{"source":"test"},
		"route":{"length_m":1500},
		"steep":[{"from_m":700,"to_m":760,"max_slope_deg":33,"aspects":["NE"],"geometry":{"type":"LineString","coordinates":[[-105.85,39.76],[-105.86,39.77]]}}],
		"runs":[` + strings.Join(runs, ",") + `],"seconds":2}`), nil
}

func (f *fakeRunout) calls() int {
	f.mu.Lock()
	defer f.mu.Unlock()
	return len(f.asked)
}

type runoutReply struct {
	Status          string  `json:"status"`
	Error           *string `json:"error"`
	Stale           bool    `json:"stale"`
	TerrainExposure string  `json:"terrain_exposure"`
	Rules           string  `json:"rules"`
	Findings        []struct {
		Kind     string `json:"kind"`
		Severity string `json:"severity"`
		Reason   string `json:"reason"`
		Problems []int  `json:"problems"`
		PathID   string `json:"path_id"`
	} `json:"findings"`
	Paths *struct {
		Features []struct {
			Properties struct {
				Run      string `json:"run"`
				Problems []int  `json:"problems"`
			} `json:"properties"`
		} `json:"features"`
	} `json:"paths"`
	Steep *struct {
		Features []json.RawMessage `json:"features"`
	} `json:"steep"`
}

func decodeRunout(t *testing.T, body []byte) runoutReply {
	t.Helper()
	var r runoutReply
	if err := json.Unmarshal(body, &r); err != nil {
		t.Fatalf("decode %s: %v", body, err)
	}
	return r
}

// waitRunout polls GET until the run is no longer pending.
func waitRunout(t *testing.T, c *client, path string) runoutReply {
	t.Helper()
	deadline := time.Now().Add(10 * time.Second)
	for time.Now().Before(deadline) {
		rec := c.do(http.MethodGet, path, "")
		if rec.Code != http.StatusOK {
			t.Fatalf("get: %d %s", rec.Code, rec.Body.String())
		}
		if r := decodeRunout(t, rec.Body.Bytes()); r.Status != "pending" {
			return r
		}
		time.Sleep(20 * time.Millisecond)
	}
	t.Fatal("the run never finished")
	return runoutReply{}
}

func planDraft(exposure string, cells ...string) string {
	cj, _ := json.Marshal(cells)
	return fmt.Sprintf(`{"form":{"terrain_exposure":%q,"avalanche_problems":[
		{"problem_type":"Wind slab","size":"D1.5","cells":%s,"terrain_features":"","danger_trend_timing":""}]},
		"saved_at":%q}`, exposure, cj, time.Now().UTC().Format(time.RFC3339Nano))
}

func TestRouteRunout(t *testing.T) {
	q := setupTestDB(t)
	fake := &fakeRunout{hold: make(chan struct{}), started: make(chan struct{}, 4)}
	h := httpapi.NewRouter(q, nil, httpapi.Layers{}, httpapi.Options{
		AllowedOrigins: []string{"http://localhost:5173"},
		AllowSignup:    true,
		Mailer:         inbox,
		Runout:         fake,
	})
	owner, _ := signUp(t, h, "paths@example.com", "paths")
	rec := owner.do(http.MethodPost, "/api/trips", `{"title":"Paths","state":"CO","avalanche_center":"caic","avalanche_zone":"zone-1","start_date":"2026-12-05","start_time":"06:30"}`)
	var trip struct {
		ID string `json:"id"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &trip)
	base := "/api/trips/" + trip.ID
	path := base + "/routes/planned/runout"

	// Nothing yet, and nothing to run without a planned route.
	if rec := owner.do(http.MethodGet, path, ""); rec.Code != http.StatusOK || strings.TrimSpace(rec.Body.String()) != "null" {
		t.Fatalf("no run: %d %s", rec.Code, rec.Body.String())
	}
	if rec := owner.do(http.MethodPost, path, ""); rec.Code != http.StatusConflict {
		t.Fatalf("no route: got %d", rec.Code)
	}

	if rec := owner.do(http.MethodPut, base+"/routes/planned", `{"file_name":"plan.json","geojson":`+sampleRoute+`}`); rec.Code != http.StatusOK {
		t.Fatalf("save route: %d %s", rec.Code, rec.Body.String())
	}
	// A route but no problem with aspects: nothing to run either.
	if rec := owner.do(http.MethodPut, base+"/plan/draft", planDraft("limited")); rec.Code != http.StatusOK {
		t.Fatalf("save plan: %d %s", rec.Code, rec.Body.String())
	}
	if rec := owner.do(http.MethodPost, path, ""); rec.Code != http.StatusConflict || fake.calls() != 0 {
		t.Fatalf("no problem: got %d, %d calls", rec.Code, fake.calls())
	}
	if rec := owner.do(http.MethodPut, base+"/plan/draft", planDraft("limited", "NE:ALP", "E:ALP")); rec.Code != http.StatusOK {
		t.Fatalf("save plan: %d %s", rec.Code, rec.Body.String())
	}

	// A POST starts a run; another while it's out answers the same run.
	rec = owner.do(http.MethodPost, path, "")
	if rec.Code != http.StatusAccepted || decodeRunout(t, rec.Body.Bytes()).Status != "pending" {
		t.Fatalf("start: %d %s", rec.Code, rec.Body.String())
	}
	<-fake.started
	if rec := owner.do(http.MethodPost, path, ""); rec.Code != http.StatusAccepted {
		t.Fatalf("again while pending: %d %s", rec.Code, rec.Body.String())
	}
	close(fake.hold)
	got := waitRunout(t, owner, path)
	if fake.calls() != 1 {
		t.Fatalf("want one run, got %d", fake.calls())
	}
	asked := fake.asked[0]
	// One run, for the D1.5 wind slab: D2's settings.
	if len(asked.Lines) != 1 || len(asked.Runs) != 1 || asked.Runs[0].AlphaDeg != runout.DefaultModel.AlphaD2Deg ||
		asked.Runs[0].MaxZDeltaM != runout.DefaultModel.MaxZDeltaD2M || strings.Join(asked.Runs[0].Aspects, ",") != "NE,E" {
		t.Fatalf("asked %+v", asked)
	}

	// "Some avalanche terrain": the wind slab's path (p1) and the NE pitch
	// are flagged.
	if got.Status != "done" || got.Stale || got.Rules != "limited" || got.TerrainExposure != "limited" {
		t.Fatalf("got %+v", got)
	}
	if len(got.Findings) != 2 ||
		got.Findings[0].Kind != "runout_path" || got.Findings[0].PathID != "p1-1" || got.Findings[0].Severity != "flag" ||
		got.Findings[1].Kind != "steep_slope" || got.Findings[1].Reason != "problem_aspect" ||
		fmt.Sprint(got.Findings[1].Problems) != "[0]" {
		t.Fatalf("findings %+v", got.Findings)
	}
	if got.Paths == nil || len(got.Paths.Features) != 1 || got.Paths.Features[0].Properties.Run != "p1" ||
		fmt.Sprint(got.Paths.Features[0].Properties.Problems) != "[0]" || got.Steep == nil || len(got.Steep.Features) != 1 {
		t.Fatalf("paths %+v steep %+v", got.Paths, got.Steep)
	}

	// A new exposure is judged on the stored run: warnings, no new run.
	if rec := owner.do(http.MethodPut, base+"/plan/draft", planDraft("committing", "NE:ALP", "E:ALP")); rec.Code != http.StatusOK {
		t.Fatalf("save plan: %d", rec.Code)
	}
	rec = owner.do(http.MethodPost, path, "")
	got = decodeRunout(t, rec.Body.Bytes())
	if rec.Code != http.StatusOK || got.Stale || got.Rules != "committing" || len(got.Findings) != 2 || got.Findings[0].Severity != "warn" {
		t.Fatalf("committing: %d %+v", rec.Code, got)
	}
	if fake.calls() != 1 {
		t.Fatalf("the exposure alone shouldn't run again")
	}

	// force runs it again even though nothing changed.
	if rec := owner.do(http.MethodPost, path+"?force=true", ""); rec.Code != http.StatusAccepted {
		t.Fatalf("force: %d %s", rec.Code, rec.Body.String())
	}
	<-fake.started
	if got := waitRunout(t, owner, path); got.Status != "done" || fake.calls() != 2 {
		t.Fatalf("force: %+v, %d calls", got, fake.calls())
	}

	// New aspects: the stored run is stale until a POST runs it again.
	if rec := owner.do(http.MethodPut, base+"/plan/draft", planDraft("committing", "N:ALP")); rec.Code != http.StatusOK {
		t.Fatalf("save plan: %d", rec.Code)
	}
	rec = owner.do(http.MethodGet, path, "")
	if got := decodeRunout(t, rec.Body.Bytes()); !got.Stale {
		t.Fatalf("want stale: %+v", got)
	}
	if rec := owner.do(http.MethodPost, path, ""); rec.Code != http.StatusAccepted {
		t.Fatalf("rerun: %d %s", rec.Code, rec.Body.String())
	}
	<-fake.started
	if got := waitRunout(t, owner, path); got.Stale || got.Status != "done" || fake.calls() != 3 {
		t.Fatalf("rerun: %+v, %d calls", got, fake.calls())
	}

	// Someone not on the trip: no such trip.
	stranger, _ := signUp(t, h, "stranger@example.com", "stranger")
	if rec := stranger.do(http.MethodGet, path, ""); rec.Code != http.StatusNotFound {
		t.Fatalf("stranger: got %d", rec.Code)
	}

	// The run goes with the trip.
	if rec := owner.do(http.MethodDelete, base, ""); rec.Code != http.StatusNoContent && rec.Code != http.StatusOK {
		t.Fatalf("delete trip: %d", rec.Code)
	}
	if _, err := q.GetRouteRunout(context.Background(), uuid.MustParse(trip.ID)); !errors.Is(err, pgx.ErrNoRows) {
		t.Fatalf("run kept after the trip: %v", err)
	}
}

func TestRouteRunoutRefused(t *testing.T) {
	q := setupTestDB(t)
	fake := &fakeRunout{refuse: runout.RefusedTooLarge}
	h := httpapi.NewRouter(q, nil, httpapi.Layers{}, httpapi.Options{
		AllowedOrigins: []string{"http://localhost:5173"}, AllowSignup: true, Mailer: inbox, Runout: fake,
	})
	owner, _ := signUp(t, h, "big@example.com", "big")
	rec := owner.do(http.MethodPost, "/api/trips", `{"title":"Big","state":"CO","avalanche_center":"caic","avalanche_zone":"zone-1","start_date":"2026-12-05","start_time":"06:30"}`)
	var trip struct {
		ID string `json:"id"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &trip)
	base := "/api/trips/" + trip.ID
	if rec := owner.do(http.MethodPut, base+"/routes/planned", `{"file_name":"plan.json","geojson":`+sampleRoute+`}`); rec.Code != http.StatusOK {
		t.Fatalf("save route: %d", rec.Code)
	}
	if rec := owner.do(http.MethodPut, base+"/plan/draft", planDraft("", "NE:ALP")); rec.Code != http.StatusOK {
		t.Fatalf("save plan: %d", rec.Code)
	}
	if rec := owner.do(http.MethodPost, base+"/routes/planned/runout", ""); rec.Code != http.StatusAccepted {
		t.Fatalf("start: %d %s", rec.Code, rec.Body.String())
	}
	got := waitRunout(t, owner, base+"/routes/planned/runout")
	if got.Status != "failed" || got.Error == nil || *got.Error != "too_large" || got.Rules != "avoid" || len(got.Findings) != 0 {
		t.Fatalf("got %+v", got)
	}
}

// Without the service, the routes don't exist.
func TestRouteRunoutOff(t *testing.T) {
	q := setupTestDB(t)
	h := newRouter(q)
	owner, _ := signUp(t, h, "off@example.com", "off")
	rec := owner.do(http.MethodPost, "/api/trips", `{"title":"Off","state":"CO","avalanche_center":"caic","avalanche_zone":"zone-1","start_date":"2026-12-05","start_time":"06:30"}`)
	var trip struct {
		ID string `json:"id"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &trip)
	for _, m := range []string{http.MethodGet, http.MethodPost} {
		if rec := owner.do(m, "/api/trips/"+trip.ID+"/routes/planned/runout", ""); rec.Code != http.StatusNotFound {
			t.Errorf("%s: got %d", m, rec.Code)
		}
	}
}

// With RunoutUsers set, only those usernames see the routes; everyone else
// gets 404, as if there were no Flow-Py service.
func TestRouteRunoutUsers(t *testing.T) {
	q := setupTestDB(t)
	h := httpapi.NewRouter(q, nil, httpapi.Layers{}, httpapi.Options{
		AllowedOrigins: []string{"http://localhost:5173"},
		AllowSignup:    true,
		Mailer:         inbox,
		Runout:         &fakeRunout{hold: make(chan struct{}), started: make(chan struct{}, 4)},
		RunoutUsers:    []string{"allowed"},
	})
	for _, c := range []struct {
		username string
		want     int
	}{{"allowed", http.StatusOK}, {"other", http.StatusNotFound}} {
		user, _ := signUp(t, h, c.username+"@example.com", c.username)
		rec := user.do(http.MethodPost, "/api/trips", `{"title":"Paths","state":"CO","avalanche_center":"caic","avalanche_zone":"zone-1","start_date":"2026-12-05","start_time":"06:30"}`)
		var trip struct {
			ID string `json:"id"`
		}
		_ = json.Unmarshal(rec.Body.Bytes(), &trip)
		var me struct {
			Features struct {
				Runout bool `json:"runout"`
			} `json:"features"`
		}
		_ = json.Unmarshal(user.do(http.MethodGet, "/api/me", "").Body.Bytes(), &me)
		if me.Features.Runout != (c.want == http.StatusOK) {
			t.Fatalf("%s: features.runout %v", c.username, me.Features.Runout)
		}
		path := "/api/trips/" + trip.ID + "/routes/planned/runout"
		if rec := user.do(http.MethodGet, path, ""); rec.Code != c.want {
			t.Fatalf("%s: GET %d, want %d", c.username, rec.Code, c.want)
		}
		if c.want == http.StatusNotFound {
			if rec := user.do(http.MethodPost, path, ""); rec.Code != http.StatusNotFound {
				t.Fatalf("%s: POST %d, want 404", c.username, rec.Code)
			}
		}
	}
}

// An account in RunoutTuners can send its own model settings: the run is
// made with them, keeps them, and isn't stale for them. Anyone else who
// sends settings gets 403, and a bad setting is a 400.
func TestRouteRunoutTuning(t *testing.T) {
	q := setupTestDB(t)
	fake := &fakeRunout{}
	h := httpapi.NewRouter(q, nil, httpapi.Layers{}, httpapi.Options{
		AllowedOrigins: []string{"http://localhost:5173"},
		AllowSignup:    true,
		Mailer:         inbox,
		Runout:         fake,
		RunoutTuners:   []string{"tuner"},
	})
	newTrip := func(user *client) string {
		rec := user.do(http.MethodPost, "/api/trips", `{"title":"Paths","state":"CO","avalanche_center":"caic","avalanche_zone":"zone-1","start_date":"2026-12-05","start_time":"06:30"}`)
		var trip struct {
			ID string `json:"id"`
		}
		_ = json.Unmarshal(rec.Body.Bytes(), &trip)
		base := "/api/trips/" + trip.ID
		if rec := user.do(http.MethodPut, base+"/routes/planned", `{"file_name":"plan.json","geojson":`+sampleRoute+`}`); rec.Code != http.StatusOK {
			t.Fatalf("save route: %d %s", rec.Code, rec.Body.String())
		}
		if rec := user.do(http.MethodPut, base+"/plan/draft", planDraft("limited", "NE:ALP")); rec.Code != http.StatusOK {
			t.Fatalf("save plan: %d %s", rec.Code, rec.Body.String())
		}
		return base + "/routes/planned/runout"
	}
	tuning := func(user *client) bool {
		var me struct {
			Features struct {
				RunoutTuning bool `json:"runout_tuning"`
			} `json:"features"`
		}
		_ = json.Unmarshal(user.do(http.MethodGet, "/api/me", "").Body.Bytes(), &me)
		return me.Features.RunoutTuning
	}

	other, _ := signUp(t, h, "other@example.com", "other")
	if tuning(other) {
		t.Fatal("features.runout_tuning for an account not in RunoutTuners")
	}
	everyone := httpapi.NewRouter(q, nil, httpapi.Layers{}, httpapi.Options{
		AllowedOrigins: []string{"http://localhost:5173"},
		AllowSignup:    true,
		Mailer:         inbox,
		Runout:         fake,
		RunoutTuners:   []string{"*"},
	})
	if anyone, _ := signUp(t, everyone, "anyone@example.com", "anyone"); !tuning(anyone) {
		t.Fatal(`no features.runout_tuning with RunoutTuners "*"`)
	}
	path := newTrip(other)
	if rec := other.do(http.MethodPost, path, `{"model":{"max_z_delta_d2_m":15}}`); rec.Code != http.StatusForbidden {
		t.Fatalf("settings from a non-tuner: %d %s", rec.Code, rec.Body.String())
	}

	tuner, _ := signUp(t, h, "tuner@example.com", "tuner")
	if !tuning(tuner) {
		t.Fatal("no features.runout_tuning for a tuner")
	}
	path = newTrip(tuner)
	for _, body := range []string{`{"model":{"max_z_delta_d2_m":0}}`, `{"model":{"max_z_delta_m":15}}`,
		`{"model":{"release_slope_min_deg":45,"release_slope_max_deg":40}}`} {
		if rec := tuner.do(http.MethodPost, path, body); rec.Code != http.StatusBadRequest {
			t.Fatalf("%s: %d %s", body, rec.Code, rec.Body.String())
		}
	}
	rec := tuner.do(http.MethodPost, path, `{"model":{"max_z_delta_d2_m":15,"alpha_d2_deg":25,"track_buffer_m":20}}`)
	if rec.Code != http.StatusAccepted {
		t.Fatalf("tuned start: %d %s", rec.Code, rec.Body.String())
	}
	waitRunout(t, tuner, path)
	asked := fake.asked[len(fake.asked)-1]
	if asked.Model.TrackBufferM != 20 || asked.Model.Exponent != 8 || asked.Runs[0].AlphaDeg != 25 || asked.Runs[0].MaxZDeltaM != 15 {
		t.Fatalf("asked %+v", asked)
	}
	var got struct {
		Stale bool         `json:"stale"`
		Model runout.Model `json:"model"`
		Paths *struct {
			Features []struct {
				Properties struct {
					Problems []int `json:"problems"`
				} `json:"properties"`
			} `json:"features"`
		} `json:"paths"`
	}
	_ = json.Unmarshal(tuner.do(http.MethodGet, path, "").Body.Bytes(), &got)
	if got.Stale || got.Model.MaxZDeltaD2M != 15 || got.Model.AlphaD2Deg != 25 ||
		got.Paths == nil || len(got.Paths.Features) != 1 || fmt.Sprint(got.Paths.Features[0].Properties.Problems) != "[0]" {
		t.Fatalf("got %+v", got)
	}

	// The same settings again answer the stored run; the default runs anew.
	calls := fake.calls()
	if rec := tuner.do(http.MethodPost, path, `{"model":{"max_z_delta_d2_m":15,"alpha_d2_deg":25,"track_buffer_m":20}}`); rec.Code != http.StatusOK || fake.calls() != calls {
		t.Fatalf("same settings: %d, %d calls", rec.Code, fake.calls())
	}
	if rec := tuner.do(http.MethodPost, path, ""); rec.Code != http.StatusAccepted {
		t.Fatalf("default start: %d %s", rec.Code, rec.Body.String())
	}
	waitRunout(t, tuner, path)
	if m := fake.asked[len(fake.asked)-1].Model; m != runout.DefaultModel.Flow {
		t.Fatalf("default run asked %+v", m)
	}
}

// Vertex runs the model on a route, one problem, and
// settings sent in the request, with no trip: one run. Only tuners get it;
// a bad route, a problem with no aspects, or a bad setting is a 400.
func TestVertex(t *testing.T) {
	q := setupTestDB(t)
	fake := &fakeRunout{}
	h := httpapi.NewRouter(q, nil, httpapi.Layers{}, httpapi.Options{
		AllowedOrigins: []string{"http://localhost:5173"},
		AllowSignup:    true,
		Mailer:         inbox,
		Runout:         fake,
		RunoutTuners:   []string{"tuner"},
	})
	const path = "/api/vertex/run"

	other, _ := signUp(t, h, "other@example.com", "other")
	if rec := other.do(http.MethodGet, path, ""); rec.Code != http.StatusNotFound {
		t.Fatalf("non-tuner GET: %d", rec.Code)
	}
	if rec := other.do(http.MethodPost, path, `{"route":`+sampleRoute+`}`); rec.Code != http.StatusNotFound {
		t.Fatalf("non-tuner POST: %d", rec.Code)
	}

	tuner, _ := signUp(t, h, "tuner@example.com", "tuner")
	if rec := tuner.do(http.MethodGet, path, ""); rec.Code != http.StatusOK || strings.TrimSpace(rec.Body.String()) != "null" {
		t.Fatalf("first GET: %d %s", rec.Code, rec.Body.String())
	}
	for _, body := range []string{
		`{"route":{"type":"FeatureCollection","features":[]}}`,
		`{"route":` + sampleRoute + `}`,
		`{"route":` + sampleRoute + `,"problems":[]}`,
		`{"route":` + sampleRoute + `,"problems":[{"problem_type":"Wind slab","size":"D2","cells":["N:ALP"]},{"problem_type":"","size":"D2","cells":["N:ALP"]}]}`,
		`{"route":` + sampleRoute + `,"problems":[{"problem_type":"Wind slab","size":"D2","cells":["N:ALP"]}],"filters":{"speed":true}}`,
		`{"route":` + sampleRoute + `,"problems":[{"problem_type":"Wind slab","size":"D2","cells":[]}]}`,
		`{"route":` + sampleRoute + `,"problems":[{"problem_type":"Wind slab","size":"D2","cells":["N:ALP"]}],"model":{"max_z_delta_d2_m":0}}`,
		`{"route":` + sampleRoute + `,"problems":[{"problem_type":"Wind slab","size":"D2","cells":["N:ALP"]}],"model":{"speed":3}}`,
	} {
		if rec := tuner.do(http.MethodPost, path, body); rec.Code != http.StatusBadRequest {
			t.Fatalf("%s: %d %s", body, rec.Code, rec.Body.String())
		}
	}

	// A D2 persistent slab runs as D3.
	body := `{"route":` + sampleRoute + `,
		"problems":[{"problem_type":"Persistent slab","size":"D2","cells":["NE:ALP","N:BTL"]}],
		"model":{"alpha_d3_deg":18,"max_z_delta_d3_m":15,"track_buffer_m":20}}`
	if rec := tuner.do(http.MethodPost, path, body); rec.Code != http.StatusAccepted {
		t.Fatalf("start: %d %s", rec.Code, rec.Body.String())
	}
	got := waitRunout(t, tuner, path)
	if got.Status != "done" {
		t.Fatalf("got %+v", got)
	}
	asked := fake.asked[len(fake.asked)-1]
	if asked.Model.TrackBufferM != 20 || len(asked.Runs) != 1 || asked.Runs[0].MaxZDeltaM != 15 ||
		asked.Runs[0].AlphaDeg != 18 || fmt.Sprint(asked.Runs[0].Aspects) != "[N NE]" {
		t.Fatalf("asked %+v", asked)
	}
	var answer struct {
		Rules    string            `json:"rules"`
		Model    runout.Model      `json:"model"`
		Findings []json.RawMessage `json:"findings"`
	}
	_ = json.Unmarshal(tuner.do(http.MethodGet, path, "").Body.Bytes(), &answer)
	if answer.Rules != "avoid" || answer.Model.AlphaD3Deg != 18 || len(answer.Findings) == 0 {
		t.Fatalf("answer %+v", answer)
	}

	// A trip's run sends no filters; Vertex always sends them, on unless
	// the body turns them off. Each problem is a run, and its paths say so.
	if asked.Filters == nil || *asked.Filters != runout.AllFilters {
		t.Fatalf("filters %+v", asked.Filters)
	}
	two := `{"route":` + sampleRoute + `,"problems":[
		{"problem_type":"Wind slab","size":"D2","cells":["N:ALP"]},
		{"problem_type":"Persistent slab","size":"D3","cells":["E:ALP","SE:BTL"]}],
		"filters":{"aspects":false,"reach_track":false}}`
	if rec := tuner.do(http.MethodPost, path, two); rec.Code != http.StatusAccepted {
		t.Fatalf("two problems: %d %s", rec.Code, rec.Body.String())
	}
	waitRunout(t, tuner, path)
	asked = fake.asked[len(fake.asked)-1]
	want := runout.AllFilters
	want.Aspects, want.ReachTrack = false, false
	if len(asked.Runs) != 2 || asked.Filters == nil || *asked.Filters != want {
		t.Fatalf("two problems asked %+v, filters %+v", asked.Runs, asked.Filters)
	}
	var layered struct {
		Paths struct {
			Features []struct {
				Properties struct {
					Problems []int `json:"problems"`
				} `json:"properties"`
			} `json:"features"`
		} `json:"paths"`
	}
	_ = json.Unmarshal(tuner.do(http.MethodGet, path, "").Body.Bytes(), &layered)
	if f := layered.Paths.Features; len(f) != 2 || fmt.Sprint(f[0].Properties.Problems) != "[0]" || fmt.Sprint(f[1].Properties.Problems) != "[1]" {
		t.Fatalf("paths %+v", layered.Paths)
	}

	// No AvaFrame or com1DFA service: asking for one, or for an unknown
	// engine, is a 400.
	for _, engine := range []string{"avaframe", "com1dfa", "snowball"} {
		withEngine := strings.Replace(body, `{"route":`, `{"engine":"`+engine+`","route":`, 1)
		if rec := tuner.do(http.MethodPost, path, withEngine); rec.Code != http.StatusBadRequest {
			t.Fatalf("engine %s: %d %s", engine, rec.Code, rec.Body.String())
		}
	}
}

// With an AvaFrame service, Vertex runs it when asked, and says so.
func TestVertexAvaFrame(t *testing.T) {
	q := setupTestDB(t)
	flowpy, avaframe := &fakeRunout{}, &fakeRunout{}
	h := httpapi.NewRouter(q, nil, httpapi.Layers{}, httpapi.Options{
		AllowedOrigins: []string{"http://localhost:5173"},
		AllowSignup:    true,
		Mailer:         inbox,
		Runout:         flowpy,
		AvaFrame:       avaframe,
		RunoutTuners:   []string{"tuner"},
	})
	const path = "/api/vertex/run"
	tuner, _ := signUp(t, h, "tuner@example.com", "tuner")
	var me struct {
		Features struct {
			AvaFrame bool `json:"avaframe"`
		} `json:"features"`
	}
	_ = json.Unmarshal(tuner.do(http.MethodGet, "/api/me", "").Body.Bytes(), &me)
	if !me.Features.AvaFrame {
		t.Fatal("features.avaframe is false")
	}
	body := `{"engine":"avaframe","route":` + sampleRoute + `,"problems":[{"problem_type":"Wind slab","size":"D2","cells":["N:ALP"]}]}`
	if rec := tuner.do(http.MethodPost, path, body); rec.Code != http.StatusAccepted {
		t.Fatalf("start: %d %s", rec.Code, rec.Body.String())
	}
	waitRunout(t, tuner, path)
	if avaframe.calls() != 1 || flowpy.calls() != 0 {
		t.Fatalf("avaframe %d calls, flowpy %d", avaframe.calls(), flowpy.calls())
	}
	var answer struct {
		Engine string `json:"engine"`
	}
	_ = json.Unmarshal(tuner.do(http.MethodGet, path, "").Body.Bytes(), &answer)
	if answer.Engine != "avaframe" {
		t.Fatalf("engine %q", answer.Engine)
	}
}

// With a com1DFA service, Vertex runs it when asked, sends it the dfa
// settings (the defaults for any left out), and answers them.
func TestVertexCom1DFA(t *testing.T) {
	q := setupTestDB(t)
	flowpy, com1dfa := &fakeRunout{}, &fakeRunout{}
	h := httpapi.NewRouter(q, nil, httpapi.Layers{}, httpapi.Options{
		AllowedOrigins: []string{"http://localhost:5173"},
		AllowSignup:    true,
		Mailer:         inbox,
		Runout:         flowpy,
		Com1DFA:        com1dfa,
		RunoutTuners:   []string{"tuner"},
	})
	const path = "/api/vertex/run"
	tuner, _ := signUp(t, h, "tuner@example.com", "tuner")
	var me struct {
		Features struct {
			AvaFrame bool `json:"avaframe"`
			Com1DFA  bool `json:"com1dfa"`
		} `json:"features"`
	}
	_ = json.Unmarshal(tuner.do(http.MethodGet, "/api/me", "").Body.Bytes(), &me)
	if !me.Features.Com1DFA || me.Features.AvaFrame {
		t.Fatalf("features %+v", me.Features)
	}
	problems := `"problems":[{"problem_type":"Wind slab","size":"D2","cells":["N:ALP"]}]`
	for _, bad := range []string{
		`{"engine":"com1dfa","route":` + sampleRoute + `,` + problems + `,"dfa":{"mu":3}}`,
		`{"engine":"com1dfa","route":` + sampleRoute + `,` + problems + `,"dfa":{"friction_model":"wetSnow"}}`,
		`{"engine":"com1dfa","route":` + sampleRoute + `,` + problems + `,"dfa":{"entrainment":true}}`,
		`{"engine":"flowpy","route":` + sampleRoute + `,` + problems + `,"dfa":{"mu":0.2}}`,
	} {
		if rec := tuner.do(http.MethodPost, path, bad); rec.Code != http.StatusBadRequest {
			t.Fatalf("%s: %d %s", bad, rec.Code, rec.Body.String())
		}
	}
	body := `{"engine":"com1dfa","route":` + sampleRoute + `,` + problems + `,"dfa":{"friction_model":"Voellmy","xsi":2000}}`
	if rec := tuner.do(http.MethodPost, path, body); rec.Code != http.StatusAccepted {
		t.Fatalf("start: %d %s", rec.Code, rec.Body.String())
	}
	waitRunout(t, tuner, path)
	if com1dfa.calls() != 1 || flowpy.calls() != 0 {
		t.Fatalf("com1dfa %d calls, flowpy %d", com1dfa.calls(), flowpy.calls())
	}
	want := runout.DefaultDFA
	want.FrictionModel, want.Xsi = "Voellmy", 2000
	com1dfa.mu.Lock()
	asked := com1dfa.asked[0]
	com1dfa.mu.Unlock()
	if asked.DFA == nil || *asked.DFA != want {
		t.Fatalf("asked dfa %+v", asked.DFA)
	}
	var answer struct {
		Engine     string      `json:"engine"`
		DFA        *runout.DFA `json:"dfa"`
		DefaultDFA *runout.DFA `json:"default_dfa"`
	}
	_ = json.Unmarshal(tuner.do(http.MethodGet, path, "").Body.Bytes(), &answer)
	if answer.Engine != "com1dfa" || answer.DFA == nil || *answer.DFA != want ||
		answer.DefaultDFA == nil || *answer.DefaultDFA != runout.DefaultDFA {
		t.Fatalf("answer %+v", answer)
	}
}
