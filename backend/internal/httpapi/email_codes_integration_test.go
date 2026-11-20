package httpapi_test

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"strings"
	"testing"
	"time"

	"coldsmokelabs/internal/db"
	"coldsmokelabs/internal/httpapi"
	"coldsmokelabs/internal/telemetry"
)

func TestAuthOptions(t *testing.T) {
	q := setupTestDB(t)
	paths := &fakeRunout{}
	for name, tc := range map[string]struct {
		opts          httpapi.Options
		wantSignup    bool
		wantReset     bool
		wantCommunity bool
		wantRunout    bool
	}{
		"closed, no email":   {httpapi.Options{}, false, false, false, false},
		"open, no email":     {httpapi.Options{AllowSignup: true}, false, false, false, false},
		"closed, with email": {httpapi.Options{Mailer: inbox}, false, true, false, false},
		"open, with email":   {httpapi.Options{AllowSignup: true, Mailer: inbox}, true, true, false, false},
		"community on":       {httpapi.Options{Community: true}, false, false, true, false},
		// The legal pages describe the avalanche paths only where everyone
		// gets them, not while RUNOUT_USERS limits them to a few accounts.
		"runout for everyone": {httpapi.Options{Runout: paths}, false, false, false, true},
		"runout for a few":    {httpapi.Options{Runout: paths, RunoutUsers: []string{"tester"}}, false, false, false, false},
	} {
		c := &client{t: t, h: httpapi.NewRouter(q, nil, httpapi.Layers{}, tc.opts)}
		rec := c.do(http.MethodGet, "/api/auth/options", "")
		var got struct {
			Signup        bool `json:"signup"`
			PasswordReset bool `json:"password_reset"`
			Community     bool `json:"community"`
			Runout        bool `json:"runout"`
		}
		if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil || rec.Code != http.StatusOK {
			t.Fatalf("%s: %d %s", name, rec.Code, rec.Body.String())
		}
		if got.Signup != tc.wantSignup || got.PasswordReset != tc.wantReset || got.Community != tc.wantCommunity || got.Runout != tc.wantRunout {
			t.Errorf("%s: got %+v", name, got)
		}
	}

	// Sign-up open but no way to send the code: refused before anything is stored.
	c := &client{t: t, h: httpapi.NewRouter(q, nil, httpapi.Layers{}, httpapi.Options{AllowSignup: true})}
	if rec := c.do(http.MethodPost, "/api/auth/signup", `{"email":"x@example.com","username":"xavier","password":"`+testPassword+`"}`); rec.Code != http.StatusServiceUnavailable {
		t.Errorf("sign-up with no mailer: %d %s", rec.Code, rec.Body.String())
	}
	if rec := c.do(http.MethodPost, "/api/auth/password-reset", `{"email":"x@example.com"}`); rec.Code != http.StatusServiceUnavailable {
		t.Errorf("reset with no mailer: %d %s", rec.Code, rec.Body.String())
	}
}

// signupEvents captures the "signup" lines written during a test.
func signupEvents(t *testing.T) *bytes.Buffer {
	t.Helper()
	var buf bytes.Buffer
	prev := telemetry.Logger
	telemetry.Logger = slog.New(slog.NewJSONHandler(&buf, nil))
	t.Cleanup(func() { telemetry.Logger = prev })
	return &buf
}

func stagesLogged(t *testing.T, buf *bytes.Buffer) []string {
	t.Helper()
	var stages []string
	for _, line := range strings.Split(strings.TrimSpace(buf.String()), "\n") {
		var e struct{ Msg, Stage string }
		if json.Unmarshal([]byte(line), &e) == nil && e.Msg == "signup" {
			stages = append(stages, e.Stage)
		}
	}
	return stages
}

func TestSignupNeedsTheEmailedCode(t *testing.T) {
	q := setupTestDB(t)
	events := signupEvents(t)
	ctx := context.Background()
	h := newRouter(q)
	anon := &client{t: t, h: h}
	body := `{"email":"New@Example.com","username":"newbie","password":"` + testPassword + `"}`

	rec := anon.do(http.MethodPost, "/api/auth/signup", body)
	if rec.Code != http.StatusAccepted || !strings.Contains(rec.Body.String(), `"new@example.com"`) || anon.cookie != nil {
		t.Fatalf("signup: %d %s", rec.Code, rec.Body.String())
	}
	if _, err := q.GetUserByEmail(ctx, "new@example.com"); err == nil {
		t.Fatal("the account exists before the code was entered")
	}
	if rec := anon.do(http.MethodPost, "/api/auth/signup", body); rec.Code != http.StatusTooManyRequests {
		t.Errorf("a second code straight away: %d", rec.Code)
	}
	code := inbox.take(t, "new@example.com")
	stored, err := q.GetEmailCode(ctx, db.GetEmailCodeParams{Purpose: "signup", Email: "new@example.com"})
	if err != nil || strings.Contains(string(stored.CodeHash), code) || stored.PasswordHash == nil || !strings.HasPrefix(*stored.PasswordHash, "$argon2id$") {
		t.Fatalf("stored code row: %+v %v", stored, err)
	}

	wrong := "000000"
	if code == wrong {
		wrong = "111111"
	}
	for name, c := range map[string]string{"letters": "12ab56", "too short": "123", "wrong": wrong} {
		if rec := anon.do(http.MethodPost, "/api/auth/signup/verify", fmt.Sprintf(`{"email":"new@example.com","code":%q}`, c)); rec.Code != http.StatusBadRequest || anon.cookie != nil {
			t.Errorf("%s code: %d %s", name, rec.Code, rec.Body.String())
		}
	}
	// The code belongs to its address.
	if rec := anon.do(http.MethodPost, "/api/auth/signup/verify", fmt.Sprintf(`{"email":"other@example.com","code":%q}`, code)); rec.Code != http.StatusBadRequest {
		t.Errorf("code for another address: %d", rec.Code)
	}
	// Spaced, as someone might paste it.
	rec = anon.do(http.MethodPost, "/api/auth/signup/verify", fmt.Sprintf(`{"email":"NEW@example.com","code":%q}`, code[:3]+" "+code[3:]))
	if rec.Code != http.StatusCreated || anon.cookie == nil {
		t.Fatalf("verify: %d %s", rec.Code, rec.Body.String())
	}
	if p := decodeProfile(t, rec); p.Email != "new@example.com" || p.Username != "newbie" {
		t.Errorf("profile: %+v", p)
	}
	if rec := (&client{t: t, h: h}).do(http.MethodPost, "/api/auth/signup/verify", fmt.Sprintf(`{"email":"new@example.com","code":%q}`, code)); rec.Code != http.StatusBadRequest {
		t.Errorf("the code worked twice: %d", rec.Code)
	}
	// One code sent (the refused resend isn't counted) and one account made,
	// with nothing that says whose.
	if got := strings.Join(stagesLogged(t, events), ","); got != "code_sent,created" {
		t.Errorf("signup events: %q", got)
	}
	if strings.Contains(events.String(), "example.com") || strings.Contains(events.String(), "newbie") {
		t.Errorf("signup event names the person: %s", events.String())
	}
	login := &client{t: t, h: h}
	if rec := login.do(http.MethodPost, "/api/auth/login", `{"email":"new@example.com","password":"`+testPassword+`"}`); rec.Code != http.StatusOK {
		t.Errorf("login after sign-up: %d", rec.Code)
	}

	// The email must be free (and the username), and nothing is sent when it isn't.
	if rec := anon.do(http.MethodPost, "/api/auth/signup", `{"email":"new@example.com","username":"someone","password":"`+testPassword+`"}`); rec.Code != http.StatusConflict ||
		!strings.Contains(rec.Body.String(), "an account with that email already exists") {
		t.Errorf("taken email: %d %s", rec.Code, rec.Body.String())
	}
	if rec := anon.do(http.MethodPost, "/api/auth/signup", `{"email":"fresh@example.com","username":"NEWBIE","password":"`+testPassword+`"}`); rec.Code != http.StatusConflict {
		t.Errorf("taken username: %d %s", rec.Code, rec.Body.String())
	}
	if inbox.count("new@example.com")+inbox.count("fresh@example.com") != 0 {
		t.Error("a code was sent for a taken email or username")
	}
}

func TestSignupCodeAllowsFiveTries(t *testing.T) {
	q := setupTestDB(t)
	h := newRouter(q)
	anon := &client{t: t, h: h}
	anon.do(http.MethodPost, "/api/auth/signup", `{"email":"guess@example.com","username":"guesser","password":"`+testPassword+`"}`)
	code := inbox.take(t, "guess@example.com")
	wrong := "000000"
	if code == wrong {
		wrong = "111111"
	}
	for i := 0; i < 5; i++ {
		anon.do(http.MethodPost, "/api/auth/signup/verify", `{"email":"guess@example.com","code":"`+wrong+`"}`)
	}
	rec := anon.do(http.MethodPost, "/api/auth/signup/verify", fmt.Sprintf(`{"email":"guess@example.com","code":%q}`, code))
	if rec.Code != http.StatusBadRequest || !strings.Contains(rec.Body.String(), "send a new one") {
		t.Errorf("the right code after five wrong ones: %d %s", rec.Code, rec.Body.String())
	}
}

func TestPasswordReset(t *testing.T) {
	q := setupTestDB(t)
	ctx := context.Background()
	h := newRouter(q)
	c, _ := signUp(t, h, "forgot@example.com", "forgetful")
	other := &client{t: t, h: h}
	other.do(http.MethodPost, "/api/auth/login", `{"email":"forgot@example.com","password":"`+testPassword+`"}`)
	// Passwordless, like the seeded accounts.
	if _, err := q.CreateUser(ctx, db.CreateUserParams{Email: "demo@example.com", Username: "demo"}); err != nil {
		t.Fatal(err)
	}

	// Every address gets the same answer, account or not.
	anon := &client{t: t, h: h}
	var answers []string
	for _, email := range []string{"forgot@example.com", "nobody@example.com", "demo@example.com"} {
		rec := anon.do(http.MethodPost, "/api/auth/password-reset", fmt.Sprintf(`{"email":%q}`, email))
		if rec.Code != http.StatusAccepted {
			t.Fatalf("reset %s: %d %s", email, rec.Code, rec.Body.String())
		}
		answers = append(answers, strings.Replace(rec.Body.String(), email, "", 1))
	}
	if answers[0] != answers[1] || answers[1] != answers[2] {
		t.Errorf("answers differ: %q", answers)
	}
	code := inbox.take(t, "forgot@example.com")
	time.Sleep(200 * time.Millisecond)
	if inbox.count("nobody@example.com")+inbox.count("demo@example.com") != 0 {
		t.Error("a reset code went to an address with no password to reset")
	}

	// Wrong code, no code row, and no account all read the same.
	wrong := "000000"
	if code == wrong {
		wrong = "111111"
	}
	bad := anon.do(http.MethodPost, "/api/auth/password-reset/confirm", `{"email":"forgot@example.com","code":"`+wrong+`","password":"a whole new passphrase"}`)
	none := anon.do(http.MethodPost, "/api/auth/password-reset/confirm", `{"email":"nobody@example.com","code":"`+wrong+`","password":"a whole new passphrase"}`)
	if bad.Code != http.StatusBadRequest || bad.Body.String() != none.Body.String() {
		t.Errorf("failed resets should match: %d %s / %d %s", bad.Code, bad.Body, none.Code, none.Body)
	}
	// A short password is refused before the code is checked.
	if rec := anon.do(http.MethodPost, "/api/auth/password-reset/confirm", fmt.Sprintf(`{"email":"forgot@example.com","code":%q,"password":"short"}`, code)); rec.Code != http.StatusBadRequest {
		t.Errorf("short password: %d", rec.Code)
	}

	rec := anon.do(http.MethodPost, "/api/auth/password-reset/confirm", fmt.Sprintf(`{"email":"forgot@example.com","code":%q,"password":"a whole new passphrase"}`, code))
	if rec.Code != http.StatusOK || anon.cookie == nil {
		t.Fatalf("confirm: %d %s", rec.Code, rec.Body.String())
	}
	if rec := anon.do(http.MethodGet, "/api/me", ""); rec.Code != http.StatusOK {
		t.Errorf("signed in after reset: %d", rec.Code)
	}
	for name, s := range map[string]*client{"first": c, "second": other} {
		if rec := s.do(http.MethodGet, "/api/me", ""); rec.Code != http.StatusUnauthorized {
			t.Errorf("%s session should be signed out by the reset: %d", name, rec.Code)
		}
	}
	if rec := (&client{t: t, h: h}).do(http.MethodPost, "/api/auth/login", `{"email":"forgot@example.com","password":"`+testPassword+`"}`); rec.Code != http.StatusUnauthorized {
		t.Errorf("old password still works: %d", rec.Code)
	}
	if rec := (&client{t: t, h: h}).do(http.MethodPost, "/api/auth/login", `{"email":"forgot@example.com","password":"a whole new passphrase"}`); rec.Code != http.StatusOK {
		t.Errorf("new password: %d", rec.Code)
	}
	if rec := (&client{t: t, h: h}).do(http.MethodPost, "/api/auth/password-reset/confirm", fmt.Sprintf(`{"email":"forgot@example.com","code":%q,"password":"yet another passphrase"}`, code)); rec.Code != http.StatusBadRequest {
		t.Errorf("the reset code worked twice: %d", rec.Code)
	}
}
