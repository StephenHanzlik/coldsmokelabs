package httpapi_test

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"testing"
)

// The checks on field record entries and reflections that match the
// schema's constraints: a body the API accepts is a row the database takes,
// and anything else is a 400, never a 500.
func TestEntryAndReflectionChecks(t *testing.T) {
	q, _ := setupSeededDB(t)
	h := newRouter(q)
	owner, _ := signUp(t, h, "checker@example.com", "checker")

	rec := owner.do(http.MethodPost, "/api/trips", `{"title":"Checks","state":"CO","avalanche_center":"caic","avalanche_zone":"zone-1","start_date":"2026-12-05","start_time":"06:30"}`)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create trip: %d %s", rec.Code, rec.Body.String())
	}
	var trip struct {
		ID string `json:"id"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &trip)
	base := "/api/trips/" + trip.ID

	for _, c := range []struct{ path, body string }{
		{"/observations", `{"observation_type":"weather","latitude":38.9}`},
		{"/observations", `{"observation_type":"weather","latitude":91,"longitude":-107}`},
		{"/observations", `{"observation_type":"weather","latitude":38.9,"longitude":-181}`},
		{"/observations", `{"observation_type":"weather","elevation_m":10000}`},
		{"/observations", `{"observation_type":"weather","data":[1]}`},
		{"/observations", `{"observation_type":"weather","data":"note"}`},
		{"/snow-tests", `{"test_type":"other","longitude":-107}`},
		{"/snow-tests", `{"test_type":"other","aspect":"north"}`},
		{"/snow-tests", `{"test_type":"other","slope_angle_deg":95}`},
		{"/snow-tests", `{"test_type":"other","slope_angle_deg":-1}`},
		{"/snow-tests", `{"test_type":"other","results":[]}`},
		{"/observations", `{"observation_type":"general","notes":"` + strings.Repeat("x", 300<<10) + `"}`},
	} {
		if rec := owner.do(http.MethodPost, base+c.path, c.body); rec.Code != http.StatusBadRequest {
			t.Errorf("POST %s %.60s: got %d, want 400 (%s)", c.path, c.body, rec.Code, rec.Body.String())
		}
	}

	// JSON null and empty values count as missing.
	rec = owner.do(http.MethodPost, base+"/observations", `{"observation_type":"general","notes":"n","data":null}`)
	if rec.Code != http.StatusCreated || !strings.Contains(rec.Body.String(), `"data":{}`) {
		t.Errorf("null data: %d %s", rec.Code, rec.Body.String())
	}
	rec = owner.do(http.MethodPost, base+"/snow-tests", `{"test_type":"other","aspect":"","results":null,"latitude":38.9,"longitude":-107,"elevation_m":3400,"slope_angle_deg":38}`)
	if rec.Code != http.StatusCreated || !strings.Contains(rec.Body.String(), `"aspect":null`) || !strings.Contains(rec.Body.String(), `"results":{}`) {
		t.Errorf("empty aspect and null results: %d %s", rec.Code, rec.Body.String())
	}
	var test struct {
		ID        string `json:"id"`
		UpdatedAt string `json:"updated_at"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &test)

	// An edit is checked the same way, and moves updated_at.
	if rec := owner.do(http.MethodPut, base+"/snow-tests/"+test.ID, `{"test_type":"other","aspect":"UP"}`); rec.Code != http.StatusBadRequest {
		t.Errorf("edit with a bad aspect: got %d, want 400", rec.Code)
	}
	rec = owner.do(http.MethodPut, base+"/snow-tests/"+test.ID, `{"test_type":"other","aspect":"NE"}`)
	var edited struct {
		Aspect    string `json:"aspect"`
		UpdatedAt string `json:"updated_at"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &edited)
	if rec.Code != http.StatusOK || edited.Aspect != "NE" || edited.UpdatedAt == test.UpdatedAt {
		t.Errorf("edit: %d %s (updated_at was %s)", rec.Code, rec.Body.String(), test.UpdatedAt)
	}

	// Decision reflections are a list.
	if rec := owner.do(http.MethodPut, base+"/reflection", `{"summary":"s","decision_reflections":{"a":1}}`); rec.Code != http.StatusBadRequest {
		t.Errorf("object decision_reflections: got %d, want 400", rec.Code)
	}
	rec = owner.do(http.MethodPut, base+"/reflection", `{"summary":"s","decision_reflections":null}`)
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"decision_reflections":[]`) {
		t.Errorf("null decision_reflections: %d %s", rec.Code, rec.Body.String())
	}
}

// A user's trip list: their own and the ones they're a member of, newest
// first, each once.
func TestListTripsIncludesMemberships(t *testing.T) {
	q, pool := setupSeededDB(t)
	ctx := context.Background()
	h := newRouter(q)
	owner, ownerPr := signUp(t, h, "lister@example.com", "lister")
	friend, _ := signUp(t, h, "lent@example.com", "lent")

	create := func(c *client, title string) string {
		t.Helper()
		rec := c.do(http.MethodPost, "/api/trips", `{"title":"`+title+`","state":"CO","avalanche_center":"caic","avalanche_zone":"zone-1","start_date":"2026-12-05","start_time":"06:30"}`)
		if rec.Code != http.StatusCreated {
			t.Fatalf("create trip: %d %s", rec.Code, rec.Body.String())
		}
		var trip struct {
			ID string `json:"id"`
		}
		_ = json.Unmarshal(rec.Body.Bytes(), &trip)
		return trip.ID
	}
	create(owner, "First")
	shared := create(friend, "Friend's")
	create(owner, "Second")
	create(friend, "Not shared")
	if _, err := pool.Exec(ctx, "INSERT INTO trip_members (trip_id, user_id) VALUES ($1, $2)", shared, ownerPr.ID); err != nil {
		t.Fatal(err)
	}
	// An owner listed as a member of their own trip still sees it once.
	if _, err := pool.Exec(ctx, "INSERT INTO trip_members (trip_id, user_id) SELECT id, owner_id FROM trips WHERE title = 'First'"); err != nil {
		t.Fatal(err)
	}

	rec := owner.do(http.MethodGet, "/api/trips", "")
	var trips []struct {
		Title string `json:"title"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &trips)
	var titles []string
	for _, tr := range trips {
		titles = append(titles, tr.Title)
	}
	if got := strings.Join(titles, ", "); got != "Second, Friend's, First" {
		t.Errorf("trips: got %q, want newest first: Second, Friend's, First", got)
	}
}
