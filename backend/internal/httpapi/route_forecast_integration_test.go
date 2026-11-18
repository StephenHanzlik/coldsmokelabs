package httpapi_test

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgtype"

	"coldsmokelabs/internal/db"
	"coldsmokelabs/internal/httpapi"
	"coldsmokelabs/internal/openmeteo"
)

// The planned route's forecast is open to the trip's own people, not only
// the Conditions users, and to no one else. The trip here is weeks out, so
// the forecast answers "too_far" without calling Open-Meteo, whose client
// points nowhere.
func TestRouteForecast(t *testing.T) {
	q := setupTestDB(t)
	ctx := context.Background()
	forecast := openmeteo.NewClient("test")
	forecast.BaseURL = "http://127.0.0.1:1"
	h := httpapi.NewRouter(q, nil, httpapi.Layers{Forecast: forecast}, httpapi.Options{
		AllowedOrigins: []string{"http://localhost:5173"},
		AllowSignup:    true,
		Mailer:         inbox,
	})
	owner, p := signUp(t, h, "planner@example.com", "planner")
	day := time.Now().UTC().AddDate(0, 0, 40)
	colorado := "CO"
	trip, err := q.CreateTrip(ctx, db.CreateTripParams{OwnerID: p.ID, Title: "Red Lady Bowl", State: &colorado, StartDate: pgtype.Date{Time: day, Valid: true}})
	if err != nil {
		t.Fatalf("create trip: %v", err)
	}
	path := "/api/trips/" + trip.ID.String() + "/routes/planned/forecast"

	// No planned route: null.
	if rec := owner.do(http.MethodGet, path, ""); rec.Code != http.StatusOK || strings.TrimSpace(rec.Body.String()) != "null" {
		t.Fatalf("no route: got %d %s", rec.Code, rec.Body.String())
	}

	if rec := owner.do(http.MethodPut, "/api/trips/"+trip.ID.String()+"/routes/planned", `{"file_name":"plan.json","geojson":`+sampleRoute+`}`); rec.Code != http.StatusOK {
		t.Fatalf("save route: %d %s", rec.Code, rec.Body.String())
	}
	rec := owner.do(http.MethodGet, path, "")
	var got struct {
		Status        string `json:"status"`
		Date          string `json:"date"`
		AvailableFrom string `json:"available_from"`
		Points        []struct {
			Role        string          `json:"role"`
			ElevationFt float64         `json:"elevation_ft"`
			Forecast    json.RawMessage `json:"forecast"`
		} `json:"points"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil || rec.Code != http.StatusOK {
		t.Fatalf("forecast: %d %s", rec.Code, rec.Body.String())
	}
	if got.Status != "too_far" || got.Date != day.Format("2006-01-02") || got.AvailableFrom != day.AddDate(0, 0, -15).Format("2006-01-02") {
		t.Fatalf("got %+v", got)
	}
	// The sample route's two positions: 3,164 m (10,381 ft) up to 3,420.5 m
	// (11,222 ft), with mid-route halfway between. No forecast yet.
	if len(got.Points) != 3 || got.Points[0].Role != "trailhead" || got.Points[0].ElevationFt != 10381 ||
		got.Points[1].Role != "mid_route" || got.Points[1].ElevationFt != 10802 ||
		got.Points[2].Role != "high_point" || got.Points[2].ElevationFt != 11222 || string(got.Points[0].Forecast) != "null" {
		t.Fatalf("points %+v", got.Points)
	}

	// Someone not on the trip: no such trip.
	stranger, _ := signUp(t, h, "stranger@example.com", "stranger")
	if rec := stranger.do(http.MethodGet, path, ""); rec.Code != http.StatusNotFound {
		t.Fatalf("stranger: got %d", rec.Code)
	}
}
