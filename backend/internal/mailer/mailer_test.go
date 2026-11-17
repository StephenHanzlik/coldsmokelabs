package mailer

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestCloudflareSend(t *testing.T) {
	var got map[string]any
	var auth, path string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		auth, path = r.Header.Get("Authorization"), r.URL.Path
		_ = json.NewDecoder(r.Body).Decode(&got)
		_, _ = w.Write([]byte(`{"success":true,"errors":[],"result":{"delivered":["a@b.co"],"permanent_bounces":[],"queued":[]}}`))
	}))
	defer srv.Close()

	c := NewCloudflare("acct123", "tok", "no-reply@example.org", "ColdSmoke Labs")
	c.BaseURL = srv.URL
	if err := c.Send(context.Background(), Message{To: "a@b.co", Subject: "Hi", Text: "plain", HTML: "<p>html</p>"}); err != nil {
		t.Fatal(err)
	}
	if auth != "Bearer tok" || path != "/accounts/acct123/email/sending/send" {
		t.Errorf("auth %q path %q", auth, path)
	}
	from, _ := got["from"].(map[string]any)
	if got["to"] != "a@b.co" || from["address"] != "no-reply@example.org" || from["name"] != "ColdSmoke Labs" || got["text"] != "plain" {
		t.Errorf("body: %v", got)
	}
}

func TestCloudflareErrors(t *testing.T) {
	for name, tc := range map[string]struct {
		status int
		body   string
		want   string
	}{
		"api error": {400, `{"success":false,"errors":[{"code":1000,"message":"Sender domain not verified"}],"result":null}`, "Sender domain not verified"},
		"bounce":    {200, `{"success":true,"errors":[],"result":{"delivered":[],"permanent_bounces":["a@b.co"],"queued":[]}}`, "bounced"},
		"not json":  {502, `bad gateway`, "502"},
	} {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.WriteHeader(tc.status)
			_, _ = w.Write([]byte(tc.body))
		}))
		c := NewCloudflare("a", "t", "f@example.org", "")
		c.BaseURL = srv.URL
		err := c.Send(context.Background(), Message{To: "a@b.co", Subject: "s", Text: "t"})
		if err == nil || !strings.Contains(err.Error(), tc.want) {
			t.Errorf("%s: got %v, want an error with %q", name, err, tc.want)
		}
		srv.Close()
	}
}
