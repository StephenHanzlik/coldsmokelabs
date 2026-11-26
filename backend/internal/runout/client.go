package runout

import (
	"bytes"
	"context"
	"encoding/json"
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

// Client calls a path service at BaseURL: the Flow-Py service
// (NewClient), the AvaFrame com4FlowPy service (NewAvaFrameClient), or the
// AvaFrame com1DFA service (NewCom1DFAClient). All three take the same
// request and answer the same shape, since they share everything but the
// engine (flowpy-service/app/pipeline.py); com1DFA also reads the request's
// DFA. Behind the Worker, BaseURL is http://flowpy.internal,
// http://avaframe.internal, or http://com1dfa.internal, which it hands to
// the service's container (cloudflare/src/index.ts); in Docker Compose, it's
// http://flowpy:8000, http://avaframe:8000, or http://com1dfa:8000.
type Client struct {
	BaseURL string
	HTTP    *http.Client
	// The service's name, in errors and the upstream log.
	Name string
}

func NewClient(baseURL string) *Client { return newClient("flowpy", baseURL) }

// NewAvaFrameClient calls the AvaFrame com4FlowPy service
// (avaframework-service/), Vertex's second engine.
func NewAvaFrameClient(baseURL string) *Client { return newClient("avaframe", baseURL) }

// NewCom1DFAClient calls the AvaFrame com1DFA service (com1dfa-service/),
// Vertex's third engine.
func NewCom1DFAClient(baseURL string) *Client { return newClient("com1dfa", baseURL) }

func newClient(name, baseURL string) *Client {
	return &Client{
		BaseURL: strings.TrimRight(baseURL, "/"),
		HTTP:    upstream.Client(name, Timeout, upstream.FixedEndpoint("/runout")),
		Name:    name,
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
		return nil, fmt.Errorf("%s: %w", c.Name, err)
	}
	defer resp.Body.Close()
	data, err := io.ReadAll(io.LimitReader(resp.Body, MaxResult+1))
	if err != nil {
		return nil, fmt.Errorf("%s: reading the answer: %w", c.Name, err)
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
		return nil, fmt.Errorf("%s: status %d", c.Name, resp.StatusCode)
	}
	if len(data) > MaxResult {
		return nil, fmt.Errorf("%s: the answer is too large to keep", c.Name)
	}
	var obj map[string]json.RawMessage
	if err := json.Unmarshal(data, &obj); err != nil {
		return nil, fmt.Errorf("%s: the answer isn't a JSON object: %w", c.Name, err)
	}
	return data, nil
}
