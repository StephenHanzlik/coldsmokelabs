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

	rec := owner.do(http.MethodPost, "/api/trips", `{"title":"Plan sync","state":"CO"}`)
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
	rec = owner.do(http.MethodPut, path, `{"form":{"route":"Second bench"},"saved_at":"2026-11-14T11:00:00Z","signed_off_at":"2026-11-14T11:00:00Z"}`)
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
