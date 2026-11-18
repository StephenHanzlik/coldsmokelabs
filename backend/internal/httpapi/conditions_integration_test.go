package httpapi_test

import (
	"encoding/json"
	"net/http"
	"testing"

	"coldsmokelabs/internal/httpapi"
)

// The Conditions page is open only to the usernames in ConditionsUsers:
// everyone else gets a 404 from its endpoints and no flag on their profile.
func TestConditionsOnlyForListedUsers(t *testing.T) {
	q := setupTestDB(t)
	// No forecast or station clients: a listed user reaching those
	// endpoints gets a 503 instead of a call to Open-Meteo, NRCS, or Caltrans.
	h := httpapi.NewRouter(q, nil, httpapi.Layers{}, httpapi.Options{
		AllowedOrigins:  []string{"http://localhost:5173"},
		AllowSignup:     true,
		Mailer:          inbox,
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

	// The point forecast and station layers sit behind the same gate.
	layers := []string{
		"/api/conditions/forecast?lat=39.8&lon=-105.8",
		"/api/conditions/snotel?bbox=-106,39,-105,40",
		"/api/conditions/road?bbox=-106,39,-105,40",
	}

	// Signed out: sign in first, like every other API.
	for _, path := range append([]string{"/api/conditions/avalanche-zones"}, layers...) {
		if rec := (&client{t: t, h: h}).do(http.MethodGet, path, ""); rec.Code != http.StatusUnauthorized {
			t.Fatalf("signed out, %s: got %d %s", path, rec.Code, rec.Body.String())
		}
	}

	// Signed in but not listed: no such page. The 404 comes before the
	// handler fetches anything, so the test never reaches Avalanche.org.
	other, _ := signUp(t, h, "other@example.com", "someone_else")
	for _, path := range append([]string{"/api/conditions/avalanche-zones"}, layers...) {
		if rec := other.do(http.MethodGet, path, ""); rec.Code != http.StatusNotFound {
			t.Fatalf("unlisted user, %s: got %d %s", path, rec.Code, rec.Body.String())
		}
	}
	if canSee(other) {
		t.Error("unlisted user's profile says they can see Conditions")
	}

	// Listed: the profile says so. The zones aren't fetched here, which
	// would call Avalanche.org from the test.
	gnarls, _ := signUp(t, h, "gnarls@example.com", "gnarls_von_powderborne")
	if !canSee(gnarls) {
		t.Error("listed user's profile doesn't say they can see Conditions")
	}
	// Through the gate: the unconfigured layers answer for themselves.
	for _, path := range layers {
		if rec := gnarls.do(http.MethodGet, path, ""); rec.Code != http.StatusServiceUnavailable {
			t.Errorf("listed user, %s: got %d %s", path, rec.Code, rec.Body.String())
		}
	}
}
