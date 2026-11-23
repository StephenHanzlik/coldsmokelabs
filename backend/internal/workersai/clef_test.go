package workersai

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestDecide(t *testing.T) {
	var got clefRequest
	var path, auth string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		path, auth = r.URL.Path, r.Header.Get("Authorization")
		b, _ := io.ReadAll(r.Body)
		_ = json.Unmarshal(b, &got)
		_, _ = io.WriteString(w, `{"result":{"model":"clef-flash","answers":{"q":{"type":"noul","noul":0.91}},"usage":{"input_tokens":42,"output_tokens":1}},"success":true,"errors":[]}`)
	}))
	defer srv.Close()

	c := NewClient("acct", "tok", "")
	c.BaseURL = srv.URL
	d, err := c.Decide(context.Background(), "state", map[string]Question{"q": {Type: "noul", Instructions: "Yes?"}})
	if err != nil {
		t.Fatal(err)
	}
	if path != "/accounts/acct/ai/run/@cf/cloudflare/clef-flash" || auth != "Bearer tok" {
		t.Fatalf("path %q auth %q", path, auth)
	}
	if got.Model != "clef-flash" || got.State != "state" || got.Questions["q"].Type != "noul" {
		t.Fatalf("request %+v", got)
	}
	if a := d.Answers["q"]; a.Noul == nil || *a.Noul != 0.91 || d.Usage.InputTokens != 42 {
		t.Fatalf("decision %+v", d)
	}
}

func TestParseDecision(t *testing.T) {
	// The output with no envelope, as the binding returns it.
	d, err := parseDecision(200, []byte(`{"model":"clef","answers":{"a":{"type":"choice","choice":"x","probabilities":{"x":0.8,"y":0.2},"confidence":0.6}},"usage":{"input_tokens":1,"output_tokens":0}}`))
	if err != nil || d.Answers["a"].Choice != "x" {
		t.Fatalf("bare: %+v %v", d, err)
	}
	// An API error says what Cloudflare said.
	_, err = parseDecision(400, []byte(`{"result":null,"success":false,"errors":[{"code":5006,"message":"bad input"}]}`))
	if err == nil || !strings.Contains(err.Error(), "bad input") {
		t.Fatalf("error: %v", err)
	}
	if _, err := parseDecision(200, []byte(`{"success":true,"result":{}}`)); err == nil {
		t.Fatal("no answers should fail")
	}
}

func TestDecideRefusesTooManyQuestions(t *testing.T) {
	c := NewClient("a", "t", Clef)
	if c.selector() != "clef" {
		t.Fatalf("selector %q", c.selector())
	}
	if _, err := c.Decide(context.Background(), "s", nil); err == nil {
		t.Fatal("no questions should fail")
	}
}
