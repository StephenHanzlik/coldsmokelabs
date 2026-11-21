package httpapi_test

import (
	"encoding/json"
	"net/http"
	"testing"

	"coldsmokelabs/internal/httpapi"
)

// With Community off, its routes answer 404 and the profile says so.
func TestCommunityOff(t *testing.T) {
	q := setupTestDB(t)
	inbox.clear()
	h := httpapi.NewRouter(q, nil, httpapi.Layers{}, httpapi.Options{AllowSignup: true, Mailer: inbox})
	c, _ := signUp(t, h, "solo@example.org", "solo")

	rec := c.do(http.MethodGet, "/api/me", "")
	var me struct {
		Features struct {
			Community bool `json:"community"`
		} `json:"features"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &me); err != nil || me.Features.Community {
		t.Fatalf("me with Community off: %s", rec.Body.String())
	}

	rec = c.do(http.MethodPost, "/api/trips", `{"title":"Red Lady Bowl","state":"CO","avalanche_center":"caic","avalanche_zone":"zone-1","start_date":"2026-12-05","start_time":"06:30"}`)
	var trip struct {
		ID string `json:"id"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &trip)

	for _, req := range []struct{ method, path, body string }{
		{http.MethodGet, "/api/community/trips", ""},
		{http.MethodGet, "/api/users/solo", ""},
		{http.MethodGet, "/api/users/solo/avatar", ""},
		{http.MethodGet, "/api/trips/" + trip.ID + "/share", ""},
		{http.MethodPut, "/api/trips/" + trip.ID + "/share", `{"party":1}`},
		{http.MethodDelete, "/api/trips/" + trip.ID + "/share", ""},
	} {
		if rec := c.do(req.method, req.path, req.body); rec.Code != http.StatusNotFound {
			t.Errorf("%s %s: %d", req.method, req.path, rec.Code)
		}
	}
	// The rest of the trip still works.
	if rec := c.do(http.MethodGet, "/api/trips/"+trip.ID, ""); rec.Code != http.StatusOK {
		t.Errorf("trip: %d", rec.Code)
	}
}
