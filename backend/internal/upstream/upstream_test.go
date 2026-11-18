package upstream

import (
	"bytes"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func logged(t *testing.T, buf *bytes.Buffer) []map[string]any {
	t.Helper()
	var lines []map[string]any
	for _, l := range strings.Split(strings.TrimSpace(buf.String()), "\n") {
		if l == "" {
			continue
		}
		var m map[string]any
		if err := json.Unmarshal([]byte(l), &m); err != nil {
			t.Fatalf("line %q: %v", l, err)
		}
		lines = append(lines, m)
	}
	return lines
}

func testClient(buf *bytes.Buffer, timeout time.Duration, opts ...Option) *http.Client {
	c := Client("test-api", timeout, opts...)
	c.Transport.(*Transport).Logger = slog.New(slog.NewJSONHandler(buf, nil))
	return c
}

func TestLogsOneLinePerRequestWithoutTheQuery(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/missing" {
			http.NotFound(w, r)
			return
		}
		io.WriteString(w, `{"hello":"world"}`)
	}))
	defer srv.Close()

	var buf bytes.Buffer
	c := testClient(&buf, time.Second)
	for _, path := range []string{"/v1/forecast?latitude=38.87&longitude=-107.1", "/missing"} {
		resp, err := c.Get(srv.URL + path)
		if err != nil {
			t.Fatal(err)
		}
		io.ReadAll(resp.Body)
		resp.Body.Close()
		resp.Body.Close() // a second Close doesn't log twice
	}

	if strings.Contains(buf.String(), "38.87") || strings.Contains(buf.String(), "latitude") {
		t.Fatalf("query string logged: %s", buf.String())
	}
	lines := logged(t, &buf)
	if len(lines) != 2 {
		t.Fatalf("got %d lines, want 2: %s", len(lines), buf.String())
	}
	ok, missing := lines[0], lines[1]
	if ok["msg"] != Event || ok["upstream"] != "test-api" || ok["endpoint"] != "/v1/forecast" ||
		ok["method"] != "GET" || ok["status"] != float64(200) || ok["ok"] != true || ok["bytes"] != float64(17) {
		t.Errorf("ok line: %v", ok)
	}
	if _, has := ok["duration_ms"]; !has {
		t.Errorf("no duration_ms: %v", ok)
	}
	if missing["status"] != float64(404) || missing["ok"] != false || missing["level"] != "WARN" {
		t.Errorf("404 line: %v", missing)
	}
}

func TestLogsTransportErrorsAndTimeouts(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		time.Sleep(200 * time.Millisecond)
	}))
	defer srv.Close()

	var buf bytes.Buffer
	c := testClient(&buf, 50*time.Millisecond, FixedEndpoint("/accounts/{account}/send"))
	if _, err := c.Get(srv.URL + "/accounts/abc123/send?token=secret"); err == nil {
		t.Fatal("want a timeout")
	}
	lines := logged(t, &buf)
	if len(lines) != 1 {
		t.Fatalf("got %d lines: %s", len(lines), buf.String())
	}
	l := lines[0]
	if l["endpoint"] != "/accounts/{account}/send" || l["ok"] != false || l["timeout"] != true || l["error"] == "" {
		t.Errorf("timeout line: %v", l)
	}
	if strings.Contains(buf.String(), "abc123") || strings.Contains(buf.String(), "secret") {
		t.Errorf("ID or query logged: %s", buf.String())
	}
}
