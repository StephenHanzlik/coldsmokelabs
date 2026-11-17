package httpapi

import (
	"context"
	"errors"
	"net"
	"net/http"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"coldsmokelabs/internal/auth"
	"coldsmokelabs/internal/db"
)

// The session cookie. With Secure set (production) it takes the __Host-
// prefix, which browsers only accept from HTTPS with no Domain and Path=/,
// so a sibling subdomain can't set or overwrite it.
func (s *Server) cookieName() string {
	if s.opts.CookieSecure {
		return "__Host-coldsmokelabs_session"
	}
	return "coldsmokelabs_session"
}

func (s *Server) setSessionCookie(w http.ResponseWriter, token string, expires time.Time) {
	http.SetCookie(w, &http.Cookie{
		Name:     s.cookieName(),
		Value:    token,
		Path:     "/",
		Expires:  expires,
		MaxAge:   int(time.Until(expires).Seconds()),
		HttpOnly: true, // page scripts can't read it, so an XSS bug can't steal it
		Secure:   s.opts.CookieSecure,
		SameSite: http.SameSiteLaxMode,
	})
}

func (s *Server) clearSessionCookie(w http.ResponseWriter) {
	http.SetCookie(w, &http.Cookie{
		Name:     s.cookieName(),
		Value:    "",
		Path:     "/",
		MaxAge:   -1,
		HttpOnly: true,
		Secure:   s.opts.CookieSecure,
		SameSite: http.SameSiteLaxMode,
	})
}

// startSession signs userID in on this browser.
func (s *Server) startSession(ctx context.Context, w http.ResponseWriter, userID uuid.UUID) error {
	token, hash, err := auth.NewSessionToken()
	if err != nil {
		return err
	}
	expires := time.Now().Add(auth.SessionLifetime)
	if err := s.q.CreateSession(ctx, db.CreateSessionParams{
		TokenHash: hash,
		UserID:    userID,
		ExpiresAt: pgtype.Timestamptz{Time: expires, Valid: true},
	}); err != nil {
		return err
	}
	// Opportunistic cleanup: sign-ins are rare enough that this costs nothing.
	_ = s.q.DeleteExpiredSessions(ctx)
	s.setSessionCookie(w, token, expires)
	return nil
}

type ctxKey int

const (
	userIDKey ctxKey = iota
	sessionHashKey
)

// currentUserID is the signed-in user, set by requireUser.
func currentUserID(r *http.Request) uuid.UUID {
	id, _ := r.Context().Value(userIDKey).(uuid.UUID)
	return id
}

func currentSessionHash(r *http.Request) []byte {
	h, _ := r.Context().Value(sessionHashKey).([]byte)
	return h
}

// requireUser rejects requests without a valid session with 401, and puts the
// user on the request context for the handlers behind it.
func (s *Server) requireUser(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		c, err := r.Cookie(s.cookieName())
		if err != nil || c.Value == "" {
			writeError(w, http.StatusUnauthorized, "sign in required")
			return
		}
		hash := auth.HashSessionToken(c.Value)
		sess, err := s.q.GetSession(r.Context(), hash)
		if err != nil {
			if !errors.Is(err, pgx.ErrNoRows) {
				writeError(w, http.StatusInternalServerError, "failed to check session")
				return
			}
			s.clearSessionCookie(w)
			writeError(w, http.StatusUnauthorized, "sign in required")
			return
		}
		// Renew a session that's past the halfway point of its life.
		if time.Until(sess.ExpiresAt.Time) < auth.SessionRenewWhen {
			expires := time.Now().Add(auth.SessionLifetime)
			if err := s.q.ExtendSession(r.Context(), db.ExtendSessionParams{
				TokenHash: hash,
				ExpiresAt: pgtype.Timestamptz{Time: expires, Valid: true},
			}); err == nil {
				s.setSessionCookie(w, c.Value, expires)
			}
		}
		ctx := context.WithValue(r.Context(), userIDKey, sess.UserID)
		ctx = context.WithValue(ctx, sessionHashKey, hash)
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

// clientIP is the address rate limits are keyed on. In production every
// request arrives through Cloudflare, which sets CF-Connecting-IP to the real
// client (overwriting anything the client sent), and the container can't be
// reached any other way. Locally there's no such header and RemoteAddr is
// the client.
func clientIP(r *http.Request) string {
	if ip := r.Header.Get("CF-Connecting-IP"); ip != "" {
		return ip
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}
