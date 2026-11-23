// Package workersai calls Cloudflare Workers AI's REST API from the backend.
// The container can't reach the Worker's bindings, so, like the email client,
// it calls api.cloudflare.com with an account ID and an API token that has
// the Workers AI permission.
//
// So far it holds one kind of model: Clef, Cloudflare's decision models
// (@cf/cloudflare/clef-flash and @cf/cloudflare/clef). A Clef call sends a
// "state" and typed questions, and gets a probability for each answer back,
// with no free text to parse.
package workersai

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

// ClefFlash is the fast Clef model; Clef is its larger sibling, with the
// same API.
const (
	ClefFlash = "@cf/cloudflare/clef-flash"
	Clef      = "@cf/cloudflare/clef"
)

// Question is one typed question. Type is "noul" (yes or no: the answer is
// the probability of yes), "choice" (Criteria maps option ids to what they
// mean), or "score" (Criteria is an ordered list, lowest first).
type Question struct {
	Type         string `json:"type"`
	Instructions string `json:"instructions"`
	// For a noul, optional: {"true": "...", "false": "..."}.
	Criteria any `json:"criteria,omitempty"`
}

// Answer is one question's answer. Noul is set for a noul; Choice and
// Probabilities for a choice; Score and Probabilities for a score.
type Answer struct {
	Type          string             `json:"type"`
	Noul          *float64           `json:"noul,omitempty"`
	Choice        string             `json:"choice,omitempty"`
	Score         *float64           `json:"score,omitempty"`
	Probabilities map[string]float64 `json:"probabilities,omitempty"`
	Confidence    *float64           `json:"confidence,omitempty"`
}

type Usage struct {
	InputTokens  int `json:"input_tokens"`
	OutputTokens int `json:"output_tokens"`
}

// Decision is a Clef call's answer: one Answer per question id.
type Decision struct {
	Model   string            `json:"model"`
	Answers map[string]Answer `json:"answers"`
	Usage   Usage             `json:"usage"`
}

// Decider asks a Clef model; tests use a fake.
type Decider interface {
	Decide(ctx context.Context, state any, questions map[string]Question) (Decision, error)
	ModelName() string
}

// Client is a Workers AI REST client for one Clef model.
type Client struct {
	AccountID string
	Token     string
	// Model is the full id, "@cf/cloudflare/clef-flash".
	Model string
	// BaseURL is the API root; tests point it at a fake.
	BaseURL string
	HTTP    *http.Client
}

// Budget for the whole backend. Workers AI is billed, not free, so this is a
// cap on spend, not an upstream's allowance: about 30 cents a day at
// Clef-flash's rate.
func budget() *upstream.Budget {
	return upstream.NewBudget(
		upstream.Limit{Max: 120, Per: time.Minute},
		upstream.Limit{Max: 5000, Per: 24 * time.Hour},
	)
}

// NewClient is a client for model ("" is Clef-flash).
func NewClient(accountID, token, model string) *Client {
	if model == "" {
		model = ClefFlash
	}
	return &Client{
		AccountID: accountID,
		Token:     token,
		Model:     model,
		BaseURL:   "https://api.cloudflare.com/client/v4",
		// The path holds the account ID, so it isn't logged.
		HTTP: upstream.Client("workers-ai", 15*time.Second,
			upstream.FixedEndpoint("/accounts/{account}/ai/run/"+model),
			upstream.WithBudget(budget())),
	}
}

func (c *Client) ModelName() string { return c.Model }

// selector is the request's "model" field: the id's last part.
func (c *Client) selector() string {
	return c.Model[strings.LastIndex(c.Model, "/")+1:]
}

type clefRequest struct {
	Model     string              `json:"model"`
	State     any                 `json:"state"`
	Questions map[string]Question `json:"questions"`
}

type apiError struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
}

// Decide asks the model questions about state (a string, or anything that
// marshals to JSON). Clef allows 1 to 64 questions.
func (c *Client) Decide(ctx context.Context, state any, questions map[string]Question) (Decision, error) {
	if len(questions) == 0 || len(questions) > 64 {
		return Decision{}, fmt.Errorf("workers ai: %d questions (1 to 64)", len(questions))
	}
	body, err := json.Marshal(clefRequest{Model: c.selector(), State: state, Questions: questions})
	if err != nil {
		return Decision{}, err
	}
	url := fmt.Sprintf("%s/accounts/%s/ai/run/%s", strings.TrimRight(c.BaseURL, "/"), c.AccountID, c.Model)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(body))
	if err != nil {
		return Decision{}, err
	}
	req.Header.Set("Authorization", "Bearer "+c.Token)
	req.Header.Set("Content-Type", "application/json")
	res, err := c.HTTP.Do(req)
	if err != nil {
		// %w keeps upstream.ErrOverBudget matchable.
		return Decision{}, fmt.Errorf("workers ai: %w", err)
	}
	defer res.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(res.Body, 1<<20))
	if err != nil {
		return Decision{}, fmt.Errorf("workers ai: %w", err)
	}
	return parseDecision(res.StatusCode, raw)
}

// parseDecision reads the answer. The REST API wraps a model's output as
// {"result": ..., "success": true, "errors": []}; the binding returns the
// output bare. Both are read, so a change on either side doesn't break it.
func parseDecision(status int, raw []byte) (Decision, error) {
	var env struct {
		Result  json.RawMessage `json:"result"`
		Success *bool           `json:"success"`
		Errors  []apiError      `json:"errors"`
	}
	_ = json.Unmarshal(raw, &env)
	if status != http.StatusOK || (env.Success != nil && !*env.Success) {
		if len(env.Errors) > 0 {
			return Decision{}, fmt.Errorf("workers ai: %d: %s (code %d)", status, env.Errors[0].Message, env.Errors[0].Code)
		}
		return Decision{}, fmt.Errorf("workers ai: %d", status)
	}
	out := raw
	if len(env.Result) > 0 && string(env.Result) != "null" {
		out = env.Result
	}
	var d Decision
	if err := json.Unmarshal(out, &d); err != nil {
		return Decision{}, fmt.Errorf("workers ai: decode: %w", err)
	}
	if d.Answers == nil {
		return Decision{}, errors.New("workers ai: no answers")
	}
	return d, nil
}
