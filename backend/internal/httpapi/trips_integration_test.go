package httpapi_test

// Integration test backed by a real, throwaway Postgres container
// (testcontainers-go) rather than mocks -- this needs a Docker daemon
// available at test-run time. Run it with `make test` from the repo root,
// which uses a containerized Go toolchain mounting the host's Docker socket
// so you don't need Go installed locally either.

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"github.com/google/uuid"

	"github.com/jackc/pgx/v5/pgxpool"
	tcpostgres "github.com/testcontainers/testcontainers-go/modules/postgres"

	"coldsmokelabs/internal/db"
	"coldsmokelabs/internal/httpapi"
)

func setupTestDB(t *testing.T) *db.Queries {
	t.Helper()
	ctx := context.Background()

	container, err := tcpostgres.Run(ctx, "postgres:18-alpine",
		tcpostgres.WithDatabase("coldsmokelabs_test"),
		tcpostgres.WithUsername("coldsmokelabs"),
		tcpostgres.WithPassword("coldsmokelabs"),
		tcpostgres.BasicWaitStrategies(),
	)
	if err != nil {
		t.Fatalf("start postgres container: %v", err)
	}
	t.Cleanup(func() { _ = container.Terminate(ctx) })

	connStr, err := container.ConnectionString(ctx, "sslmode=disable")
	if err != nil {
		t.Fatalf("get connection string: %v", err)
	}

	pool, err := pgxpool.New(ctx, connStr)
	if err != nil {
		t.Fatalf("connect to test database: %v", err)
	}
	t.Cleanup(pool.Close)

	if _, err := pool.Exec(ctx, httpapi.SchemaSQL(t)); err != nil {
		t.Fatalf("apply schema: %v", err)
	}

	return db.New(pool)
}

func TestCreateAndGetTrip(t *testing.T) {
	q := setupTestDB(t)
	ctx := context.Background()

	user, err := q.CreateUser(ctx, db.CreateUserParams{
		Email:    "skier@example.com",
		Username: "test_skier",
	})
	if err != nil {
		t.Fatalf("create user: %v", err)
	}

	colorado := "CO"
	created, err := q.CreateTrip(ctx, db.CreateTripParams{
		OwnerID: user.ID,
		Title:   "Test Trip",
		State:   &colorado,
	})
	if err != nil {
		t.Fatalf("create trip: %v", err)
	}
	if created.Status != db.TripStatusPlan {
		t.Errorf("expected default status 'plan', got %q", created.Status)
	}

	got, err := q.GetTrip(ctx, created.ID)
	if err != nil {
		t.Fatalf("get trip: %v", err)
	}
	if got.Title != "Test Trip" {
		t.Errorf("expected title %q, got %q", "Test Trip", got.Title)
	}
}

func TestDeleteTripRemovesItsRecord(t *testing.T) {
	q, pool := setupSeededDB(t)
	ctx := context.Background()
	h := newRouter(q)
	owner, _ := signUp(t, h, "delete@example.com", "deleter")
	member, memberPr := signUp(t, h, "member@example.com", "member")
	stranger, _ := signUp(t, h, "stranger@example.com", "stranger")

	newTrip := func(title string) string {
		t.Helper()
		rec := owner.do(http.MethodPost, "/api/trips", `{"title":"`+title+`","state":"CO","avalanche_center":"caic","avalanche_zone":"zone-1","start_date":"2026-12-05","start_time":"06:30"}`)
		if rec.Code != http.StatusCreated {
			t.Fatalf("create trip: %d %s", rec.Code, rec.Body.String())
		}
		var trip struct {
			ID string `json:"id"`
		}
		_ = json.Unmarshal(rec.Body.Bytes(), &trip)
		return trip.ID
	}
	id := newTrip("Doomed Trip")
	keep := newTrip("Other Trip")
	base := "/api/trips/" + id
	if _, err := pool.Exec(ctx, "INSERT INTO trip_members (trip_id, user_id) VALUES ($1, $2)", id, memberPr.ID); err != nil {
		t.Fatal(err)
	}

	if rec := owner.do(http.MethodPut, base+"/routes/planned", `{"file_name":"plan.gpx","geojson":`+sampleRoute+`}`); rec.Code != http.StatusOK {
		t.Fatalf("PUT route: got %d %s", rec.Code, rec.Body.String())
	}
	if rec := owner.do(http.MethodPost, base+"/observations", `{"observation_type":"general","notes":"Wind loading"}`); rec.Code != http.StatusCreated {
		t.Fatalf("POST observation: got %d %s", rec.Code, rec.Body.String())
	}
	owner.do(http.MethodPatch, base+"/status", `{"status":"submitted"}`)
	if rec := owner.do(http.MethodPut, base+"/share", `{"excerpt":"Gone soon."}`); rec.Code != http.StatusOK {
		t.Fatalf("PUT share: got %d %s", rec.Code, rec.Body.String())
	}

	// Only the owner can delete it; anyone else can't even find it.
	if rec := member.do(http.MethodDelete, base, ""); rec.Code != http.StatusForbidden {
		t.Errorf("member DELETE: got %d, want 403", rec.Code)
	}
	if rec := stranger.do(http.MethodDelete, base, ""); rec.Code != http.StatusNotFound {
		t.Errorf("stranger DELETE: got %d, want 404", rec.Code)
	}

	if rec := owner.do(http.MethodDelete, base, ""); rec.Code != http.StatusNoContent {
		t.Fatalf("DELETE: got %d %s", rec.Code, rec.Body.String())
	}
	if rec := owner.do(http.MethodGet, base, ""); rec.Code != http.StatusNotFound {
		t.Errorf("GET after delete: got %d, want 404", rec.Code)
	}
	tripID, _ := uuid.Parse(id)
	for table, want := range map[string]int{"observations": 0, "trip_routes": 0, "trip_shares": 0, "trip_members": 0} {
		var n int
		_ = pool.QueryRow(ctx, "SELECT count(*) FROM "+table+" WHERE trip_id = $1", tripID).Scan(&n)
		if n != want {
			t.Errorf("%s after delete: %d rows, want %d", table, n, want)
		}
	}
	if rec := owner.do(http.MethodGet, "/api/trips/"+keep, ""); rec.Code != http.StatusOK {
		t.Errorf("other trip went too: %d", rec.Code)
	}

	// Deleting it again, or a trip that was never there, is a 404.
	if rec := owner.do(http.MethodDelete, base, ""); rec.Code != http.StatusNotFound {
		t.Errorf("second DELETE: got %d, want 404", rec.Code)
	}
	if rec := owner.do(http.MethodDelete, "/api/trips/not-a-uuid", ""); rec.Code != http.StatusNotFound {
		t.Errorf("DELETE bad id: got %d, want 404", rec.Code)
	}
}

func TestCreateTripAvalancheCenter(t *testing.T) {
	q, _ := setupSeededDB(t)
	h := newRouter(q)
	c, _ := signUp(t, h, "center@example.com", "center")

	center := func(body string) (int, *string) {
		t.Helper()
		rec := c.do(http.MethodPost, "/api/trips", body)
		var trip struct {
			AvalancheCenter *string `json:"avalanche_center"`
		}
		_ = json.Unmarshal(rec.Body.Bytes(), &trip)
		return rec.Code, trip.AvalancheCenter
	}

	if code, got := center(`{"title":"Crested Butte","state":"CO","avalanche_center":"cbac","avalanche_zone":"zone-1","start_date":"2026-12-05","start_time":"06:30"}`); code != http.StatusCreated || got == nil || *got != "cbac" {
		t.Errorf("CO with cbac: got %d %v, want 201 cbac", code, got)
	}
	// A center whose zones cross into a neighbor covers it too.
	if code, got := center(`{"title":"Mt Hood","state":"OR","avalanche_center":"nwac","avalanche_zone":"zone-1","start_date":"2026-12-05","start_time":"06:30"}`); code != http.StatusCreated || got == nil || *got != "nwac" {
		t.Errorf("OR with nwac: got %d %v, want 201 nwac", code, got)
	}
	// N/A, sent as null, as "", or left out, saves none (and so no zone).
	for _, body := range []string{
		`{"title":"No center","state":"CO","avalanche_center":null,"start_date":"2026-12-05"}`,
		`{"title":"No center","state":"CO","avalanche_center":"","start_date":"2026-12-05"}`,
		`{"title":"No center","state":"CO","start_date":"2026-12-05"}`,
	} {
		if code, got := center(body); code != http.StatusCreated || got != nil {
			t.Errorf("%s: got %d %v, want 201 null", body, code, got)
		}
	}
	// A trip needs a day.
	if code, _ := center(`{"title":"No date","state":"CO","avalanche_center":"caic"}`); code != http.StatusBadRequest {
		t.Errorf("no date: got %d, want 400", code)
	}
	// A center has to exist and cover the trip's state.
	for _, body := range []string{
		`{"title":"Wrong state","state":"UT","avalanche_center":"caic"}`,
		`{"title":"Unknown","state":"CO","avalanche_center":"xyz"}`,
	} {
		if code, _ := center(body); code != http.StatusBadRequest {
			t.Errorf("%s: got %d, want 400", body, code)
		}
	}
}

func TestCreateTripOtherPlaceAndStartTime(t *testing.T) {
	q, _ := setupSeededDB(t)
	h := newRouter(q)
	c, _ := signUp(t, h, "other@example.com", "other")

	type trip struct {
		State           *string `json:"state"`
		StateOther      *string `json:"state_other"`
		StartTime       *string `json:"start_time"`
		AvalancheCenter *string `json:"avalanche_center"`
	}
	create := func(body string) (int, trip) {
		t.Helper()
		rec := c.do(http.MethodPost, "/api/trips", body)
		var got trip
		_ = json.Unmarshal(rec.Body.Bytes(), &got)
		return rec.Code, got
	}
	str := func(p *string) string {
		if p == nil {
			return "<nil>"
		}
		return *p
	}

	// Other: the typed place, trimmed, with no state and no center.
	code, got := create(`{"title":"Spruce Peak","state":null,"state_other":"  Vermont ","avalanche_center":null,"start_date":"2026-12-05","start_time":"06:30"}`)
	if code != http.StatusCreated || got.State != nil || str(got.StateOther) != "Vermont" || got.AvalancheCenter != nil || str(got.StartTime) != "06:30" {
		t.Errorf("Other: got %d state=%s other=%s center=%s time=%s", code, str(got.State), str(got.StateOther), str(got.AvalancheCenter), str(got.StartTime))
	}
	// The start time is optional: a blank one saves none.
	if code, got := create(`{"title":"Berthoud","state":"CO","avalanche_center":"caic","avalanche_zone":"zone-1","start_date":"2026-12-05","start_time":""}`); code != http.StatusCreated || got.StartTime != nil || got.StateOther != nil {
		t.Errorf("CO, blank time: got %d other=%s time=%s", code, str(got.StateOther), str(got.StartTime))
	}

	for _, body := range []string{
		`{"title":"Both","state":"CO","state_other":"Vermont"}`,                // never both
		`{"title":"Neither","state":null,"state_other":"  "}`,                  // one is required
		`{"title":"Center","state_other":"Vermont","avalanche_center":"caic"}`, // Other has no center
		`{"title":"Long","state_other":"` + strings.Repeat("x", 101) + `"}`,    // at most 100 characters
		`{"title":"Late","state":"CO","start_time":"24:00"}`,                   // a real time of day
		`{"title":"Seconds","state":"CO","start_time":"06:30:00"}`,             // HH:MM only
	} {
		if code, _ := create(body); code != http.StatusBadRequest {
			t.Errorf("%.60s: got %d, want 400", body, code)
		}
	}
}

func TestRenameTrip(t *testing.T) {
	q, pool := setupSeededDB(t)
	ctx := context.Background()
	h := newRouter(q)
	owner, _ := signUp(t, h, "rename@example.com", "renamer")
	member, memberPr := signUp(t, h, "rename-member@example.com", "renamemember")
	stranger, _ := signUp(t, h, "rename-stranger@example.com", "renamestranger")

	rec := owner.do(http.MethodPost, "/api/trips", `{"title":"  Berthoud Pass  ","state":"CO","avalanche_center":"caic","avalanche_zone":"zone-1","start_date":"2026-12-05","start_time":"06:30"}`)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create trip: %d %s", rec.Code, rec.Body.String())
	}
	var trip struct {
		ID     string `json:"id"`
		Title  string `json:"title"`
		Status string `json:"status"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &trip)
	if trip.Title != "Berthoud Pass" {
		t.Errorf("created title: got %q, want it trimmed", trip.Title)
	}
	base := "/api/trips/" + trip.ID
	if _, err := pool.Exec(ctx, "INSERT INTO trip_members (trip_id, user_id) VALUES ($1, $2)", trip.ID, memberPr.ID); err != nil {
		t.Fatal(err)
	}

	title := func(c *client, body string) (int, string) {
		t.Helper()
		rec := c.do(http.MethodPatch, base, body)
		var got struct {
			Title string `json:"title"`
		}
		_ = json.Unmarshal(rec.Body.Bytes(), &got)
		return rec.Code, got.Title
	}

	if code, got := title(owner, `{"title":" Berthoud Pass — Current Creek "}`); code != http.StatusOK || got != "Berthoud Pass — Current Creek" {
		t.Errorf("owner rename: got %d %q", code, got)
	}
	if code, got := title(member, `{"title":"Current Creek"}`); code != http.StatusOK || got != "Current Creek" {
		t.Errorf("member rename: got %d %q", code, got)
	}
	if code, _ := title(stranger, `{"title":"Mine now"}`); code != http.StatusNotFound {
		t.Errorf("stranger rename: got %d, want 404", code)
	}

	for _, body := range []string{
		`{"title":""}`,
		`{"title":"   "}`,
		`{"title":"` + strings.Repeat("x", 121) + `"}`,
		`not json`,
	} {
		if code, _ := title(owner, body); code != http.StatusBadRequest {
			t.Errorf("%.40s: got %d, want 400", body, code)
		}
	}
	// 120 characters is the limit, counted as characters, not bytes.
	if code, _ := title(owner, `{"title":"`+strings.Repeat("é", 120)+`"}`); code != http.StatusOK {
		t.Errorf("120 characters: got %d, want 200", code)
	}

	// The rename sticks, and nothing else about the trip changes.
	rec = owner.do(http.MethodGet, base, "")
	var after struct {
		Title  string  `json:"title"`
		State  *string `json:"state"`
		Status string  `json:"status"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &after)
	if after.Title != strings.Repeat("é", 120) || after.State == nil || *after.State != "CO" || after.Status != trip.Status {
		t.Errorf("after rename: %+v", after)
	}
}

func TestEditTripDetails(t *testing.T) {
	q, _ := setupSeededDB(t)
	h := newRouter(q)
	owner, _ := signUp(t, h, "details@example.com", "detailer")
	stranger, _ := signUp(t, h, "details-stranger@example.com", "detailstranger")

	rec := owner.do(http.MethodPost, "/api/trips", `{"title":"Berthoud Pass","state":"CO","avalanche_center":"caic","avalanche_zone":"zone-1","start_date":"2026-12-05","start_time":"06:30"}`)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create trip: %d %s", rec.Code, rec.Body.String())
	}
	type details struct {
		ID              string  `json:"id"`
		Title           string  `json:"title"`
		State           *string `json:"state"`
		StateOther      *string `json:"state_other"`
		AvalancheCenter *string `json:"avalanche_center"`
		StartDate       *string `json:"start_date"`
		StartTime       *string `json:"start_time"`
		Status          string  `json:"status"`
	}
	var trip details
	_ = json.Unmarshal(rec.Body.Bytes(), &trip)
	base := "/api/trips/" + trip.ID

	patch := func(c *client, body string) (int, details) {
		t.Helper()
		rec := c.do(http.MethodPatch, base, body)
		var got details
		_ = json.Unmarshal(rec.Body.Bytes(), &got)
		return rec.Code, got
	}
	str := func(p *string) string {
		if p == nil {
			return "<nil>"
		}
		return *p
	}
	same := func(label string, got details, title, state, other, center, date, start string) {
		t.Helper()
		if got.Title != title || str(got.State) != state || str(got.StateOther) != other ||
			str(got.AvalancheCenter) != center || str(got.StartDate) != date || str(got.StartTime) != start {
			t.Errorf("%s: got %q %s %s %s %s %s", label, got.Title, str(got.State), str(got.StateOther),
				str(got.AvalancheCenter), str(got.StartDate), str(got.StartTime))
		}
	}

	// Everything at once, as the edit form sends it.
	code, got := patch(owner, `{"title":"Alta","state":"UT","state_other":null,"avalanche_center":"uac","start_date":"2026-12-12","start_time":"07:15"}`)
	if code != http.StatusOK {
		t.Fatalf("edit all: %d", code)
	}
	same("edit all", got, "Alta", "UT", "<nil>", "uac", "2026-12-12", "07:15")

	// Fields left out keep their values; null clears an optional one.
	_, got = patch(owner, `{"start_time":null}`)
	same("clear start time", got, "Alta", "UT", "<nil>", "uac", "2026-12-12", "<nil>")
	_, got = patch(owner, `{"avalanche_center":null,"avalanche_zone":null}`)
	same("no center", got, "Alta", "UT", "<nil>", "<nil>", "2026-12-12", "<nil>")
	// The day is required.
	if code, _ := patch(owner, `{"start_date":""}`); code != http.StatusBadRequest {
		t.Errorf("clear date: got %d, want 400", code)
	}

	// To Other and back.
	code, got = patch(owner, `{"state":null,"state_other":"British Columbia","avalanche_center":null,"avalanche_zone":null}`)
	if code != http.StatusOK {
		t.Fatalf("to Other: %d", code)
	}
	same("to Other", got, "Alta", "<nil>", "British Columbia", "<nil>", "2026-12-12", "<nil>")
	_, got = patch(owner, `{"state":"CO","state_other":null,"avalanche_center":"caic","start_time":"07:15"}`)
	same("back to CO", got, "Alta", "CO", "<nil>", "caic", "2026-12-12", "07:15")

	// The whole result is checked, as a new trip is: refused edits change nothing.
	for _, body := range []string{
		`{"state":"UT"}`,             // caic doesn't cover Utah
		`{"state_other":"Vermont"}`,  // a state and an Other place
		`{"avalanche_center":"uac"}`, // uac doesn't cover Colorado
		`{"state":"ZZ"}`,
		`{"state":null}`,
		`{"start_date":"12/05/2026"}`,
		`{"start_time":"6:30am"}`,
		`{"state":null,"state_other":"Vermont","avalanche_center":"caic"}`,
	} {
		if code, _ := patch(owner, body); code != http.StatusBadRequest {
			t.Errorf("%s: got %d, want 400", body, code)
		}
	}
	if code, _ := patch(stranger, `{"start_date":"2027-01-01"}`); code != http.StatusNotFound {
		t.Errorf("stranger edit: got %d, want 404", code)
	}

	rec = owner.do(http.MethodGet, base, "")
	var after details
	_ = json.Unmarshal(rec.Body.Bytes(), &after)
	same("after", after, "Alta", "CO", "<nil>", "caic", "2026-12-12", "07:15")
	if after.Status != trip.Status {
		t.Errorf("status changed: %q", after.Status)
	}
}
