package httpapi_test

import (
	"net/http"
	"testing"

	"coldsmokelabs/internal/httpapi"
)

// The Conditions page's endpoints are open to anyone signed in, and to no
// one signed out.
func TestConditionsForSignedInUsers(t *testing.T) {
	q := setupTestDB(t)
	// No forecast or station clients: a signed-in user reaching those
	// endpoints gets a 503 instead of a call to Open-Meteo, NRCS, or Caltrans.
	h := httpapi.NewRouter(q, nil, httpapi.Layers{}, httpapi.Options{
		AllowedOrigins: []string{"http://localhost:5173"},
		AllowSignup:    true,
		Mailer:         inbox,
	})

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

	// Any account gets through: the unconfigured layers answer for
	// themselves. The zones aren't fetched here, which would call
	// Avalanche.org from the test.
	someone, _ := signUp(t, h, "someone@example.com", "someone_else")
	for _, path := range layers {
		if rec := someone.do(http.MethodGet, path, ""); rec.Code != http.StatusServiceUnavailable {
			t.Errorf("signed in, %s: got %d %s", path, rec.Code, rec.Body.String())
		}
	}
}
