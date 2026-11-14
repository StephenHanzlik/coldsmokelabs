package httpapi_test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"companion/internal/db"
	"companion/internal/httpapi"
)

const sampleRoute = `{"type":"FeatureCollection","features":[
  {"type":"Feature","properties":{"name":"Up"},"geometry":{"type":"LineString","coordinates":[[-105.85,39.76,3164],[-105.86,39.77,3420.5]]}},
  {"type":"Feature","properties":{"name":"Bowl floor"},"geometry":{"type":"Point","coordinates":[-105.86,39.77,3420.5]}}
]}`

func doJSON(t *testing.T, h http.Handler, method, path, body string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func TestTripRouteLifecycle(t *testing.T) {
	q := setupTestDB(t)
	ctx := context.Background()

	user, err := q.CreateUser(ctx, db.CreateUserParams{Email: "route@example.com", DisplayName: "Route Tester"})
	if err != nil {
		t.Fatalf("create user: %v", err)
	}
	trip, err := q.CreateTrip(ctx, db.CreateTripParams{OwnerID: user.ID, Title: "Route Trip"})
	if err != nil {
		t.Fatalf("create trip: %v", err)
	}
	h := httpapi.NewRouter(q, nil)
	path := "/api/trips/" + trip.ID.String() + "/route"

	// No route yet: 200 with a null body.
	if rec := doJSON(t, h, http.MethodGet, path, ""); rec.Code != http.StatusOK || strings.TrimSpace(rec.Body.String()) != "null" {
		t.Fatalf("empty GET: got %d %q, want 200 null", rec.Code, rec.Body.String())
	}

	// Save one.
	rec := doJSON(t, h, http.MethodPut, path, `{"file_name":"butler-gulch.gpx","geojson":`+sampleRoute+`}`)
	if rec.Code != http.StatusOK {
		t.Fatalf("PUT: got %d %s", rec.Code, rec.Body.String())
	}
	var saved struct {
		ID       string          `json:"id"`
		TripID   string          `json:"trip_id"`
		FileName string          `json:"file_name"`
		GeoJSON  json.RawMessage `json:"geojson"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &saved); err != nil {
		t.Fatalf("decode PUT response: %v", err)
	}
	if saved.FileName != "butler-gulch.gpx" || saved.TripID != trip.ID.String() {
		t.Errorf("unexpected saved route: %+v", saved)
	}

	// Replace it: same row, new file.
	rec = doJSON(t, h, http.MethodPut, path, `{"file_name":"butler-gulch-v2.kml","geojson":`+sampleRoute+`}`)
	if rec.Code != http.StatusOK {
		t.Fatalf("second PUT: got %d %s", rec.Code, rec.Body.String())
	}
	var replaced struct {
		ID       string `json:"id"`
		FileName string `json:"file_name"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &replaced)
	if replaced.ID != saved.ID || replaced.FileName != "butler-gulch-v2.kml" {
		t.Errorf("replace should keep the row and update the file: got %+v", replaced)
	}

	rec = doJSON(t, h, http.MethodGet, path, "")
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"butler-gulch-v2.kml"`) || !strings.Contains(rec.Body.String(), `"Bowl floor"`) {
		t.Fatalf("GET after save: got %d %s", rec.Code, rec.Body.String())
	}

	// Remove it.
	if rec := doJSON(t, h, http.MethodDelete, path, ""); rec.Code != http.StatusNoContent {
		t.Fatalf("DELETE: got %d %s", rec.Code, rec.Body.String())
	}
	if rec := doJSON(t, h, http.MethodGet, path, ""); strings.TrimSpace(rec.Body.String()) != "null" {
		t.Fatalf("GET after delete: got %q, want null", rec.Body.String())
	}
}

func TestPutRouteRejectsBadInput(t *testing.T) {
	q := setupTestDB(t)
	ctx := context.Background()
	user, err := q.CreateUser(ctx, db.CreateUserParams{Email: "bad-route@example.com", DisplayName: "Route Tester"})
	if err != nil {
		t.Fatalf("create user: %v", err)
	}
	trip, err := q.CreateTrip(ctx, db.CreateTripParams{OwnerID: user.ID, Title: "Route Trip"})
	if err != nil {
		t.Fatalf("create trip: %v", err)
	}
	h := httpapi.NewRouter(q, nil)
	path := "/api/trips/" + trip.ID.String() + "/route"

	cases := map[string]string{
		"missing file name": `{"file_name":" ","geojson":` + sampleRoute + `}`,
		"not a collection":  `{"file_name":"a.gpx","geojson":{"type":"Feature"}}`,
		"waypoints only":    `{"file_name":"a.gpx","geojson":{"type":"FeatureCollection","features":[{"type":"Feature","geometry":{"type":"Point","coordinates":[-105,39]}}]}}`,
		"one-point line":    `{"file_name":"a.gpx","geojson":{"type":"FeatureCollection","features":[{"type":"Feature","geometry":{"type":"LineString","coordinates":[[-105,39]]}}]}}`,
		"latitude too big":  `{"file_name":"a.gpx","geojson":{"type":"FeatureCollection","features":[{"type":"Feature","geometry":{"type":"LineString","coordinates":[[-105,39],[-105,91]]}}]}}`,
		"polygon":           `{"file_name":"a.gpx","geojson":{"type":"FeatureCollection","features":[{"type":"Feature","geometry":{"type":"Polygon","coordinates":[]}}]}}`,
	}
	for name, body := range cases {
		if rec := doJSON(t, h, http.MethodPut, path, body); rec.Code != http.StatusBadRequest {
			t.Errorf("%s: got %d %s, want 400", name, rec.Code, rec.Body.String())
		}
	}

	missingTrip := "/api/trips/00000000-0000-0000-0000-0000000000ff/route"
	if rec := doJSON(t, h, http.MethodPut, missingTrip, `{"file_name":"a.gpx","geojson":`+sampleRoute+`}`); rec.Code != http.StatusNotFound {
		t.Errorf("unknown trip: got %d, want 404", rec.Code)
	}
}

func TestUpdateTripTreeline(t *testing.T) {
	q := setupTestDB(t)
	ctx := context.Background()
	user, err := q.CreateUser(ctx, db.CreateUserParams{Email: "treeline@example.com", DisplayName: "Treeline Tester"})
	if err != nil {
		t.Fatalf("create user: %v", err)
	}
	trip, err := q.CreateTrip(ctx, db.CreateTripParams{OwnerID: user.ID, Title: "Treeline Trip"})
	if err != nil {
		t.Fatalf("create trip: %v", err)
	}
	h := httpapi.NewRouter(q, nil)
	path := "/api/trips/" + trip.ID.String() + "/treeline"

	rec := doJSON(t, h, http.MethodPatch, path, `{"treeline_low_m":3353,"treeline_high_m":3658}`)
	if rec.Code != http.StatusOK {
		t.Fatalf("set: got %d %s", rec.Code, rec.Body.String())
	}
	var got struct {
		Low  *float64 `json:"treeline_low_m"`
		High *float64 `json:"treeline_high_m"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &got)
	if got.Low == nil || *got.Low != 3353 || got.High == nil || *got.High != 3658 {
		t.Errorf("set: got %+v", got)
	}

	// Both null goes back to the state default.
	rec = doJSON(t, h, http.MethodPatch, path, `{"treeline_low_m":null,"treeline_high_m":null}`)
	got.Low, got.High = nil, nil
	_ = json.Unmarshal(rec.Body.Bytes(), &got)
	if rec.Code != http.StatusOK || got.Low != nil || got.High != nil {
		t.Errorf("reset: got %d %+v", rec.Code, got)
	}

	for name, body := range map[string]string{
		"only one edge":    `{"treeline_low_m":3353}`,
		"low above high":   `{"treeline_low_m":3700,"treeline_high_m":3600}`,
		"feet, not meters": `{"treeline_low_m":11000,"treeline_high_m":12000}`,
	} {
		if rec := doJSON(t, h, http.MethodPatch, path, body); rec.Code != http.StatusBadRequest {
			t.Errorf("%s: got %d, want 400", name, rec.Code)
		}
	}
	missing := "/api/trips/00000000-0000-0000-0000-0000000000ff/treeline"
	if rec := doJSON(t, h, http.MethodPatch, missing, `{"treeline_low_m":1,"treeline_high_m":2}`); rec.Code != http.StatusNotFound {
		t.Errorf("unknown trip: got %d, want 404", rec.Code)
	}
}
