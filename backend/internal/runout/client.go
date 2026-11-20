package runout

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"coldsmokelabs/internal/upstream"
)

// Timeout is how long one request may take, the service's elevation reads
// included. Each run in it takes minutes: the Red Lady Bowl plan with one
// problem (two runs) took 6.5 on one core.
const Timeout = 30 * time.Minute

// MaxResult caps the answer kept: a day's route answers well under 200 KB.
const MaxResult = 4 << 20

// Calculator runs a request: the service's client, or a fake in tests.
type Calculator interface {
	Calculate(ctx context.Context, req Request) (json.RawMessage, error)
}

// RefusedError is the service turning a route down: Code is "too_large"
// (the route and its margin cover too much ground) or "no_elevation_data"
// (outside the elevation data).
type RefusedError struct {
	Code    string
	Message string
}

func (e *RefusedError) Error() string { return "runout refused: " + e.Code + ": " + e.Message }

// The refusals the service answers with 422.
const (
	RefusedTooLarge    = "too_large"
	RefusedNoElevation = "no_elevation_data"
)

// Client calls the Flow-Py service at BaseURL: http://flowpy.internal in
// production, which the Worker hands to the service's container
// (cloudflare/src/index.ts); http://flowpy:8000 in Docker Compose.
type Client struct {
	BaseURL string
	HTTP    *http.Client
}

func NewClient(baseURL string) *Client {
	return &Client{
		BaseURL: strings.TrimRight(baseURL, "/"),
		HTTP:    upstream.Client("flowpy", Timeout, upstream.FixedEndpoint("/runout")),
	}
}

func (c *Client) Calculate(ctx context.Context, req Request) (json.RawMessage, error) {
	body, err := json.Marshal(req)
	if err != nil {
		return nil, err
	}
	r, err := http.NewRequestWithContext(ctx, http.MethodPost, c.BaseURL+"/runout", bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	r.Header.Set("Content-Type", "application/json")
	resp, err := c.HTTP.Do(r)
	if err != nil {
		return nil, fmt.Errorf("flowpy: %w", err)
	}
	defer resp.Body.Close()
	data, err := io.ReadAll(io.LimitReader(resp.Body, MaxResult+1))
	if err != nil {
		return nil, fmt.Errorf("flowpy: reading the answer: %w", err)
	}
	if resp.StatusCode == http.StatusUnprocessableEntity {
		var e struct {
			Error   string `json:"error"`
			Message string `json:"message"`
		}
		if json.Unmarshal(data, &e) == nil && (e.Error == RefusedTooLarge || e.Error == RefusedNoElevation) {
			return nil, &RefusedError{Code: e.Error, Message: e.Message}
		}
	}
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("flowpy: status %d", resp.StatusCode)
	}
	if len(data) > MaxResult {
		return nil, errors.New("flowpy: the answer is too large to keep")
	}
	var obj map[string]json.RawMessage
	if err := json.Unmarshal(data, &obj); err != nil {
		return nil, fmt.Errorf("flowpy: the answer isn't a JSON object: %w", err)
	}
	return data, nil
}
