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
	h := httpapi.NewRouter(q, nil, nil)
	path := "/api/trips/" + trip.ID.String() + "/routes/planned"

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

	// The recorded track is separate from the planned route.
	recorded := "/api/trips/" + trip.ID.String() + "/routes/recorded"
	if rec := doJSON(t, h, http.MethodGet, recorded, ""); strings.TrimSpace(rec.Body.String()) != "null" {
		t.Fatalf("recorded GET before saving: got %q, want null", rec.Body.String())
	}
	rec = doJSON(t, h, http.MethodPut, recorded, `{"file_name":"garmin.gpx","geojson":`+sampleRoute+`}`)
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"kind":"recorded"`) {
		t.Fatalf("recorded PUT: got %d %s", rec.Code, rec.Body.String())
	}
	if rec := doJSON(t, h, http.MethodGet, path, ""); !strings.Contains(rec.Body.String(), `"butler-gulch-v2.kml"`) {
		t.Fatalf("planned route changed after saving the recorded one: %s", rec.Body.String())
	}

	// Remove the planned route; the recorded one stays.
	if rec := doJSON(t, h, http.MethodDelete, path, ""); rec.Code != http.StatusNoContent {
		t.Fatalf("DELETE: got %d %s", rec.Code, rec.Body.String())
	}
	if rec := doJSON(t, h, http.MethodGet, path, ""); strings.TrimSpace(rec.Body.String()) != "null" {
		t.Fatalf("GET after delete: got %q, want null", rec.Body.String())
	}
	if rec := doJSON(t, h, http.MethodGet, recorded, ""); !strings.Contains(rec.Body.String(), `"garmin.gpx"`) {
		t.Fatalf("recorded route should survive deleting the planned one: %s", rec.Body.String())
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
	h := httpapi.NewRouter(q, nil, nil)
	path := "/api/trips/" + trip.ID.String() + "/routes/planned"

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

	if rec := doJSON(t, h, http.MethodGet, "/api/trips/"+trip.ID.String()+"/routes/actual", ""); rec.Code != http.StatusBadRequest {
		t.Errorf("unknown kind: got %d, want 400", rec.Code)
	}

	missingTrip := "/api/trips/00000000-0000-0000-0000-0000000000ff/routes/planned"
	if rec := doJSON(t, h, http.MethodPut, missingTrip, `{"file_name":"a.gpx","geojson":`+sampleRoute+`}`); rec.Code != http.StatusNotFound {
		t.Errorf("unknown trip: got %d, want 404", rec.Code)
	}
}
