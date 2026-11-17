package httpapi_test

import (
	"encoding/json"
	"net/http"
	"testing"

	"coldsmokelabs/internal/httpapi"
)

// The Conditions page is open only to the usernames in ConditionsUsers:
// everyone else gets a 404 from its endpoint and no flag on their profile.
func TestConditionsOnlyForListedUsers(t *testing.T) {
	q := setupTestDB(t)
	h := httpapi.NewRouter(q, nil, nil, httpapi.Options{
		AllowedOrigins:  []string{"http://localhost:5173"},
		AllowSignup:     true,
		ConditionsUsers: []string{"gnarls_von_powderborne"},
	})

	canSee := func(c *client) bool {
		t.Helper()
		rec := c.do(http.MethodGet, "/api/me", "")
		var p struct {
			CanSeeConditions bool `json:"can_see_conditions"`
		}
		if err := json.Unmarshal(rec.Body.Bytes(), &p); err != nil {
			t.Fatalf("decode /api/me: %v (%s)", err, rec.Body.String())
		}
		return p.CanSeeConditions
	}

	// Signed out: sign in first, like every other API.
	if rec := (&client{t: t, h: h}).do(http.MethodGet, "/api/conditions?lat=39&lon=-106", ""); rec.Code != http.StatusUnauthorized {
		t.Fatalf("signed out: got %d %s", rec.Code, rec.Body.String())
	}

	// Signed in but not listed: no such page. The bad query shows the 404
	// comes before the handler looks at the request at all.
	other, _ := signUp(t, h, "other@example.com", "someone_else")
	if rec := other.do(http.MethodGet, "/api/conditions", ""); rec.Code != http.StatusNotFound {
		t.Fatalf("unlisted user: got %d %s", rec.Code, rec.Body.String())
	}
	if canSee(other) {
		t.Error("unlisted user's profile says they can see Conditions")
	}

	// Listed: the handler runs (and rejects the missing lat, which keeps the
	// test off NWS).
	gnarls, _ := signUp(t, h, "gnarls@example.com", "gnarls_von_powderborne")
	if rec := gnarls.do(http.MethodGet, "/api/conditions", ""); rec.Code != http.StatusBadRequest {
		t.Fatalf("listed user: got %d %s", rec.Code, rec.Body.String())
	}
	if !canSee(gnarls) {
		t.Error("listed user's profile doesn't say they can see Conditions")
	}

	// The old endpoint is gone.
	if rec := gnarls.do(http.MethodGet, "/api/weather?lat=39&lon=-106", ""); rec.Code != http.StatusNotFound {
		t.Fatalf("/api/weather: got %d %s", rec.Code, rec.Body.String())
	}
}
