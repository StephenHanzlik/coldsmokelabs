// Package upstream logs every request the backend makes to a third-party
// API (Avalanche.org, Open-Meteo, NRCS AWDB, Caltrans, the AWS Terrain
// Tiles, Cloudflare's email API, and Workers AI), one JSON line each on
// stdout. In
// production the container's stdout lands in Cloudflare's Workers Logs, where
// the lines can be counted, grouped, and charted by upstream, which is what
// tells us when an upstream needs more caching or a scheduled job.
//
// A line never carries the query string, headers, or body: the forecast
// queries hold the coordinates people click on, and the email call holds a
// token. Callers whose path holds an ID give an Endpoint that leaves it out.
package upstream

import (
	"context"
	"errors"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/url"
	"sync"
	"time"

	"coldsmokelabs/internal/telemetry"
)

// Event is the msg of every line, the field to filter on in Workers Logs.
const Event = "upstream"

// Transport logs each request it carries, then hands it to Base.
type Transport struct {
	// Name is the upstream, as it's grouped in the logs ("open-meteo").
	Name string
	// Base carries the request; nil is http.DefaultTransport.
	Base http.RoundTripper
	// Endpoint names the request in the logs; nil is the URL's path.
	Endpoint func(*http.Request) string
	// Logger receives the lines; nil is telemetry.Logger (JSON on stdout).
	Logger *slog.Logger
	// Budget caps the requests sent; nil sends every one.
	Budget *Budget
}

// Option adjusts a Client's Transport.
type Option func(*Transport)

// WithEndpoint replaces the logged path, for a path that holds an ID or a
// tile address.
func WithEndpoint(f func(*http.Request) string) Option {
	return func(t *Transport) { t.Endpoint = f }
}

// FixedEndpoint logs every request under one name.
func FixedEndpoint(name string) Option {
	return WithEndpoint(func(*http.Request) string { return name })
}

// Client is an http.Client whose requests are logged as name.
func Client(name string, timeout time.Duration, opts ...Option) *http.Client {
	t := &Transport{Name: name}
	for _, o := range opts {
		o(t)
	}
	return &http.Client{Timeout: timeout, Transport: t}
}

func (t *Transport) RoundTrip(req *http.Request) (*http.Response, error) {
	base := t.Base
	if base == nil {
		base = http.DefaultTransport
	}
	if t.Budget != nil {
		if ok, wait := t.Budget.take(); !ok {
			err := &OverBudgetError{Upstream: t.Name, RetryAfter: wait}
			t.log(req, 0, 0, 0, err)
			return nil, err
		}
	}
	start := time.Now()
	resp, err := base.RoundTrip(req)
	headers := time.Since(start)
	if err != nil {
		t.log(req, 0, headers, 0, err)
		return nil, err
	}
	// The line is written when the caller closes the body, so it can say how
	// much came back and whether reading it failed.
	resp.Body = &countingBody{ReadCloser: resp.Body, done: func(n int64, readErr error) {
		t.log(req, resp.StatusCode, headers, n, readErr)
	}}
	return resp, nil
}

func (t *Transport) log(req *http.Request, status int, headers time.Duration, n int64, err error) {
	logger := t.Logger
	if logger == nil {
		logger = telemetry.Logger
	}
	endpoint := req.URL.Path
	if t.Endpoint != nil {
		endpoint = t.Endpoint(req)
	}
	attrs := []slog.Attr{
		slog.String("upstream", t.Name),
		slog.String("host", req.URL.Hostname()),
		slog.String("method", req.Method),
		slog.String("endpoint", endpoint),
		slog.Int("status", status),
		// Time to the response's headers: the upstream's own latency.
		slog.Int64("duration_ms", headers.Milliseconds()),
		slog.Int64("bytes", n),
		slog.Bool("ok", err == nil && status >= 200 && status < 300),
	}
	level := slog.LevelInfo
	if err != nil {
		level = slog.LevelWarn
		attrs = append(attrs, slog.String("error", describe(err)), slog.Bool("timeout", isTimeout(req, err)), slog.Bool("over_budget", errors.Is(err, ErrOverBudget)))
	} else if status >= 400 {
		level = slog.LevelWarn
	}
	// Not the request's context: a cancelled request is still logged.
	logger.LogAttrs(context.Background(), level, Event, attrs...)
}

// describe is the error without a URL (and so without a query string).
// The transport's own errors carry none, but a wrapped *url.Error would.
func describe(err error) string {
	var ue *url.Error
	if errors.As(err, &ue) {
		return ue.Err.Error()
	}
	return err.Error()
}

// isTimeout also asks the request's deadline. When http.Client's Timeout
// fires, its timer can cancel the request just before the context's own
// deadline does, so the error reads "request canceled" and the context says
// Canceled. The client decides it timed out by whether the deadline passed,
// and so does this.
func isTimeout(req *http.Request, err error) bool {
	if errors.Is(err, context.DeadlineExceeded) {
		return true
	}
	if deadline, ok := req.Context().Deadline(); ok && !time.Now().Before(deadline) {
		return true
	}
	var ne net.Error
	return errors.As(err, &ne) && ne.Timeout()
}

type countingBody struct {
	io.ReadCloser
	n    int64
	err  error
	once sync.Once
	done func(int64, error)
}

func (b *countingBody) Read(p []byte) (int, error) {
	n, err := b.ReadCloser.Read(p)
	b.n += int64(n)
	if err != nil && err != io.EOF && b.err == nil {
		b.err = err
	}
	return n, err
}

func (b *countingBody) Close() error {
	err := b.ReadCloser.Close()
	b.once.Do(func() { b.done(b.n, b.err) })
	return err
}
