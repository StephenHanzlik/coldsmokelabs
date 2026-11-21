package httpapi_test

import (
	"context"
	"encoding/json"
	"net/http"
	"testing"
)

func TestDeleteAccount(t *testing.T) {
	q, pool := setupSeededDB(t)
	ctx := context.Background()
	h := newRouter(q)
	leaver, leaverPr := signUp(t, h, "leaver@example.com", "leaver")
	friend, _ := signUp(t, h, "friend@example.com", "friend")

	newTrip := func(c *client, title string) string {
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
	entry := func(c *client, path, body string) {
		t.Helper()
		if rec := c.do(http.MethodPost, path, body); rec.Code != http.StatusCreated {
			t.Fatalf("POST %s: %d %s", path, rec.Code, rec.Body.String())
		}
	}

	// The leaver's own trip, routed, recorded, submitted, and shared.
	own := newTrip(leaver, "Leaver's Trip")
	ownBase := "/api/trips/" + own
	if rec := leaver.do(http.MethodPut, ownBase+"/routes/planned", `{"file_name":"plan.gpx","geojson":`+sampleRoute+`}`); rec.Code != http.StatusOK {
		t.Fatalf("PUT route: %d %s", rec.Code, rec.Body.String())
	}
	entry(leaver, ownBase+"/observations", `{"observation_type":"general","notes":"Mine"}`)
	leaver.do(http.MethodPatch, ownBase+"/status", `{"status":"submitted"}`)
	if rec := leaver.do(http.MethodPut, ownBase+"/share", `{"excerpt":"Shared."}`); rec.Code != http.StatusOK {
		t.Fatalf("PUT share: %d %s", rec.Code, rec.Body.String())
	}

	// A friend's trip the leaver belongs to and wrote entries on.
	theirs := newTrip(friend, "Friend's Trip")
	theirBase := "/api/trips/" + theirs
	if _, err := pool.Exec(ctx, "INSERT INTO trip_members (trip_id, user_id) VALUES ($1, $2)", theirs, leaverPr.ID); err != nil {
		t.Fatal(err)
	}
	entry(leaver, theirBase+"/observations", `{"observation_type":"general","notes":"Leaver's note"}`)
	entry(leaver, theirBase+"/snow-tests", `{"test_type":"compression_test"}`)
	entry(friend, theirBase+"/observations", `{"observation_type":"general","notes":"Friend's note"}`)

	// The username must be typed exactly, and the password must be right.
	if rec := leaver.do(http.MethodDelete, "/api/me", `{"username":"Leaver","current_password":"`+testPassword+`"}`); rec.Code != http.StatusBadRequest {
		t.Errorf("wrong username: got %d, want 400", rec.Code)
	}
	if rec := leaver.do(http.MethodDelete, "/api/me", `{"username":"leaver","current_password":"not the password"}`); rec.Code != http.StatusForbidden {
		t.Errorf("wrong password: got %d, want 403", rec.Code)
	}
	if rec := leaver.do(http.MethodGet, "/api/me", ""); rec.Code != http.StatusOK {
		t.Fatalf("a refused delete changed something: %d", rec.Code)
	}

	if rec := leaver.do(http.MethodDelete, "/api/me", `{"username":" leaver ","current_password":"`+testPassword+`"}`); rec.Code != http.StatusNoContent {
		t.Fatalf("DELETE /api/me: got %d %s", rec.Code, rec.Body.String())
	}
	if leaver.cookie != nil {
		t.Error("the session cookie wasn't cleared")
	}

	// Signed out, and the account can't sign back in.
	gone := &client{t: t, h: h}
	if rec := gone.do(http.MethodPost, "/api/auth/login", `{"email":"leaver@example.com","password":"`+testPassword+`"}`); rec.Code == http.StatusOK {
		t.Error("the deleted account could still sign in")
	}

	count := func(sql string, args ...any) int {
		t.Helper()
		var n int
		if err := pool.QueryRow(ctx, sql, args...).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	for what, n := range map[string]int{
		"user":          count("SELECT count(*) FROM users WHERE id = $1", leaverPr.ID),
		"sessions":      count("SELECT count(*) FROM sessions WHERE user_id = $1", leaverPr.ID),
		"own trips":     count("SELECT count(*) FROM trips WHERE id = $1", own),
		"own share":     count("SELECT count(*) FROM trip_shares WHERE trip_id = $1", own),
		"own routes":    count("SELECT count(*) FROM trip_routes WHERE trip_id = $1", own),
		"observations":  count("SELECT count(*) FROM observations WHERE created_by = $1", leaverPr.ID),
		"snow tests":    count("SELECT count(*) FROM snow_profile_tests WHERE created_by = $1", leaverPr.ID),
		"memberships":   count("SELECT count(*) FROM trip_members WHERE user_id = $1", leaverPr.ID),
		"emailed codes": count("SELECT count(*) FROM email_codes WHERE email = 'leaver@example.com'"),
	} {
		if n != 0 {
			t.Errorf("%s left after delete: %d", what, n)
		}
	}

	// The friend's trip and the friend's own entry stay.
	if rec := friend.do(http.MethodGet, theirBase, ""); rec.Code != http.StatusOK {
		t.Errorf("friend's trip: %d", rec.Code)
	}
	var obs []struct {
		Notes string `json:"notes"`
	}
	rec := friend.do(http.MethodGet, theirBase+"/observations", "")
	_ = json.Unmarshal(rec.Body.Bytes(), &obs)
	if len(obs) != 1 || obs[0].Notes != "Friend's note" {
		t.Errorf("friend's observations after delete: %+v", obs)
	}
}
