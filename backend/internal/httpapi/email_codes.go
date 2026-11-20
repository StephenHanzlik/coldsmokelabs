package httpapi

import (
	"context"
	"errors"
	"fmt"
	"log"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"coldsmokelabs/internal/auth"
	"coldsmokelabs/internal/db"
	"coldsmokelabs/internal/mailer"
	"coldsmokelabs/internal/telemetry"
)

// Sign-up and password reset both prove the address with a six-digit code
// sent to it (email_codes): ask, and the code is emailed; enter it, and it's
// used up. Sign-up creates the account only then, and a reset changes the
// password only then.
const (
	purposeSignup        = "signup"
	purposePasswordReset = "password_reset"
)

var (
	errCodeTooSoon  = errors.New("code sent under a minute ago")
	errTooManyCodes = errors.New("too many codes for this address")
	errSendFailed   = errors.New("sending the email failed")
)

// authOptions tells the sign-in page what it can offer: sign-up when it's
// open and email can be sent, and password reset when email can be sent.
// It also says whether Community is on, and whether the avalanche paths are
// open to everyone (no RUNOUT_USERS list), for the pages anyone can read
// (the Terms and Privacy Policy), which describe each only when it is.
func (s *Server) authOptions(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]bool{
		"signup":         s.opts.AllowSignup && s.opts.Mailer != nil,
		"password_reset": s.opts.Mailer != nil,
		"community":      s.opts.Community,
		"runout":         s.runout != nil && len(s.opts.RunoutUsers) == 0,
	})
}

// issueCode stores a new code for the address, replacing any earlier one,
// and emails it. A sign-up passes the account to create, and its product
// news choice.
func (s *Server) issueCode(ctx context.Context, purpose, email string, username, passwordHash *string, productNews bool) error {
	prev, err := s.q.GetEmailCode(ctx, db.GetEmailCodeParams{Purpose: purpose, Email: email})
	if err == nil && time.Since(prev.CreatedAt.Time) < auth.CodeResendAfter {
		return errCodeTooSoon
	} else if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return err
	}
	if !s.limits.codesByEmail.Allow(purpose + ":" + email) {
		return errTooManyCodes
	}
	code, err := auth.NewEmailCode()
	if err != nil {
		return err
	}
	_ = s.q.DeleteExpiredEmailCodes(ctx)
	if err := s.q.UpsertEmailCode(ctx, db.UpsertEmailCodeParams{
		Purpose:      purpose,
		Email:        email,
		CodeHash:     auth.HashEmailCode(purpose, email, code),
		Username:     username,
		PasswordHash: passwordHash,
		ProductNews:  productNews,
		ExpiresAt:    pgtype.Timestamptz{Time: time.Now().Add(auth.CodeLifetime), Valid: true},
	}); err != nil {
		return err
	}
	if err := s.opts.Mailer.Send(ctx, codeEmail(purpose, email, code)); err != nil {
		log.Printf("email code: sending %s code: %v", purpose, err)
		_ = s.q.DeleteEmailCode(ctx, db.DeleteEmailCodeParams{Purpose: purpose, Email: email})
		return errSendFailed
	}
	return nil
}

func codeEmail(purpose, email, code string) mailer.Message {
	minutes := int(auth.CodeLifetime / time.Minute)
	var subject, lead, ignore string
	if purpose == purposeSignup {
		subject = code + " is your ColdSmoke Labs sign-up code"
		lead = "Enter this code to finish creating your ColdSmoke Labs account:"
		ignore = "If you didn't sign up, ignore this email. No account is created without the code."
	} else {
		subject = code + " is your ColdSmoke Labs password reset code"
		lead = "Enter this code to reset your ColdSmoke Labs password:"
		ignore = "If you didn't ask to reset it, ignore this email. Your password stays as it is."
	}
	expiry := fmt.Sprintf("The code works for %d minutes.", minutes)
	return mailer.Message{
		To:      email,
		Subject: subject,
		Text:    fmt.Sprintf("%s\n\n%s\n\n%s %s\n", lead, code, expiry, ignore),
		HTML: fmt.Sprintf(`<div style="font-family:system-ui,-apple-system,sans-serif;font-size:15px;line-height:1.5;color:#1c2430;max-width:480px">
<p>%s</p>
<p style="font-size:30px;font-weight:600;letter-spacing:6px;margin:20px 0;font-family:ui-monospace,Menlo,monospace">%s</p>
<p style="color:#5b6676">%s %s</p>
</div>`, lead, code, expiry, ignore),
	}
}

// useCode checks a typed code against the address's live one and uses it
// up, writing the error response when it fails. Each try counts, right or
// wrong. uniform gives one message for every failure, for flows that mustn't
// tell anyone whether the address has an account.
func (s *Server) useCode(w http.ResponseWriter, r *http.Request, purpose, email, raw string, uniform bool) (db.EmailCode, bool) {
	const badCode = "that code is incorrect or has expired"
	code, ok := auth.NormalizeCode(raw)
	if !ok {
		writeError(w, http.StatusBadRequest, "enter the 6-digit code from the email")
		return db.EmailCode{}, false
	}
	attempts, err := s.q.ClaimEmailCodeAttempt(r.Context(), db.ClaimEmailCodeAttemptParams{Purpose: purpose, Email: email, MaxAttempts: auth.CodeMaxAttempts})
	if errors.Is(err, pgx.ErrNoRows) {
		msg := "that code has expired or was tried too many times; send a new one"
		if uniform {
			msg = badCode
		}
		writeError(w, http.StatusBadRequest, msg)
		return db.EmailCode{}, false
	} else if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to check the code")
		return db.EmailCode{}, false
	}
	row, err := s.q.ConsumeEmailCode(r.Context(), db.ConsumeEmailCodeParams{Purpose: purpose, Email: email, CodeHash: auth.HashEmailCode(purpose, email, code)})
	if errors.Is(err, pgx.ErrNoRows) {
		msg := "incorrect code"
		if uniform {
			msg = badCode
		} else if attempts >= auth.CodeMaxAttempts {
			msg = "incorrect code, and that was the last try; send a new one"
		}
		writeError(w, http.StatusBadRequest, msg)
		return db.EmailCode{}, false
	} else if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to check the code")
		return db.EmailCode{}, false
	}
	return row, true
}

type verifySignupRequest struct {
	Email string `json:"email"`
	Code  string `json:"code"`
}

// verifySignup creates the account held by a sign-up code and signs it in.
func (s *Server) verifySignup(w http.ResponseWriter, r *http.Request) {
	if !s.opts.AllowSignup {
		writeError(w, http.StatusForbidden, "sign-ups are closed")
		return
	}
	if !s.limits.codeByIP.Allow(clientIP(r)) {
		writeError(w, http.StatusTooManyRequests, "too many tries; try again in a few minutes")
		return
	}
	var req verifySignupRequest
	if !decodeBody(w, r, &req) {
		return
	}
	email, ok := normalizeEmail(req.Email)
	if !ok {
		writeError(w, http.StatusBadRequest, "enter a valid email address")
		return
	}
	row, ok := s.useCode(w, r, purposeSignup, email, req.Code, false)
	if !ok {
		return
	}
	if row.Username == nil || row.PasswordHash == nil {
		writeError(w, http.StatusInternalServerError, "failed to create account")
		return
	}
	user, err := s.q.CreateUser(r.Context(), db.CreateUserParams{Email: email, Username: *row.Username, PasswordHash: row.PasswordHash, ProductNews: row.ProductNews})
	if err != nil {
		// Someone took the address or username after the code was sent.
		if writeDuplicate(w, uniqueViolation(err)) {
			return
		}
		writeError(w, http.StatusInternalServerError, "failed to create account")
		return
	}
	telemetry.Signup(telemetry.SignupCreated)
	if err := s.startSession(r.Context(), w, user.ID); err != nil {
		writeError(w, http.StatusInternalServerError, "account created, but signing in failed; try signing in")
		return
	}
	s.writeProfile(w, r, user.ID, http.StatusCreated)
}

type passwordResetRequest struct {
	Email string `json:"email"`
}

// requestPasswordReset emails a reset code if the address has an account
// that signs in with a password. It answers the same either way, and at the
// same speed (the lookup and send happen after the response), so it never
// tells anyone whether an address has an account.
func (s *Server) requestPasswordReset(w http.ResponseWriter, r *http.Request) {
	if !s.limits.resetByIP.Allow(clientIP(r)) {
		writeError(w, http.StatusTooManyRequests, "too many reset requests from this network; try again later")
		return
	}
	var req passwordResetRequest
	if !decodeBody(w, r, &req) {
		return
	}
	email, ok := normalizeEmail(req.Email)
	if !ok {
		writeError(w, http.StatusBadRequest, "enter a valid email address")
		return
	}
	if s.opts.Mailer == nil {
		writeError(w, http.StatusServiceUnavailable, "password reset isn't available yet")
		return
	}
	go s.sendResetCode(email)
	writeJSON(w, http.StatusAccepted, map[string]string{"email": email})
}

func (s *Server) sendResetCode(email string) {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	user, err := s.q.GetUserByEmail(ctx, email)
	if err != nil {
		if !errors.Is(err, pgx.ErrNoRows) {
			log.Printf("password reset: looking up the account: %v", err)
		}
		return
	}
	// Passwordless accounts (the seeded community test accounts) can't sign
	// in, by design, so they get no code.
	if user.PasswordHash == nil {
		return
	}
	if err := s.issueCode(ctx, purposePasswordReset, email, nil, nil, false); err != nil && !errors.Is(err, errCodeTooSoon) {
		log.Printf("password reset: user %s: %v", user.ID, err)
	}
}

type confirmPasswordResetRequest struct {
	Email    string `json:"email"`
	Code     string `json:"code"`
	Password string `json:"password"`
}

// confirmPasswordReset sets a new password with a reset code, signs the
// account out everywhere, and signs this browser in.
func (s *Server) confirmPasswordReset(w http.ResponseWriter, r *http.Request) {
	if !s.limits.codeByIP.Allow(clientIP(r)) {
		writeError(w, http.StatusTooManyRequests, "too many tries; try again in a few minutes")
		return
	}
	var req confirmPasswordResetRequest
	if !decodeBody(w, r, &req) {
		return
	}
	email, ok := normalizeEmail(req.Email)
	if !ok {
		writeError(w, http.StatusBadRequest, "enter a valid email address")
		return
	}
	// Checked first, so a weak password doesn't spend one of the code's tries.
	if msg := checkPassword(req.Password); msg != "" {
		writeError(w, http.StatusBadRequest, msg)
		return
	}
	if _, ok := s.useCode(w, r, purposePasswordReset, email, req.Code, true); !ok {
		return
	}
	user, err := s.q.GetUserByEmail(r.Context(), email)
	if err != nil {
		writeError(w, http.StatusBadRequest, "that code is incorrect or has expired")
		return
	}
	hash, err := auth.HashPassword(req.Password)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to reset password")
		return
	}
	if err := s.q.UpdateUserPasswordHash(r.Context(), db.UpdateUserPasswordHashParams{ID: user.ID, PasswordHash: &hash}); err != nil {
		writeError(w, http.StatusInternalServerError, "failed to reset password")
		return
	}
	if err := s.q.DeleteUserSessions(r.Context(), user.ID); err != nil {
		log.Printf("password reset: signing out user %s: %v", user.ID, err)
	}
	s.limits.loginByEmail.Reset(email)
	if err := s.startSession(r.Context(), w, user.ID); err != nil {
		writeError(w, http.StatusInternalServerError, "password reset, but signing in failed; try signing in")
		return
	}
	s.writeProfile(w, r, user.ID, http.StatusOK)
}
