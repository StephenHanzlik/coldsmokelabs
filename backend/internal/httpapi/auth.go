package httpapi

import (
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"net/mail"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"coldsmokelabs/internal/auth"
	"coldsmokelabs/internal/db"
)

// Rate limits on the endpoints that check passwords or create accounts. Per
// IP, they slow anyone guessing at many accounts; per email, they stop a
// guessing run against one account even from many addresses. The per-email
// limit counts only failures and clears on success, so it can lock an
// account's sign-in for at most one window.
type authLimits struct {
	signupByIP    *auth.Limiter
	loginByIP     *auth.Limiter
	loginByEmail  *auth.Limiter
	passwordByUID *auth.Limiter
}

func newAuthLimits() authLimits {
	return authLimits{
		signupByIP:    auth.NewLimiter(10, time.Hour),
		loginByIP:     auth.NewLimiter(30, 15*time.Minute),
		loginByEmail:  auth.NewLimiter(10, 15*time.Minute),
		passwordByUID: auth.NewLimiter(10, 15*time.Minute),
	}
}

const maxJSONBody = 64 << 10

// decodeBody reads a small JSON request body into v.
func decodeBody(w http.ResponseWriter, r *http.Request, v any) bool {
	r.Body = http.MaxBytesReader(w, r.Body, maxJSONBody)
	if err := json.NewDecoder(r.Body).Decode(v); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return false
	}
	return true
}

var usernamePattern = regexp.MustCompile(`^[a-z0-9][a-z0-9_-]{2,29}$`)

const usernameRule = "username must be 3 to 30 characters: lowercase letters, numbers, hyphens, and underscores, starting with a letter or number"

func normalizeUsername(raw string) (string, bool) {
	u := strings.ToLower(strings.TrimSpace(raw))
	return u, usernamePattern.MatchString(u)
}

// normalizeEmail lowercases and checks an address. It accepts a bare
// address only ("a@b.co", not "Name <a@b.co>").
func normalizeEmail(raw string) (string, bool) {
	e := strings.ToLower(strings.TrimSpace(raw))
	if len(e) > 254 {
		return "", false
	}
	addr, err := mail.ParseAddress(e)
	if err != nil || addr.Address != e {
		return "", false
	}
	at := strings.LastIndexByte(e, '@')
	return e, at > 0 && strings.Contains(e[at+1:], ".")
}

func checkPassword(p string) string {
	if utf8.RuneCountInString(p) < auth.MinPasswordLen {
		return "password must be at least 12 characters"
	}
	if len(p) > auth.MaxPasswordLen {
		return "password must be at most 256 characters"
	}
	return ""
}

// uniqueViolation names the constraint a duplicate insert or update hit, or
// "" for any other error.
func uniqueViolation(err error) string {
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "23505" {
		return pgErr.ConstraintName
	}
	return ""
}

func writeDuplicate(w http.ResponseWriter, constraint string) bool {
	switch constraint {
	case "users_email_key":
		writeError(w, http.StatusConflict, "an account with that email already exists")
	case "users_username_key":
		writeError(w, http.StatusConflict, "that username is taken")
	default:
		return false
	}
	return true
}

// signupIfOpen refuses every sign-up unless the server was started with
// sign-ups open.
func (s *Server) signupIfOpen(w http.ResponseWriter, r *http.Request) {
	if !s.opts.AllowSignup {
		writeError(w, http.StatusForbidden, "sign-ups are closed")
		return
	}
	s.signup(w, r)
}

type signupRequest struct {
	Email    string `json:"email"`
	Username string `json:"username"`
	Password string `json:"password"`
}

func (s *Server) signup(w http.ResponseWriter, r *http.Request) {
	if !s.limits.signupByIP.Allow(clientIP(r)) {
		writeError(w, http.StatusTooManyRequests, "too many new accounts from this network; try again later")
		return
	}
	var req signupRequest
	if !decodeBody(w, r, &req) {
		return
	}
	email, ok := normalizeEmail(req.Email)
	if !ok {
		writeError(w, http.StatusBadRequest, "enter a valid email address")
		return
	}
	username, ok := normalizeUsername(req.Username)
	if !ok {
		writeError(w, http.StatusBadRequest, usernameRule)
		return
	}
	if msg := checkPassword(req.Password); msg != "" {
		writeError(w, http.StatusBadRequest, msg)
		return
	}
	hash, err := auth.HashPassword(req.Password)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to create account")
		return
	}
	user, err := s.q.CreateUser(r.Context(), db.CreateUserParams{Email: email, Username: username, PasswordHash: &hash})
	if err != nil {
		if writeDuplicate(w, uniqueViolation(err)) {
			return
		}
		writeError(w, http.StatusInternalServerError, "failed to create account")
		return
	}
	if err := s.startSession(r.Context(), w, user.ID); err != nil {
		writeError(w, http.StatusInternalServerError, "account created, but signing in failed; try signing in")
		return
	}
	s.writeProfile(w, r, user.ID, http.StatusCreated)
}

type loginRequest struct {
	Email    string `json:"email"`
	Password string `json:"password"`
}

// The one message for every failed sign-in, so it never tells anyone
// whether an email has an account.
const badLogin = "incorrect email or password"

func (s *Server) login(w http.ResponseWriter, r *http.Request) {
	if !s.limits.loginByIP.Allow(clientIP(r)) {
		writeError(w, http.StatusTooManyRequests, "too many sign-in attempts; try again in a few minutes")
		return
	}
	var req loginRequest
	if !decodeBody(w, r, &req) {
		return
	}
	email := strings.ToLower(strings.TrimSpace(req.Email))
	if s.limits.loginByEmail.Blocked(email) {
		writeError(w, http.StatusTooManyRequests, "too many sign-in attempts; try again in a few minutes")
		return
	}
	if len(req.Password) > auth.MaxPasswordLen {
		writeError(w, http.StatusUnauthorized, badLogin)
		return
	}

	user, err := s.q.GetUserByEmail(r.Context(), email)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusInternalServerError, "failed to sign in")
		return
	}
	if err != nil || user.PasswordHash == nil {
		auth.SpendHashTime(req.Password) // same timing as a wrong password
		s.limits.loginByEmail.Allow(email)
		writeError(w, http.StatusUnauthorized, badLogin)
		return
	}
	ok, err := auth.VerifyPassword(req.Password, *user.PasswordHash)
	if err != nil {
		log.Printf("login: user %s has an unreadable password hash: %v", user.ID, err)
	}
	if !ok {
		s.limits.loginByEmail.Allow(email)
		writeError(w, http.StatusUnauthorized, badLogin)
		return
	}
	s.limits.loginByEmail.Reset(email)

	if auth.NeedsRehash(*user.PasswordHash) {
		if h, err := auth.HashPassword(req.Password); err == nil {
			_ = s.q.UpdateUserPasswordHash(r.Context(), db.UpdateUserPasswordHashParams{ID: user.ID, PasswordHash: &h})
		}
	}
	if err := s.startSession(r.Context(), w, user.ID); err != nil {
		writeError(w, http.StatusInternalServerError, "failed to sign in")
		return
	}
	s.writeProfile(w, r, user.ID, http.StatusOK)
}

// logout ends this browser's session. It works without a valid session too,
// so a stale cookie can always be cleared.
func (s *Server) logout(w http.ResponseWriter, r *http.Request) {
	if c, err := r.Cookie(s.cookieName()); err == nil && c.Value != "" {
		_ = s.q.DeleteSession(r.Context(), auth.HashSessionToken(c.Value))
	}
	s.clearSessionCookie(w)
	w.WriteHeader(http.StatusNoContent)
}
