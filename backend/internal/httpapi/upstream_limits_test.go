package httpapi

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/google/uuid"

	"coldsmokelabs/internal/auth"
	"coldsmokelabs/internal/openmeteo"
	"coldsmokelabs/internal/upstream"
)

// Each user has their own limit, and a user over it gets 429 with
// Retry-After without reaching the handler.
func TestLimitUpstreamReadsPerUser(t *testing.T) {
	s := &Server{upstreamLimits: upstreamLimits{
		perMinute: auth.NewLimiter(3, time.Minute),
		perHour:   auth.NewLimiter(100, time.Hour),
	}}
	reached := 0
	h := s.limitUpstreamReads(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		reached++
		w.WriteHeader(http.StatusOK)
	}))
	get := func(user uuid.UUID) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodGet, "/api/conditions/forecast", nil)
		req = req.WithContext(context.WithValue(req.Context(), userIDKey, user))
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		return rec
	}

	a, b := uuid.New(), uuid.New()
	for i := 0; i < 3; i++ {
		if rec := get(a); rec.Code != http.StatusOK {
			t.Fatalf("request %d: %d", i, rec.Code)
		}
	}
	rec := get(a)
	if rec.Code != http.StatusTooManyRequests || rec.Header().Get("Retry-After") == "" {
		t.Fatalf("over the limit: %d, Retry-After %q", rec.Code, rec.Header().Get("Retry-After"))
	}
	if reached != 3 {
		t.Fatalf("handler reached %d times, want 3", reached)
	}
	if rec := get(b); rec.Code != http.StatusOK {
		t.Fatalf("another user: %d", rec.Code)
	}
}

// A spent upstream budget is a 503 with Retry-After, through a client's own
// wrapping; any other failure stays a 502.
func TestWriteUpstreamError(t *testing.T) {
	over := fmt.Errorf("%w: %w", openmeteo.ErrUpstream, fmt.Errorf("get: %w", &upstream.OverBudgetError{Upstream: "open-meteo", RetryAfter: 90 * time.Second}))
	rec := httptest.NewRecorder()
	writeUpstreamError(rec, over, "Open-Meteo didn't answer")
	if rec.Code != http.StatusServiceUnavailable || rec.Header().Get("Retry-After") != "90" {
		t.Fatalf("over budget: %d, Retry-After %q, %s", rec.Code, rec.Header().Get("Retry-After"), rec.Body.String())
	}

	rec = httptest.NewRecorder()
	writeUpstreamError(rec, openmeteo.ErrUpstream, "Open-Meteo didn't answer")
	if rec.Code != http.StatusBadGateway || rec.Header().Get("Retry-After") != "" {
		t.Fatalf("other failure: %d", rec.Code)
	}
}
