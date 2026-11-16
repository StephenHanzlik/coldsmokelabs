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

	rec := owner.do(http.MethodPost, "/api/trips", `{"title":"Red Lady Bowl","state":"CO"}`)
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

	body := `{"zone":"","danger":"","party":3,"problems":[{"type":"Wind slab","cells":["NE:ALP","E:ALP"]}],"excerpt":"Turned at the bench."}`

	// Set to share before it's debriefed: kept, but not on Community yet,
	// and each save until then moves its share time up.
	rec = owner.do(http.MethodPut, share, body)
	if rec.Code != http.StatusOK {
		t.Fatalf("share before debrief: %d %s", rec.Code, rec.Body.String())
	}
	var early struct {
		Code string `json:"code"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &early)
	if communityCount() != 0 {
		t.Fatal("trip still in Ride is on Community")
	}
	if _, err := pool.Exec(ctx, "UPDATE trip_shares SET shared_at = now() - interval '2 days' WHERE trip_id = $1", trip.ID); err != nil {
		t.Fatal(err)
	}
	owner.do(http.MethodPut, share, body)
	var stamped bool
	_ = pool.QueryRow(ctx, "SELECT shared_at > now() - interval '1 minute' FROM trip_shares WHERE trip_id = $1", trip.ID).Scan(&stamped)
	if !stamped {
		t.Error("a save before the debrief kept the old share time")
	}
	owner.do(http.MethodDelete, share, "")
	if rec := owner.do(http.MethodPatch, "/api/trips/"+trip.ID+"/status", `{"status":"debriefed"}`); rec.Code != http.StatusOK {
		t.Fatalf("debrief: %d", rec.Code)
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
		Code     string `json:"code"`
		SharedAt string `json:"shared_at"`
		Party    int    `json:"party"`
		Excerpt  string `json:"excerpt"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &first)
	if !strings.HasPrefix(first.Code, "C-") || first.Code == early.Code || first.Party != 3 || first.Excerpt != "Turned at the bench." {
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

	// A trip moved back out of Debrief drops off Community but keeps its
	// share, and comes back when it's debriefed again.
	owner.do(http.MethodPatch, "/api/trips/"+trip.ID+"/status", `{"status":"active"}`)
	if communityCount() != 0 {
		t.Error("trip back in Ride is still on Community")
	}
	owner.do(http.MethodPatch, "/api/trips/"+trip.ID+"/status", `{"status":"debriefed"}`)
	if communityCount() != 1 {
		t.Error("re-debriefed trip isn't back on Community")
	}
}
