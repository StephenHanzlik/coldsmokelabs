package httpapi_test

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"testing"
)

func TestShareTrip(t *testing.T) {
	q, pool := setupSeededDB(t)
	ctx := context.Background()
	h := newRouter(q)
	owner, _ := signUp(t, h, "owner@example.org", "sharer")
	member, memberPr := signUp(t, h, "member@example.org", "member")
	stranger, _ := signUp(t, h, "stranger@example.org", "stranger")

	rec := owner.do(http.MethodPost, "/api/trips", `{"title":"Red Lady Bowl","state":"CO","avalanche_center":"caic","avalanche_zone":"zone-1","start_date":"2026-12-05","start_time":"06:30"}`)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create trip: %d %s", rec.Code, rec.Body.String())
	}
	var trip struct {
		ID string `json:"id"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &trip)
	share := "/api/trips/" + trip.ID + "/share"
	if _, err := pool.Exec(ctx, "INSERT INTO trip_members (trip_id, user_id) VALUES ($1, $2)", trip.ID, memberPr.ID); err != nil {
		t.Fatal(err)
	}

	communityCount := func() int {
		t.Helper()
		var trips []sharedTrip
		rec := stranger.do(http.MethodGet, "/api/community/trips", "")
		if err := json.Unmarshal(rec.Body.Bytes(), &trips); err != nil {
			t.Fatal(err)
		}
		n := 0
		for _, tr := range trips {
			if tr.ID == trip.ID {
				n++
			}
		}
		return n
	}

	// Private to start with.
	if rec := owner.do(http.MethodGet, share, ""); rec.Code != http.StatusOK || strings.TrimSpace(rec.Body.String()) != "null" {
		t.Fatalf("new trip's share: %d %s", rec.Code, rec.Body.String())
	}

	body := `{"danger_level":3,"party":3,"problems":[{"type":"Wind slab","cells":["NE:ALP","E:ALP"]}],"excerpt":"Turned at the bench."}`

	// Not until it's submitted.
	if rec := owner.do(http.MethodPut, share, body); rec.Code != http.StatusConflict {
		t.Fatalf("share before submitting: %d %s", rec.Code, rec.Body.String())
	}
	// Nor while the reflection is still being written.
	if rec := owner.do(http.MethodPatch, "/api/trips/"+trip.ID+"/status", `{"status":"reflect"}`); rec.Code != http.StatusOK {
		t.Fatalf("to Reflect: %d", rec.Code)
	}
	if rec := owner.do(http.MethodPut, share, body); rec.Code != http.StatusConflict {
		t.Fatalf("share in Reflect: %d %s", rec.Code, rec.Body.String())
	}
	if rec := owner.do(http.MethodPatch, "/api/trips/"+trip.ID+"/status", `{"status":"submitted"}`); rec.Code != http.StatusOK {
		t.Fatalf("submit: %d", rec.Code)
	}

	// Only the owner can share; a member can see it, a stranger can't reach it.
	if rec := member.do(http.MethodPut, share, body); rec.Code != http.StatusForbidden {
		t.Errorf("member shares: %d", rec.Code)
	}
	if rec := stranger.do(http.MethodPut, share, body); rec.Code != http.StatusNotFound {
		t.Errorf("stranger shares: %d", rec.Code)
	}

	// Bad summaries are refused.
	for _, bad := range []string{
		`{"danger_level":0}`,
		`{"danger_level":6}`,
		`{"party":0}`,
		`{"party":51}`,
		`{"excerpt":"` + strings.Repeat("é", 2001) + `"}`,
		`{"problems":[{"type":"","cells":[]}]}`,
		`not json`,
	} {
		if rec := owner.do(http.MethodPut, share, bad); rec.Code != http.StatusBadRequest {
			t.Errorf("PUT %.40s: %d, want 400", bad, rec.Code)
		}
	}

	rec = owner.do(http.MethodPut, share, body)
	if rec.Code != http.StatusOK {
		t.Fatalf("share: %d %s", rec.Code, rec.Body.String())
	}
	var first struct {
		Code        string `json:"code"`
		SharedAt    string `json:"shared_at"`
		DangerLevel int    `json:"danger_level"`
		Party       int    `json:"party"`
		Excerpt     string `json:"excerpt"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &first)
	if !strings.HasPrefix(first.Code, "C-") || first.DangerLevel != 3 || first.Party != 3 || first.Excerpt != "Turned at the bench." {
		t.Fatalf("share: %s", rec.Body.String())
	}
	if communityCount() != 1 {
		t.Fatal("shared trip isn't on Community")
	}
	if rec := member.do(http.MethodGet, share, ""); rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), first.Code) {
		t.Errorf("member reads share: %d %s", rec.Code, rec.Body.String())
	}

	// Refreshing the summary keeps its code and share time.
	rec = owner.do(http.MethodPut, share, `{"party":4,"excerpt":"New lesson."}`)
	var again struct {
		Code     string `json:"code"`
		SharedAt string `json:"shared_at"`
		Excerpt  string `json:"excerpt"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &again)
	if again.Code != first.Code || again.SharedAt != first.SharedAt || again.Excerpt != "New lesson." {
		t.Errorf("refresh: %+v, first %+v", again, first)
	}

	// Only the owner makes it private, and then it's gone from Community.
	if rec := member.do(http.MethodDelete, share, ""); rec.Code != http.StatusForbidden {
		t.Errorf("member unshares: %d", rec.Code)
	}
	if rec := owner.do(http.MethodDelete, share, ""); rec.Code != http.StatusNoContent {
		t.Fatalf("unshare: %d", rec.Code)
	}
	if communityCount() != 0 {
		t.Fatal("private trip still on Community")
	}
	if rec := owner.do(http.MethodGet, share, ""); strings.TrimSpace(rec.Body.String()) != "null" {
		t.Errorf("after unshare: %s", rec.Body.String())
	}
	// Making a private trip private again is fine.
	if rec := owner.do(http.MethodDelete, share, ""); rec.Code != http.StatusNoContent {
		t.Errorf("second unshare: %d", rec.Code)
	}

	// Sharing again gives it a new code.
	rec = owner.do(http.MethodPut, share, body)
	var third struct {
		Code string `json:"code"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &third)
	if rec.Code != http.StatusOK || third.Code == first.Code {
		t.Errorf("reshare: %d %s", rec.Code, rec.Body.String())
	}

	// A trip moved back out of Reflect drops off Community but keeps its share.
	owner.do(http.MethodPatch, "/api/trips/"+trip.ID+"/status", `{"status":"tour"}`)
	if communityCount() != 0 {
		t.Error("trip back in Tour is still on Community")
	}
}
