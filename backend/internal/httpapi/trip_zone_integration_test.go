package httpapi_test

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"
)

func TestTripZone(t *testing.T) {
	q := setupTestDB(t)
	h := newRouter(q)
	owner, _ := signUp(t, h, "zoner@example.org", "zoner")

	// A zone needs a center.
	if rec := owner.do(http.MethodPost, "/api/trips", `{"title":"No center","state":"CO","avalanche_zone":"12"}`); rec.Code != http.StatusBadRequest {
		t.Fatalf("zone without center: %d %s", rec.Code, rec.Body.String())
	}

	rec := owner.do(http.MethodPost, "/api/trips", `{"title":"Zoned","state":"CO","avalanche_center":"caic","avalanche_zone":"zone-12","start_date":"2026-12-05","start_time":"06:30"}`)
	if rec.Code != http.StatusCreated || !strings.Contains(rec.Body.String(), `"avalanche_zone":"zone-12"`) {
		t.Fatalf("create with zone: %d %s", rec.Code, rec.Body.String())
	}
	var trip struct {
		ID string `json:"id"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &trip)
	path := "/api/trips/" + trip.ID

	// A zone id with spaces is refused.
	if rec := owner.do(http.MethodPatch, path, `{"title":"Zoned","state":"CO","avalanche_center":"caic","avalanche_zone":"no good"}`); rec.Code != http.StatusBadRequest {
		t.Fatalf("bad zone id: %d %s", rec.Code, rec.Body.String())
	}

	// Dropping the center drops the zone with it.
	rec = owner.do(http.MethodPatch, path, `{"title":"Zoned","state":"CO","avalanche_center":null,"avalanche_zone":"zone-12"}`)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("zone kept without center: %d %s", rec.Code, rec.Body.String())
	}
	// Every trip has a zone, so clearing it is refused.
	rec = owner.do(http.MethodPatch, path, `{"title":"Zoned","state":"CO","avalanche_center":"caic","avalanche_zone":null}`)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("clear zone: %d %s", rec.Code, rec.Body.String())
	}

	// Once the plan is signed off, the zone can't change.
	rec = owner.do(http.MethodPatch, path, `{"title":"Zoned","state":"CO","avalanche_center":"caic","avalanche_zone":"zone-12"}`)
	if rec.Code != http.StatusOK {
		t.Fatalf("set zone: %d %s", rec.Code, rec.Body.String())
	}
	if rec := owner.do(http.MethodPut, path+"/plan/draft", `{"form":{"route":"Bench"},"saved_at":"2026-11-14T10:00:00Z","signed_off_at":"2026-11-14T10:00:00Z","snapshot":{"danger_level":3}}`); rec.Code != http.StatusOK {
		t.Fatalf("sign off: %d %s", rec.Code, rec.Body.String())
	}
	if rec := owner.do(http.MethodPatch, path, `{"title":"Zoned","state":"CO","avalanche_center":"caic","avalanche_zone":"zone-99"}`); rec.Code != http.StatusConflict {
		t.Fatalf("zone changed after sign-off: %d %s", rec.Code, rec.Body.String())
	}
	// Other details still save.
	if rec := owner.do(http.MethodPatch, path, `{"title":"Renamed","state":"CO","avalanche_center":"caic","avalanche_zone":"zone-12"}`); rec.Code != http.StatusOK {
		t.Fatalf("rename after sign-off: %d %s", rec.Code, rec.Body.String())
	}
}
