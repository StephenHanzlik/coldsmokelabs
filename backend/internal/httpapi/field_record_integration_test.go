package httpapi_test

import (
	"encoding/json"
	"net/http"
	"testing"
	"time"
)

// Editing and deleting entries in a trip's field record: observations (and
// field notes, which are observations) and snow tests (and profiles).
func TestEditAndDeleteFieldRecordEntries(t *testing.T) {
	q, _ := setupSeededDB(t)
	h := newRouter(q)
	owner, _ := signUp(t, h, "recorder@example.com", "recorder")
	stranger, _ := signUp(t, h, "nosy@example.com", "nosy")

	newTrip := func(title string) string {
		t.Helper()
		rec := owner.do(http.MethodPost, "/api/trips", `{"title":"`+title+`","state":"CO","avalanche_center":"caic","avalanche_zone":"zone-1","start_date":"2026-12-05","start_time":"06:30"}`)
		if rec.Code != http.StatusCreated {
			t.Fatalf("create trip: %d %s", rec.Code, rec.Body.String())
		}
		var trip struct {
			ID string `json:"id"`
		}
		_ = json.Unmarshal(rec.Body.Bytes(), &trip)
		return trip.ID
	}
	base := "/api/trips/" + newTrip("Field Record Trip")
	otherBase := "/api/trips/" + newTrip("Another Trip")

	type entry struct {
		ID              string   `json:"id"`
		ObservationType string   `json:"observation_type"`
		ObservedAt      string   `json:"observed_at"`
		RecordedAt      string   `json:"recorded_at"`
		TestType        string   `json:"test_type"`
		Notes           *string  `json:"notes"`
		Latitude        *float64 `json:"latitude"`
		Aspect          *string  `json:"aspect"`
	}
	decode := func(body []byte) entry {
		var e entry
		if err := json.Unmarshal(body, &e); err != nil {
			t.Fatalf("decode: %v", err)
		}
		return e
	}

	// --- Observations ---
	rec := owner.do(http.MethodPost, base+"/observations",
		`{"observation_type":"avalanche","observed_at":"2026-02-20T16:00:00Z","notes":"Small slide","latitude":38.9,"longitude":-107.0}`)
	if rec.Code != http.StatusCreated {
		t.Fatalf("POST observation: %d %s", rec.Code, rec.Body.String())
	}
	obs := decode(rec.Body.Bytes())

	rec = owner.do(http.MethodPut, base+"/observations/"+obs.ID,
		`{"observation_type":"red_flag","notes":"Shooting cracks"}`)
	if rec.Code != http.StatusOK {
		t.Fatalf("PUT observation: %d %s", rec.Code, rec.Body.String())
	}
	edited := decode(rec.Body.Bytes())
	if edited.ObservationType != "red_flag" || edited.Notes == nil || *edited.Notes != "Shooting cracks" {
		t.Errorf("PUT observation: got %+v", edited)
	}
	// No time sent keeps the entry's own; a point left out is cleared.
	if edited.ObservedAt != obs.ObservedAt {
		t.Errorf("observed_at: got %s, want %s kept", edited.ObservedAt, obs.ObservedAt)
	}
	if edited.Latitude != nil {
		t.Errorf("latitude: got %v, want cleared", *edited.Latitude)
	}
	rec = owner.do(http.MethodPut, base+"/observations/"+obs.ID,
		`{"observation_type":"red_flag","observed_at":"2026-02-20T17:30:00Z","notes":"Shooting cracks"}`)
	if got, _ := time.Parse(time.RFC3339, decode(rec.Body.Bytes()).ObservedAt); !got.Equal(time.Date(2026, 2, 20, 17, 30, 0, 0, time.UTC)) {
		t.Errorf("observed_at after a new time: got %s", got)
	}

	for name, c := range map[string]struct {
		who  *client
		path string
		body string
		want int
	}{
		"bad type":      {owner, base + "/observations/" + obs.ID, `{"observation_type":"nope"}`, http.StatusBadRequest},
		"bad time":      {owner, base + "/observations/" + obs.ID, `{"observation_type":"general","observed_at":"soon"}`, http.StatusBadRequest},
		"other trip":    {owner, otherBase + "/observations/" + obs.ID, `{"observation_type":"general"}`, http.StatusNotFound},
		"stranger":      {stranger, base + "/observations/" + obs.ID, `{"observation_type":"general"}`, http.StatusNotFound},
		"bad entry id":  {owner, base + "/observations/not-a-uuid", `{"observation_type":"general"}`, http.StatusNotFound},
		"missing entry": {owner, base + "/observations/7e570000-0000-0000-0000-00000000dead", `{"observation_type":"general"}`, http.StatusNotFound},
	} {
		if rec := c.who.do(http.MethodPut, c.path, c.body); rec.Code != c.want {
			t.Errorf("PUT %s: got %d, want %d (%s)", name, rec.Code, c.want, rec.Body.String())
		}
	}

	// --- Snow tests ---
	rec = owner.do(http.MethodPost, base+"/snow-tests",
		`{"test_type":"extended_column_test","recorded_at":"2026-02-20T18:00:00Z","aspect":"N","results":{"result":"ECTP 14"},"observation_id":"`+obs.ID+`"}`)
	if rec.Code != http.StatusCreated {
		t.Fatalf("POST snow test: %d %s", rec.Code, rec.Body.String())
	}
	test := decode(rec.Body.Bytes())
	rec = owner.do(http.MethodPut, base+"/snow-tests/"+test.ID,
		`{"test_type":"compression_test","aspect":"NE","results":{"result":"CT 18 Q2"}}`)
	if rec.Code != http.StatusOK {
		t.Fatalf("PUT snow test: %d %s", rec.Code, rec.Body.String())
	}
	editedTest := decode(rec.Body.Bytes())
	if editedTest.TestType != "compression_test" || editedTest.Aspect == nil || *editedTest.Aspect != "NE" || editedTest.RecordedAt != test.RecordedAt {
		t.Errorf("PUT snow test: got %+v", editedTest)
	}
	if rec := owner.do(http.MethodPut, otherBase+"/snow-tests/"+test.ID, `{"test_type":"other"}`); rec.Code != http.StatusNotFound {
		t.Errorf("PUT snow test on another trip: got %d, want 404", rec.Code)
	}
	if rec := stranger.do(http.MethodDelete, base+"/snow-tests/"+test.ID, ""); rec.Code != http.StatusNotFound {
		t.Errorf("stranger DELETE snow test: got %d, want 404", rec.Code)
	}

	// --- Deleting ---
	// The test was tied to the observation; deleting the observation leaves it.
	if rec := owner.do(http.MethodDelete, otherBase+"/observations/"+obs.ID, ""); rec.Code != http.StatusNotFound {
		t.Errorf("DELETE observation on another trip: got %d, want 404", rec.Code)
	}
	if rec := owner.do(http.MethodDelete, base+"/observations/"+obs.ID, ""); rec.Code != http.StatusNoContent {
		t.Fatalf("DELETE observation: %d %s", rec.Code, rec.Body.String())
	}
	if rec := owner.do(http.MethodDelete, base+"/observations/"+obs.ID, ""); rec.Code != http.StatusNotFound {
		t.Errorf("second DELETE observation: got %d, want 404", rec.Code)
	}
	countOf := func(path string) int {
		t.Helper()
		var list []entry
		_ = json.Unmarshal(owner.do(http.MethodGet, path, "").Body.Bytes(), &list)
		return len(list)
	}
	if n := countOf(base + "/observations"); n != 0 {
		t.Errorf("observations after delete: %d, want 0", n)
	}
	if n := countOf(base + "/snow-tests"); n != 1 {
		t.Errorf("snow tests after deleting the observation: %d, want 1", n)
	}
	if rec := owner.do(http.MethodDelete, base+"/snow-tests/"+test.ID, ""); rec.Code != http.StatusNoContent {
		t.Fatalf("DELETE snow test: %d %s", rec.Code, rec.Body.String())
	}
	if n := countOf(base + "/snow-tests"); n != 0 {
		t.Errorf("snow tests after delete: %d, want 0", n)
	}
}
