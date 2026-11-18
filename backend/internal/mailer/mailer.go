// Package mailer sends the app's transactional email: the one-time codes
// for sign-up and password reset. Production sends through Cloudflare Email
// Service's REST API; local dev logs each message instead.
package mailer

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"strings"
	"time"

	"coldsmokelabs/internal/upstream"
)

type Message struct {
	To      string
	Subject string
	Text    string
	HTML    string
}

type Sender interface {
	Send(ctx context.Context, m Message) error
}

// Cloudflare sends through Email Service's REST API
// (POST /accounts/{id}/email/sending/send). The From address must be on a
// domain onboarded to Email Sending, and the token needs its send
// permission.
type Cloudflare struct {
	AccountID string
	Token     string
	From      string
	FromName  string
	// BaseURL is the API root; tests point it at a fake.
	BaseURL string
	Client  *http.Client
}

func NewCloudflare(accountID, token, from, fromName string) *Cloudflare {
	return &Cloudflare{
		AccountID: accountID,
		Token:     token,
		From:      from,
		FromName:  fromName,
		BaseURL:   "https://api.cloudflare.com/client/v4",
		// The path holds the account ID, so it isn't logged.
		Client: upstream.Client("cloudflare-email", 15*time.Second, upstream.FixedEndpoint("/accounts/{account}/email/sending/send")),
	}
}

type cfAddress struct {
	Address string `json:"address"`
	Name    string `json:"name,omitempty"`
}

type cfSend struct {
	To      string    `json:"to"`
	From    cfAddress `json:"from"`
	Subject string    `json:"subject"`
	Text    string    `json:"text,omitempty"`
	HTML    string    `json:"html,omitempty"`
}

type cfResponse struct {
	Success bool `json:"success"`
	Errors  []struct {
		Code    int    `json:"code"`
		Message string `json:"message"`
	} `json:"errors"`
	Result *struct {
		PermanentBounces []string `json:"permanent_bounces"`
	} `json:"result"`
}

func (c *Cloudflare) Send(ctx context.Context, m Message) error {
	body, err := json.Marshal(cfSend{
		To:      m.To,
		From:    cfAddress{Address: c.From, Name: c.FromName},
		Subject: m.Subject,
		Text:    m.Text,
		HTML:    m.HTML,
	})
	if err != nil {
		return err
	}
	url := fmt.Sprintf("%s/accounts/%s/email/sending/send", strings.TrimRight(c.BaseURL, "/"), c.AccountID)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+c.Token)
	req.Header.Set("Content-Type", "application/json")
	res, err := c.Client.Do(req)
	if err != nil {
		return fmt.Errorf("cloudflare email: %w", err)
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(res.Body, 64<<10))
	var out cfResponse
	_ = json.Unmarshal(raw, &out)
	if res.StatusCode != http.StatusOK || !out.Success {
		if len(out.Errors) > 0 {
			return fmt.Errorf("cloudflare email: %d: %s (code %d)", res.StatusCode, out.Errors[0].Message, out.Errors[0].Code)
		}
		return fmt.Errorf("cloudflare email: %d", res.StatusCode)
	}
	if out.Result != nil && len(out.Result.PermanentBounces) > 0 {
		return fmt.Errorf("cloudflare email: %s bounced", m.To)
	}
	return nil
}

// Log writes each message to the server log instead of sending it, for
// local dev, where the code is read from the backend's output. Never use it
// in production: the codes would sit in the logs.
type Log struct{}

func (Log) Send(_ context.Context, m Message) error {
	log.Printf("mailer: email to %s, %q:\n%s", m.To, m.Subject, m.Text)
	return nil
}
