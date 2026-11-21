package httpapi_test

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"
)

func TestPlanDraftSync(t *testing.T) {
	q := setupTestDB(t)
	h := newRouter(q)
	owner, _ := signUp(t, h, "planner@example.org", "planner")
	other, _ := signUp(t, h, "nosy@example.org", "nosy")

	rec := owner.do(http.MethodPost, "/api/trips", `{"title":"Plan sync","state":"CO","avalanche_center":"caic","avalanche_zone":"zone-1","start_date":"2026-12-05","start_time":"06:30"}`)
	var trip struct {
		ID string `json:"id"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &trip)
	path := "/api/trips/" + trip.ID + "/plan/draft"

	if rec := owner.do(http.MethodGet, path, ""); rec.Code != http.StatusOK || strings.TrimSpace(rec.Body.String()) != "null" {
		t.Fatalf("no draft yet: %d %s", rec.Code, rec.Body.String())
	}
	rec = owner.do(http.MethodPut, path, `{"form":{"route":"Skin the trail"},"saved_at":"2026-11-14T10:00:00Z","signed_off_at":null}`)
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), "Skin the trail") {
		t.Fatalf("save: %d %s", rec.Code, rec.Body.String())
	}

	// An older save (a browser that hadn't synced) doesn't overwrite it.
	rec = owner.do(http.MethodPut, path, `{"form":{"route":"Stale"},"saved_at":"2026-11-14T09:00:00Z"}`)
	if !strings.Contains(rec.Body.String(), "Skin the trail") {
		t.Errorf("older save won: %s", rec.Body.String())
	}
	rec = owner.do(http.MethodPut, path, `{"form":{"route":"Second bench"},"saved_at":"2026-11-14T11:00:00Z","signed_off_at":"2026-11-14T11:00:00Z","snapshot":{"danger_level":2}}`)
	if !strings.Contains(rec.Body.String(), "Second bench") || !strings.Contains(rec.Body.String(), `"signed_off_at":"2026-11-14T11:00:00Z"`) {
		t.Errorf("newer save: %s", rec.Body.String())
	}

	for name, body := range map[string]string{
		"not an object": `{"form":[1,2],"saved_at":"2026-11-14T12:00:00Z"}`,
		"no saved_at":   `{"form":{}}`,
	} {
		if rec := owner.do(http.MethodPut, path, body); rec.Code != http.StatusBadRequest {
			t.Errorf("%s: got %d", name, rec.Code)
		}
	}
	if rec := other.do(http.MethodGet, path, ""); rec.Code != http.StatusNotFound {
		t.Errorf("someone else's draft: got %d", rec.Code)
	}
}

func TestPlanLockAndReopen(t *testing.T) {
	q := setupTestDB(t)
	h := newRouter(q)
	owner, _ := signUp(t, h, "locker@example.org", "locker")

	rec := owner.do(http.MethodPost, "/api/trips", `{"title":"Lock test","state":"CO","avalanche_center":"caic","avalanche_zone":"zone-1","start_date":"2026-12-05","start_time":"06:30"}`)
	var trip struct {
		ID string `json:"id"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &trip)
	path := "/api/trips/" + trip.ID + "/plan/draft"

	// A sign-off without the snapshot is refused.
	rec = owner.do(http.MethodPut, path, `{"form":{"route":"Bench"},"saved_at":"2026-11-14T10:00:00Z","signed_off_at":"2026-11-14T10:00:00Z"}`)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("sign-off without snapshot: %d %s", rec.Code, rec.Body.String())
	}

	rec = owner.do(http.MethodPut, path, `{"form":{"route":"Bench"},"saved_at":"2026-11-14T10:00:00Z","signed_off_at":"2026-11-14T10:00:00Z","snapshot":{"danger_level":3}}`)
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"danger_level":3`) {
		t.Fatalf("sign-off: %d %s", rec.Code, rec.Body.String())
	}

	// Locked: a later edit is ignored, and the stored plan answers.
	rec = owner.do(http.MethodPut, path, `{"form":{"route":"Changed"},"saved_at":"2026-11-14T12:00:00Z","signed_off_at":"2026-11-14T10:00:00Z","snapshot":{"danger_level":5}}`)
	if rec.Code != http.StatusOK || strings.Contains(rec.Body.String(), "Changed") || !strings.Contains(rec.Body.String(), `"danger_level":3`) {
		t.Fatalf("locked edit took effect: %d %s", rec.Code, rec.Body.String())
	}

	// Reopening needs a sign-off, and a reason is kept in the log.
	rec = owner.do(http.MethodPost, "/api/trips/"+trip.ID+"/plan/reopen", `{"note":"Wrong bail point"}`)
	if rec.Code != http.StatusOK || strings.Contains(rec.Body.String(), `"signed_off_at":"2026`) {
		t.Fatalf("reopen: %d %s", rec.Code, rec.Body.String())
	}
	if rec := owner.do(http.MethodPost, "/api/trips/"+trip.ID+"/plan/reopen", `{"note":"again"}`); rec.Code != http.StatusConflict {
		t.Errorf("second reopen: %d", rec.Code)
	}

	rec = owner.do(http.MethodGet, "/api/trips/"+trip.ID+"/plan/events", "")
	body := rec.Body.String()
	if rec.Code != http.StatusOK || !strings.Contains(body, `"kind":"signed_off"`) || !strings.Contains(body, `"note":"Wrong bail point"`) {
		t.Errorf("events: %d %s", rec.Code, body)
	}

	// Unlocked again: the edit lands.
	rec = owner.do(http.MethodPut, path, `{"form":{"route":"Changed"},"saved_at":"2026-11-14T13:00:00Z"}`)
	if !strings.Contains(rec.Body.String(), "Changed") {
		t.Errorf("edit after reopen: %s", rec.Body.String())
	}
}
