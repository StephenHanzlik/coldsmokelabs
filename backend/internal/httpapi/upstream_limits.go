package httpapi

import (
	"errors"
	"fmt"
	"math"
	"net/http"
	"strconv"
	"time"

	"coldsmokelabs/internal/auth"
	"coldsmokelabs/internal/upstream"
)

// Two limits keep one user from spending the free upstreams' allowances
// (Open-Meteo, NRCS AWDB, Caltrans, and Avalanche.org) for everyone:
//
//   - Each signed-in user may make so many requests to the routes that read
//     them (/api/conditions/* and the planned route's forecast). Past that,
//     429 with Retry-After.
//   - Each upstream client has a Budget for the whole backend
//     (internal/upstream). Past that, 503 with Retry-After, never an older
//     copy from a cache.
//
// Cached answers count against the user's limit too: the limit is on what a
// user asks for, not on what reaches an upstream.
type upstreamLimits struct {
	perMinute *auth.Limiter
	perHour   *auth.Limiter
}

func newUpstreamLimits() upstreamLimits {
	return upstreamLimits{
		// A Conditions map session makes a few requests on load and one on
		// each pan or click, so a minute's limit leaves room for quick
		// panning; the hour's is what stops a script.
		perMinute: auth.NewLimiter(60, time.Minute),
		perHour:   auth.NewLimiter(600, time.Hour),
	}
}

// limitUpstreamReads applies the per-user limits. It runs after requireUser.
func (s *Server) limitUpstreamReads(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		key := currentUserID(r).String()
		ok, wait := s.upstreamLimits.perMinute.Take(key)
		if ok {
			ok, wait = s.upstreamLimits.perHour.Take(key)
		}
		if !ok {
			setRetryAfter(w, wait)
			writeError(w, http.StatusTooManyRequests, "You’ve asked for a lot of conditions data in a short time. Try again "+inAbout(wait)+".")
			return
		}
		next.ServeHTTP(w, r)
	})
}

// writeUpstreamError answers an upstream's failure: 503 with Retry-After
// when its budget is spent, else 502 with msg.
func writeUpstreamError(w http.ResponseWriter, err error, msg string) {
	var ob *upstream.OverBudgetError
	if errors.As(err, &ob) {
		setRetryAfter(w, ob.RetryAfter)
		writeError(w, http.StatusServiceUnavailable, "Too many people are asking for this data right now. Try again "+inAbout(ob.RetryAfter)+".")
		return
	}
	writeError(w, http.StatusBadGateway, msg)
}

func setRetryAfter(w http.ResponseWriter, d time.Duration) {
	w.Header().Set("Retry-After", strconv.Itoa(max(1, int(math.Ceil(d.Seconds())))))
}

// inAbout is a wait in words: "in about a minute", "in about 20 minutes".
func inAbout(d time.Duration) string {
	m := int(math.Ceil(d.Minutes()))
	switch {
	case m <= 1:
		return "in about a minute"
	case m < 90:
		return fmt.Sprintf("in about %d minutes", m)
	default:
		return fmt.Sprintf("in about %d hours", int(math.Round(d.Hours())))
	}
}
