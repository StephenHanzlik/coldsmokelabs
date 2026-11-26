package httpapi

import (
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"unicode"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"coldsmokelabs/internal/auth"
	"coldsmokelabs/internal/db"
)

// profileResponse is the signed-in user's own profile. Built field by field
// rather than from db.User, so the password hash can never end up in a
// response.
type profileResponse struct {
	ID        uuid.UUID `json:"id"`
	Email     string    `json:"email"`
	Username  string    `json:"username"`
	City      *string   `json:"city"`
	State     *string   `json:"state"`
	AvatarURL *string   `json:"avatar_url"`
	// ProductNews: the account opted in to email about new features.
	ProductNews bool     `json:"product_news"`
	CreatedAt   string   `json:"created_at"`
	Features    features `json:"features"`
}

// features are the deployment's feature flags that the app needs to know,
// sent with the profile so the app has them as soon as someone signs in.
type features struct {
	Community bool `json:"community"`
	// Runout: this user gets the avalanche path check and its technical
	// notes (runoutFor).
	Runout bool `json:"runout"`
	// RunoutTuning: this user may set the check's model settings
	// (runoutTuningFor).
	RunoutTuning bool `json:"runout_tuning"`
	// PlanCheck: the Plan check is on (Options.PlanCheck).
	PlanCheck bool `json:"plan_check"`
	// AvaFrame: Vertex can run AvaFrame too (this user tunes
	// the model, and Options.AvaFrame is set).
	AvaFrame bool `json:"avaframe"`
	// Com1DFA: Vertex can run com1DFA too (this user tunes the model, and
	// Options.Com1DFA is set).
	Com1DFA bool `json:"com1dfa"`
}

func (s *Server) writeProfile(w http.ResponseWriter, r *http.Request, userID uuid.UUID, status int) {
	p, err := s.q.GetProfile(r.Context(), userID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to load profile")
		return
	}
	resp := profileResponse{
		ID:          p.ID,
		Email:       p.Email,
		Username:    p.Username,
		City:        p.City,
		State:       p.State,
		ProductNews: p.ProductNewsAt.Valid,
		CreatedAt:   p.CreatedAt.Time.UTC().Format("2006-01-02T15:04:05Z"),
		Features: features{Community: s.opts.Community, Runout: s.runoutFor(p.Username), RunoutTuning: s.runoutTuningFor(p.Username), PlanCheck: s.opts.PlanCheck,
			AvaFrame: s.opts.AvaFrame != nil && s.runoutTuningFor(p.Username),
			Com1DFA:  s.opts.Com1DFA != nil && s.runoutTuningFor(p.Username)},
	}
	if p.AvatarUpdatedAt.Valid {
		// The version changes with each upload, so browsers can cache an
		// avatar and still pick up a new one at once.
		u := fmt.Sprintf("/api/me/avatar?v=%d", p.AvatarUpdatedAt.Time.UnixMilli())
		resp.AvatarURL = &u
	}
	writeJSON(w, status, resp)
}

func (s *Server) getMe(w http.ResponseWriter, r *http.Request) {
	s.writeProfile(w, r, currentUserID(r), http.StatusOK)
}

type updateProfileRequest struct {
	Username string  `json:"username"`
	City     *string `json:"city"`
	State    *string `json:"state"`
}

// cleanCity trims a city name and checks it's plain text: 1 to 100
// characters, no control characters. Empty means no city.
func cleanCity(raw *string) (*string, bool) {
	if raw == nil {
		return nil, true
	}
	c := strings.Join(strings.Fields(*raw), " ")
	if c == "" {
		return nil, true
	}
	if len([]rune(c)) > 100 {
		return nil, false
	}
	for _, r := range c {
		if unicode.IsControl(r) {
			return nil, false
		}
	}
	return &c, true
}

// updateMe replaces the profile's username and location.
func (s *Server) updateMe(w http.ResponseWriter, r *http.Request) {
	var req updateProfileRequest
	if !decodeBody(w, r, &req) {
		return
	}
	username, ok := normalizeUsername(req.Username)
	if !ok {
		writeError(w, http.StatusBadRequest, usernameRule)
		return
	}
	city, ok := cleanCity(req.City)
	if !ok {
		writeError(w, http.StatusBadRequest, "city must be at most 100 characters of plain text")
		return
	}
	var state *string
	if req.State != nil && *req.State != "" {
		st := strings.ToUpper(*req.State)
		if !usStates[st] {
			writeError(w, http.StatusBadRequest, "state must be a two-letter US state code")
			return
		}
		state = &st
	}
	err := s.q.UpdateProfile(r.Context(), db.UpdateProfileParams{ID: currentUserID(r), Username: username, City: city, State: state})
	if err != nil {
		if writeDuplicate(w, uniqueViolation(err)) {
			return
		}
		writeError(w, http.StatusInternalServerError, "failed to save profile")
		return
	}
	s.writeProfile(w, r, currentUserID(r), http.StatusOK)
}

type productNewsRequest struct {
	Subscribed *bool `json:"subscribed"`
}

// setProductNews turns the account's product news email on or off.
func (s *Server) setProductNews(w http.ResponseWriter, r *http.Request) {
	var req productNewsRequest
	if !decodeBody(w, r, &req) {
		return
	}
	if req.Subscribed == nil {
		writeError(w, http.StatusBadRequest, "subscribed must be true or false")
		return
	}
	if err := s.q.SetProductNews(r.Context(), db.SetProductNewsParams{ID: currentUserID(r), Subscribed: *req.Subscribed}); err != nil {
		writeError(w, http.StatusInternalServerError, "failed to save product news choice")
		return
	}
	s.writeProfile(w, r, currentUserID(r), http.StatusOK)
}

// confirmPassword checks the signed-in user's current password before a
// sensitive change, so someone with brief access to an open browser can't
// take over the account. It writes the error response itself.
func (s *Server) confirmPassword(w http.ResponseWriter, r *http.Request, password string) bool {
	uid := currentUserID(r)
	if !s.limits.passwordByUID.Allow(uid.String()) {
		writeError(w, http.StatusTooManyRequests, "too many attempts; try again in a few minutes")
		return false
	}
	user, err := s.q.GetUser(r.Context(), uid)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to check password")
		return false
	}
	if user.PasswordHash == nil || len(password) > auth.MaxPasswordLen {
		writeError(w, http.StatusForbidden, "current password is incorrect")
		return false
	}
	if ok, _ := auth.VerifyPassword(password, *user.PasswordHash); !ok {
		writeError(w, http.StatusForbidden, "current password is incorrect")
		return false
	}
	s.limits.passwordByUID.Reset(uid.String())
	return true
}

type changeEmailRequest struct {
	Email           string `json:"email"`
	CurrentPassword string `json:"current_password"`
}

func (s *Server) changeEmail(w http.ResponseWriter, r *http.Request) {
	var req changeEmailRequest
	if !decodeBody(w, r, &req) {
		return
	}
	email, ok := normalizeEmail(req.Email)
	if !ok {
		writeError(w, http.StatusBadRequest, "enter a valid email address")
		return
	}
	if !s.confirmPassword(w, r, req.CurrentPassword) {
		return
	}
	if err := s.q.UpdateUserEmail(r.Context(), db.UpdateUserEmailParams{ID: currentUserID(r), Email: email}); err != nil {
		if writeDuplicate(w, uniqueViolation(err)) {
			return
		}
		writeError(w, http.StatusInternalServerError, "failed to change email")
		return
	}
	s.writeProfile(w, r, currentUserID(r), http.StatusOK)
}

type changePasswordRequest struct {
	CurrentPassword string `json:"current_password"`
	NewPassword     string `json:"new_password"`
}

// changePassword sets a new password and signs out every other browser.
func (s *Server) changePassword(w http.ResponseWriter, r *http.Request) {
	var req changePasswordRequest
	if !decodeBody(w, r, &req) {
		return
	}
	if msg := checkPassword(req.NewPassword); msg != "" {
		writeError(w, http.StatusBadRequest, strings.Replace(msg, "password", "new password", 1))
		return
	}
	if !s.confirmPassword(w, r, req.CurrentPassword) {
		return
	}
	hash, err := auth.HashPassword(req.NewPassword)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to change password")
		return
	}
	uid := currentUserID(r)
	if err := s.q.UpdateUserPasswordHash(r.Context(), db.UpdateUserPasswordHashParams{ID: uid, PasswordHash: &hash}); err != nil {
		writeError(w, http.StatusInternalServerError, "failed to change password")
		return
	}
	_ = s.q.DeleteOtherSessions(r.Context(), db.DeleteOtherSessionsParams{UserID: uid, TokenHash: currentSessionHash(r)})
	w.WriteHeader(http.StatusNoContent)
}

// maxAvatarUpload is the largest image accepted. The frontend shrinks photos
// before uploading, so real uploads are far smaller.
const maxAvatarUpload = 8 << 20

func (s *Server) putAvatar(w http.ResponseWriter, r *http.Request) {
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxAvatarUpload))
	if err != nil {
		writeError(w, http.StatusRequestEntityTooLarge, "image must be 8 MB or smaller")
		return
	}
	data, contentType, err := processAvatar(body)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if err := s.q.UpsertAvatar(r.Context(), db.UpsertAvatarParams{UserID: currentUserID(r), ContentType: contentType, Data: data}); err != nil {
		writeError(w, http.StatusInternalServerError, "failed to save image")
		return
	}
	s.writeProfile(w, r, currentUserID(r), http.StatusOK)
}

func (s *Server) getAvatar(w http.ResponseWriter, r *http.Request) {
	a, err := s.q.GetAvatar(r.Context(), currentUserID(r))
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			writeError(w, http.StatusNotFound, "no profile image")
			return
		}
		writeError(w, http.StatusInternalServerError, "failed to load image")
		return
	}
	writeAvatar(w, a)
}

func (s *Server) deleteAvatar(w http.ResponseWriter, r *http.Request) {
	if err := s.q.DeleteAvatar(r.Context(), currentUserID(r)); err != nil {
		writeError(w, http.StatusInternalServerError, "failed to remove image")
		return
	}
	s.writeProfile(w, r, currentUserID(r), http.StatusOK)
}

type deleteAccountRequest struct {
	// The account's username, typed out to confirm.
	Username        string `json:"username"`
	CurrentPassword string `json:"current_password"`
}

// deleteMe deletes the signed-in account and everything it holds (see the
// DeleteUser query), then signs it out. It asks for the username typed out
// and the current password, so neither a slip nor a borrowed session can do
// it.
func (s *Server) deleteMe(w http.ResponseWriter, r *http.Request) {
	var req deleteAccountRequest
	if !decodeBody(w, r, &req) {
		return
	}
	uid := currentUserID(r)
	user, err := s.q.GetUser(r.Context(), uid)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to delete account")
		return
	}
	if strings.TrimSpace(req.Username) != user.Username {
		writeError(w, http.StatusBadRequest, "type your username exactly to confirm")
		return
	}
	if !s.confirmPassword(w, r, req.CurrentPassword) {
		return
	}
	if n, err := s.q.DeleteUser(r.Context(), uid); err != nil || n != 1 {
		writeError(w, http.StatusInternalServerError, "failed to delete account")
		return
	}
	s.clearSessionCookie(w)
	w.WriteHeader(http.StatusNoContent)
}
