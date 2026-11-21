package httpapi_test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"coldsmokelabs/internal/httpapi"
	"coldsmokelabs/internal/openmeteo"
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
		"/api/conditions/route-forecast?trailhead=38.86,-107.02,2800&mid_route=38.88,-107.02,3285&high_point=38.9,-107.02,3770",
		"/api/conditions/snotel?bbox=-106,39,-105,40",
		"/api/conditions/road?bbox=-106,39,-105,40",
	}

	// Signed out: sign in first, like every other API.
	for _, path := range append([]string{"/api/conditions/avalanche-zones", "/api/conditions/home"}, layers...) {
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

// The Conditions map opens on the caller's own profile city, found in its
// state, and on nothing in particular without one.
func TestConditionsHome(t *testing.T) {
	q := setupTestDB(t)
	var asked []string
	geocoder := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		asked = append(asked, r.URL.Query().Get("name"))
		_, _ = w.Write([]byte(`{"results":[
			{"name":"Golden","latitude":40.10921,"longitude":-91.01764,"country_code":"US","admin1":"Illinois"},
			{"name":"Golden","latitude":39.75554,"longitude":-105.2211,"country_code":"US","admin1":"Colorado"}
		]}`))
	}))
	t.Cleanup(geocoder.Close)
	forecast := openmeteo.NewClient("test")
	forecast.GeocodeURL = geocoder.URL
	h := httpapi.NewRouter(q, nil, httpapi.Layers{Forecast: forecast}, httpapi.Options{
		AllowedOrigins: []string{"http://localhost:5173"},
		AllowSignup:    true,
		Mailer:         inbox,
	})
	c, _ := signUp(t, h, "home@example.com", "home_town")

	home := func() *openmeteo.Place {
		t.Helper()
		rec := c.do(http.MethodGet, "/api/conditions/home", "")
		var got struct {
			Home *openmeteo.Place `json:"home"`
		}
		if rec.Code != http.StatusOK || json.Unmarshal(rec.Body.Bytes(), &got) != nil {
			t.Fatalf("home: %d %s", rec.Code, rec.Body.String())
		}
		return got.Home
	}

	// No city yet: null, without asking Open-Meteo.
	if p := home(); p != nil || len(asked) != 0 {
		t.Fatalf("no city: %+v, asked %v", p, asked)
	}

	if rec := c.do(http.MethodPut, "/api/me", `{"username":"home_town","city":"Golden","state":"CO"}`); rec.Code != http.StatusOK {
		t.Fatalf("update profile: %d %s", rec.Code, rec.Body.String())
	}
	if p := home(); p == nil || p.State != "Colorado" || p.Latitude != 39.75554 || p.Longitude != -105.2211 {
		t.Fatalf("Golden, CO: %+v", p)
	}
	if len(asked) != 1 || asked[0] != "Golden" {
		t.Fatalf("asked %v", asked)
	}
}

// The demo reads the forecast zones with no session; every other
// Conditions endpoint still asks for one.
func TestDemoAvalancheZonesSignedOut(t *testing.T) {
	q := setupTestDB(t)
	h := httpapi.NewRouter(q, nil, httpapi.Layers{}, httpapi.Options{AllowedOrigins: []string{"http://localhost:5173"}})
	// A cancelled request fails before Avalanche.org is called, so the test
	// sees the route's own answer (an upstream error), not the sign-in check.
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	req := httptest.NewRequest(http.MethodGet, "/api/demo/avalanche-zones", nil).WithContext(ctx)
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code == http.StatusUnauthorized || rec.Code == http.StatusNotFound {
		t.Fatalf("demo zones, signed out: got %d %s", rec.Code, rec.Body.String())
	}
}
