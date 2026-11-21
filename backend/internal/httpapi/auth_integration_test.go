package httpapi_test

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"net/http"
	"net/http/httptest"
	"regexp"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"

	"coldsmokelabs/internal/db"
	"coldsmokelabs/internal/httpapi"
	"coldsmokelabs/internal/mailer"
)

const testPassword = "long enough passphrase"

// newRouter opens sign-ups, since the tests make their accounts that way,
// and sends the codes to the test inbox.
func newRouter(q *db.Queries) http.Handler {
	inbox.clear()
	return httpapi.NewRouter(q, nil, httpapi.Layers{}, httpapi.Options{AllowedOrigins: []string{"http://localhost:5173"}, AllowSignup: true, Community: true, Mailer: inbox})
}

// testInbox stands in for email: it keeps each code sent, by address.
type testInbox struct {
	mu    sync.Mutex
	codes map[string][]string
	sent  []mailer.Message
}

var inbox = &testInbox{}

var codePattern = regexp.MustCompile(`\b\d{6}\b`)

func (b *testInbox) Send(_ context.Context, m mailer.Message) error {
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.codes == nil {
		b.codes = map[string][]string{}
	}
	b.codes[m.To] = append(b.codes[m.To], codePattern.FindString(m.Text))
	b.sent = append(b.sent, m)
	return nil
}

func (b *testInbox) clear() {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.codes, b.sent = nil, nil
}

// take waits briefly for a code to the address (password reset sends after
// answering) and removes it.
func (b *testInbox) take(t *testing.T, email string) string {
	t.Helper()
	for deadline := time.Now().Add(3 * time.Second); time.Now().Before(deadline); time.Sleep(10 * time.Millisecond) {
		b.mu.Lock()
		if c := b.codes[email]; len(c) > 0 {
			b.codes[email] = c[1:]
			b.mu.Unlock()
			return c[0]
		}
		b.mu.Unlock()
	}
	t.Fatalf("no code was emailed to %s", email)
	return ""
}

// count is how many emails the address has been sent and not taken.
func (b *testInbox) count(email string) int {
	b.mu.Lock()
	defer b.mu.Unlock()
	return len(b.codes[email])
}

func TestSignupClosedByDefault(t *testing.T) {
	q := setupTestDB(t)
	c := &client{t: t, h: httpapi.NewRouter(q, nil, httpapi.Layers{}, httpapi.Options{})}
	rec := c.do(http.MethodPost, "/api/auth/signup", `{"email":"new@example.com","username":"newbie","password":"`+testPassword+`"}`)
	if rec.Code != http.StatusForbidden || !strings.Contains(rec.Body.String(), "sign-ups are closed") || c.cookie != nil {
		t.Fatalf("closed sign-up: %d %s", rec.Code, rec.Body.String())
	}
	if _, err := q.GetUserByEmail(context.Background(), "new@example.com"); err == nil {
		t.Fatal("an account was created anyway")
	}
}

type client struct {
	t      *testing.T
	h      http.Handler
	cookie *http.Cookie
}

func (c *client) do(method, path, body string, headers ...string) *httptest.ResponseRecorder {
	c.t.Helper()
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	for i := 0; i+1 < len(headers); i += 2 {
		req.Header.Set(headers[i], headers[i+1])
	}
	if c.cookie != nil {
		req.AddCookie(c.cookie)
	}
	rec := httptest.NewRecorder()
	c.h.ServeHTTP(rec, req)
	for _, ck := range rec.Result().Cookies() {
		if ck.Name == "coldsmokelabs_session" {
			if ck.MaxAge < 0 {
				c.cookie = nil
			} else {
				c.cookie = ck
			}
		}
	}
	return rec
}

type profile struct {
	ID        uuid.UUID `json:"id"`
	Email     string    `json:"email"`
	Username  string    `json:"username"`
	City      *string   `json:"city"`
	State     *string   `json:"state"`
	AvatarURL *string   `json:"avatar_url"`
}

func decodeProfile(t *testing.T, rec *httptest.ResponseRecorder) profile {
	t.Helper()
	var p profile
	if err := json.Unmarshal(rec.Body.Bytes(), &p); err != nil {
		t.Fatalf("decode profile: %v (%s)", err, rec.Body.String())
	}
	return p
}

// signUp creates an account the way the app does: sign up, then enter the
// emailed code.
func signUp(t *testing.T, h http.Handler, email, username string) (*client, profile) {
	t.Helper()
	c := &client{t: t, h: h}
	rec := c.do(http.MethodPost, "/api/auth/signup", fmt.Sprintf(`{"email":%q,"username":%q,"password":%q}`, email, username, testPassword))
	if rec.Code != http.StatusAccepted {
		t.Fatalf("signup %s: got %d %s", email, rec.Code, rec.Body.String())
	}
	if c.cookie != nil {
		t.Fatal("signup signed in before the code was entered")
	}
	normalized := strings.ToLower(strings.TrimSpace(email))
	rec = c.do(http.MethodPost, "/api/auth/signup/verify", fmt.Sprintf(`{"email":%q,"code":%q}`, normalized, inbox.take(t, normalized)))
	if rec.Code != http.StatusCreated {
		t.Fatalf("signup verify %s: got %d %s", email, rec.Code, rec.Body.String())
	}
	if c.cookie == nil {
		t.Fatal("signup set no session cookie")
	}
	return c, decodeProfile(t, rec)
}

// signedInRouter signs a new account up and returns a handler whose requests
// all carry its session, plus the account's ID.
func signedInRouter(t *testing.T, q *db.Queries, email string) (http.Handler, uuid.UUID) {
	t.Helper()
	h := newRouter(q)
	c, p := signUp(t, h, email, strings.ReplaceAll(strings.Split(email, "@")[0], ".", "_"))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		r.AddCookie(c.cookie)
		h.ServeHTTP(w, r)
	}), p.ID
}

func TestSignupLoginLogout(t *testing.T) {
	q := setupTestDB(t)
	h := newRouter(q)

	c, p := signUp(t, h, "  Skier@Example.com ", "Skier_One")
	if p.Email != "skier@example.com" || p.Username != "skier_one" {
		t.Errorf("email and username should be normalized: %+v", p)
	}
	ck := c.cookie
	if !ck.HttpOnly || ck.SameSite != http.SameSiteLaxMode || ck.Path != "/" {
		t.Errorf("cookie flags: HttpOnly=%v SameSite=%v Path=%q", ck.HttpOnly, ck.SameSite, ck.Path)
	}

	// The response never carries the hash, and the database never holds the
	// password.
	rec := c.do(http.MethodGet, "/api/me", "")
	if rec.Code != http.StatusOK || strings.Contains(rec.Body.String(), "password") {
		t.Fatalf("GET /api/me: %d %s", rec.Code, rec.Body.String())
	}
	user, err := q.GetUser(context.Background(), p.ID)
	if err != nil {
		t.Fatal(err)
	}
	if user.PasswordHash == nil || !strings.HasPrefix(*user.PasswordHash, "$argon2id$") || strings.Contains(*user.PasswordHash, testPassword) {
		t.Fatalf("stored password_hash isn't an Argon2id hash: %v", user.PasswordHash)
	}

	// Duplicates, case-insensitively.
	anon := &client{t: t, h: h}
	if rec := anon.do(http.MethodPost, "/api/auth/signup", `{"email":"SKIER@example.com","username":"other","password":"`+testPassword+`"}`); rec.Code != http.StatusConflict {
		t.Errorf("duplicate email: got %d", rec.Code)
	}
	if rec := anon.do(http.MethodPost, "/api/auth/signup", `{"email":"b@example.com","username":"SKIER_ONE","password":"`+testPassword+`"}`); rec.Code != http.StatusConflict {
		t.Errorf("duplicate username: got %d", rec.Code)
	}
	for name, body := range map[string]string{
		"short password": `{"email":"c@example.com","username":"cee","password":"short"}`,
		"bad email":      `{"email":"not-an-email","username":"cee","password":"` + testPassword + `"}`,
		"named email":    `{"email":"Cee <c@example.com>","username":"cee","password":"` + testPassword + `"}`,
		"bad username":   `{"email":"c@example.com","username":"no spaces","password":"` + testPassword + `"}`,
	} {
		if rec := anon.do(http.MethodPost, "/api/auth/signup", body); rec.Code != http.StatusBadRequest {
			t.Errorf("%s: got %d, want 400", name, rec.Code)
		}
	}

	// Wrong password and unknown email fail the same way.
	wrong := anon.do(http.MethodPost, "/api/auth/login", `{"email":"skier@example.com","password":"not the password"}`)
	unknown := anon.do(http.MethodPost, "/api/auth/login", `{"email":"nobody@example.com","password":"not the password"}`)
	if wrong.Code != http.StatusUnauthorized || unknown.Code != http.StatusUnauthorized || wrong.Body.String() != unknown.Body.String() {
		t.Errorf("failed logins should match: %d %s / %d %s", wrong.Code, wrong.Body, unknown.Code, unknown.Body)
	}
	if anon.cookie != nil {
		t.Fatal("a failed login set a cookie")
	}

	// A passwordless account (a seeded community test account) can't sign in.
	if _, err := q.CreateUser(context.Background(), db.CreateUserParams{Email: "nopassword@example.com", Username: "nopassword"}); err != nil {
		t.Fatal(err)
	}
	if rec := anon.do(http.MethodPost, "/api/auth/login", `{"email":"nopassword@example.com","password":""}`); rec.Code != http.StatusUnauthorized {
		t.Errorf("passwordless user signed in: %d", rec.Code)
	}

	second := &client{t: t, h: h}
	if rec := second.do(http.MethodPost, "/api/auth/login", `{"email":"Skier@example.com","password":"`+testPassword+`"}`); rec.Code != http.StatusOK || second.cookie == nil {
		t.Fatalf("login: %d %s", rec.Code, rec.Body.String())
	}
	if second.cookie.Value == c.cookie.Value {
		t.Error("each sign-in should get its own session")
	}

	// Logging out ends that session only.
	if rec := second.do(http.MethodPost, "/api/auth/logout", ""); rec.Code != http.StatusNoContent || second.cookie != nil {
		t.Fatalf("logout: %d, cookie %v", rec.Code, second.cookie)
	}
	if rec := c.do(http.MethodGet, "/api/me", ""); rec.Code != http.StatusOK {
		t.Errorf("first session should survive the second's logout: %d", rec.Code)
	}
}

func TestLogoutInvalidatesToken(t *testing.T) {
	q := setupTestDB(t)
	h := newRouter(q)
	c, _ := signUp(t, h, "out@example.com", "outie")
	saved := *c.cookie
	c.do(http.MethodPost, "/api/auth/logout", "")
	replay := &client{t: t, h: h, cookie: &saved}
	if rec := replay.do(http.MethodGet, "/api/me", ""); rec.Code != http.StatusUnauthorized {
		t.Errorf("a logged-out token still works: %d", rec.Code)
	}
}

func TestEverythingNeedsSignIn(t *testing.T) {
	q := setupTestDB(t)
	anon := &client{t: t, h: newRouter(q)}
	for _, path := range []string{"/api/me", "/api/trips", "/api/trips/" + uuid.NewString() + "/plan/draft"} {
		if rec := anon.do(http.MethodGet, path, ""); rec.Code != http.StatusUnauthorized {
			t.Errorf("GET %s signed out: got %d, want 401", path, rec.Code)
		}
	}
	if rec := anon.do(http.MethodPost, "/api/trips", `{"title":"x","state":"CO","avalanche_center":"caic","avalanche_zone":"zone-1","start_date":"2026-12-05","start_time":"06:30"}`); rec.Code != http.StatusUnauthorized {
		t.Errorf("POST /api/trips signed out: got %d", rec.Code)
	}
	forged := &client{t: t, h: anon.h, cookie: &http.Cookie{Name: "coldsmokelabs_session", Value: "made-up-token"}}
	if rec := forged.do(http.MethodGet, "/api/trips", ""); rec.Code != http.StatusUnauthorized {
		t.Errorf("forged cookie: got %d", rec.Code)
	}
}

func TestTripsAreScopedToTheirOwner(t *testing.T) {
	q := setupTestDB(t)
	h := newRouter(q)
	alice, alicePr := signUp(t, h, "alice@example.com", "alice")
	bob, bobPr := signUp(t, h, "bob@example.com", "bob")

	// owner_id in the body is ignored; the session decides.
	rec := alice.do(http.MethodPost, "/api/trips", fmt.Sprintf(`{"owner_id":%q,"title":"Alice's trip","state":"CO","avalanche_center":"caic","avalanche_zone":"zone-1","start_date":"2026-12-05","start_time":"06:30"}`, bobPr.ID))
	if rec.Code != http.StatusCreated {
		t.Fatalf("create trip: %d %s", rec.Code, rec.Body.String())
	}
	var trip db.Trip
	_ = json.Unmarshal(rec.Body.Bytes(), &trip)
	if trip.OwnerID != alicePr.ID {
		t.Fatalf("trip owner = %s, want alice", trip.OwnerID)
	}

	base := "/api/trips/" + trip.ID.String()
	if rec := alice.do(http.MethodGet, base, ""); rec.Code != http.StatusOK {
		t.Errorf("owner GET: %d", rec.Code)
	}
	for _, c := range []struct{ method, path, body string }{
		{http.MethodGet, base, ""},
		{http.MethodPatch, base + "/status", `{"status":"tour"}`},
		{http.MethodGet, base + "/plan/draft", ""},
		{http.MethodPut, base + "/reflection", `{"summary":"mine now"}`},
		{http.MethodPost, base + "/observations", `{"observation_type":"weather"}`},
		{http.MethodGet, base + "/routes/planned", ""},
		{http.MethodDelete, base + "/routes/planned", ""},
	} {
		if rec := bob.do(c.method, c.path, c.body); rec.Code != http.StatusNotFound {
			t.Errorf("bob %s %s: got %d, want 404", c.method, c.path, rec.Code)
		}
	}
	rec = bob.do(http.MethodGet, "/api/trips", "")
	if strings.TrimSpace(rec.Body.String()) != "[]" {
		t.Errorf("bob's list should be empty: %s", rec.Body.String())
	}

	// Observations are credited to the session user.
	rec = alice.do(http.MethodPost, base+"/observations", fmt.Sprintf(`{"created_by":%q,"observation_type":"weather"}`, bobPr.ID))
	if rec.Code != http.StatusCreated {
		t.Fatalf("create observation: %d %s", rec.Code, rec.Body.String())
	}
	var obs db.Observation
	_ = json.Unmarshal(rec.Body.Bytes(), &obs)
	if obs.CreatedBy != alicePr.ID {
		t.Errorf("observation created_by = %s, want alice", obs.CreatedBy)
	}

	// A snow test on Bob's own trip can't point at Alice's observation.
	rec = bob.do(http.MethodPost, "/api/trips", `{"title":"Bob's trip","state":"UT","avalanche_center":"uac","avalanche_zone":"zone-1","start_date":"2026-12-05","start_time":"06:30"}`)
	var bobTrip db.Trip
	_ = json.Unmarshal(rec.Body.Bytes(), &bobTrip)
	rec = bob.do(http.MethodPost, "/api/trips/"+bobTrip.ID.String()+"/snow-tests", fmt.Sprintf(`{"test_type":"compression_test","observation_id":%q}`, obs.ID))
	if rec.Code != http.StatusBadRequest {
		t.Errorf("cross-trip observation link: got %d, want 400", rec.Code)
	}
}

func TestCrossSiteWritesAreRefused(t *testing.T) {
	q := setupTestDB(t)
	h := newRouter(q)
	c, _ := signUp(t, h, "csrf@example.com", "csrf")
	if rec := c.do(http.MethodPost, "/api/trips", `{"title":"x","state":"CO","avalanche_center":"caic","avalanche_zone":"zone-1","start_date":"2026-12-05","start_time":"06:30"}`, "Sec-Fetch-Site", "cross-site", "Origin", "https://evil.example"); rec.Code != http.StatusForbidden {
		t.Errorf("cross-site POST: got %d, want 403", rec.Code)
	}
	if rec := c.do(http.MethodPost, "/api/trips", `{"title":"x","state":"CO","avalanche_center":"caic","avalanche_zone":"zone-1","start_date":"2026-12-05","start_time":"06:30"}`, "Sec-Fetch-Site", "same-site", "Origin", "http://localhost:5173"); rec.Code != http.StatusCreated {
		t.Errorf("POST from the allowed dev origin: got %d %s", rec.Code, rec.Body.String())
	}
	rec := c.do(http.MethodOptions, "/api/trips", "", "Origin", "http://localhost:5173", "Access-Control-Request-Method", "POST")
	if rec.Header().Get("Access-Control-Allow-Origin") != "http://localhost:5173" || rec.Header().Get("Access-Control-Allow-Credentials") != "true" {
		t.Errorf("preflight from the dev origin: %v", rec.Header())
	}
	rec = c.do(http.MethodOptions, "/api/trips", "", "Origin", "https://evil.example", "Access-Control-Request-Method", "POST")
	if rec.Header().Get("Access-Control-Allow-Origin") != "" {
		t.Errorf("preflight from another origin was allowed")
	}
}

func TestProfileEdits(t *testing.T) {
	q := setupTestDB(t)
	h := newRouter(q)
	c, _ := signUp(t, h, "edit@example.com", "editor")
	signUp(t, h, "taken@example.com", "taken")

	rec := c.do(http.MethodPut, "/api/me", `{"username":"New_Name","city":"  Crested   Butte ","state":"co"}`)
	p := decodeProfile(t, rec)
	if rec.Code != http.StatusOK || p.Username != "new_name" || p.City == nil || *p.City != "Crested Butte" || p.State == nil || *p.State != "CO" {
		t.Fatalf("update profile: %d %s", rec.Code, rec.Body.String())
	}
	if rec := c.do(http.MethodPut, "/api/me", `{"username":"taken"}`); rec.Code != http.StatusConflict {
		t.Errorf("taken username: %d", rec.Code)
	}
	if rec := c.do(http.MethodPut, "/api/me", `{"username":"new_name","state":"XX"}`); rec.Code != http.StatusBadRequest {
		t.Errorf("bad state: %d", rec.Code)
	}
	rec = c.do(http.MethodPut, "/api/me", `{"username":"new_name","city":"","state":""}`)
	if p := decodeProfile(t, rec); p.City != nil || p.State != nil {
		t.Errorf("clearing the location: %s", rec.Body.String())
	}

	// Email changes need the current password.
	if rec := c.do(http.MethodPut, "/api/me/email", `{"email":"moved@example.com","current_password":"wrong password!"}`); rec.Code != http.StatusForbidden {
		t.Errorf("email change with a wrong password: %d", rec.Code)
	}
	if rec := c.do(http.MethodPut, "/api/me/email", `{"email":"taken@example.com","current_password":"`+testPassword+`"}`); rec.Code != http.StatusConflict {
		t.Errorf("email change to a taken address: %d", rec.Code)
	}
	rec = c.do(http.MethodPut, "/api/me/email", `{"email":"Moved@example.com","current_password":"`+testPassword+`"}`)
	if p := decodeProfile(t, rec); rec.Code != http.StatusOK || p.Email != "moved@example.com" {
		t.Errorf("email change: %d %s", rec.Code, rec.Body.String())
	}
}

func TestPasswordChangeSignsOutOtherSessions(t *testing.T) {
	q := setupTestDB(t)
	h := newRouter(q)
	c, _ := signUp(t, h, "pw@example.com", "pw_user")
	other := &client{t: t, h: h}
	other.do(http.MethodPost, "/api/auth/login", `{"email":"pw@example.com","password":"`+testPassword+`"}`)

	if rec := c.do(http.MethodPut, "/api/me/password", `{"current_password":"not it at all","new_password":"a brand new passphrase"}`); rec.Code != http.StatusForbidden {
		t.Errorf("wrong current password: %d", rec.Code)
	}
	if rec := c.do(http.MethodPut, "/api/me/password", `{"current_password":"`+testPassword+`","new_password":"short"}`); rec.Code != http.StatusBadRequest {
		t.Errorf("short new password: %d", rec.Code)
	}
	if rec := c.do(http.MethodPut, "/api/me/password", `{"current_password":"`+testPassword+`","new_password":"a brand new passphrase"}`); rec.Code != http.StatusNoContent {
		t.Fatalf("change password: %d %s", rec.Code, rec.Body.String())
	}
	if rec := c.do(http.MethodGet, "/api/me", ""); rec.Code != http.StatusOK {
		t.Errorf("this session should stay signed in: %d", rec.Code)
	}
	if rec := other.do(http.MethodGet, "/api/me", ""); rec.Code != http.StatusUnauthorized {
		t.Errorf("other session should be signed out: %d", rec.Code)
	}
	fresh := &client{t: t, h: h}
	if rec := fresh.do(http.MethodPost, "/api/auth/login", `{"email":"pw@example.com","password":"a brand new passphrase"}`); rec.Code != http.StatusOK {
		t.Errorf("login with the new password: %d", rec.Code)
	}
}

func TestLoginRateLimit(t *testing.T) {
	q := setupTestDB(t)
	h := newRouter(q)
	signUp(t, h, "target@example.com", "target")
	attacker := &client{t: t, h: h}
	var last int
	for i := 0; i < 11; i++ {
		last = attacker.do(http.MethodPost, "/api/auth/login", `{"email":"target@example.com","password":"guess number `+fmt.Sprint(i)+`"}`, "CF-Connecting-IP", fmt.Sprintf("198.51.100.%d", i)).Code
	}
	if last != http.StatusTooManyRequests {
		t.Errorf("11th guess at one account from many IPs: got %d, want 429", last)
	}
}

func TestAvatar(t *testing.T) {
	q := setupTestDB(t)
	h := newRouter(q)
	c, _ := signUp(t, h, "pic@example.com", "pic")

	// A 1200 × 800 opaque PNG: stored as a 512 × 512 JPEG.
	img := image.NewRGBA(image.Rect(0, 0, 1200, 800))
	for y := 0; y < 800; y++ {
		for x := 0; x < 1200; x++ {
			img.Set(x, y, color.RGBA{uint8(x), uint8(y), 120, 255})
		}
	}
	var buf bytes.Buffer
	_ = png.Encode(&buf, img)

	rec := c.do(http.MethodPut, "/api/me/avatar", buf.String(), "Content-Type", "image/png")
	p := decodeProfile(t, rec)
	if rec.Code != http.StatusOK || p.AvatarURL == nil || !strings.HasPrefix(*p.AvatarURL, "/api/me/avatar?v=") {
		t.Fatalf("upload: %d %s", rec.Code, rec.Body.String())
	}
	rec = c.do(http.MethodGet, *p.AvatarURL, "")
	if rec.Code != http.StatusOK || rec.Header().Get("Content-Type") != "image/jpeg" || rec.Header().Get("X-Content-Type-Options") != "nosniff" {
		t.Fatalf("GET avatar: %d %v", rec.Code, rec.Header())
	}
	cfg, format, err := image.DecodeConfig(bytes.NewReader(rec.Body.Bytes()))
	if err != nil || format != "jpeg" || cfg.Width != 512 || cfg.Height != 512 {
		t.Errorf("stored avatar: %s %dx%d err=%v", format, cfg.Width, cfg.Height, err)
	}

	if rec := c.do(http.MethodPut, "/api/me/avatar", "<svg onload=alert(1)>", "Content-Type", "image/png"); rec.Code != http.StatusBadRequest {
		t.Errorf("non-image upload: %d", rec.Code)
	}
	if rec := (&client{t: t, h: h}).do(http.MethodGet, "/api/me/avatar", ""); rec.Code != http.StatusUnauthorized {
		t.Errorf("signed-out avatar GET: %d", rec.Code)
	}

	rec = c.do(http.MethodDelete, "/api/me/avatar", "")
	if p := decodeProfile(t, rec); p.AvatarURL != nil {
		t.Errorf("after delete: %s", rec.Body.String())
	}
	if rec := c.do(http.MethodGet, "/api/me/avatar", ""); rec.Code != http.StatusNotFound {
		t.Errorf("GET after delete: %d", rec.Code)
	}
}
