package upstream

import (
	"bytes"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"
)

func TestBudgetRefusesOnceSpentAndStartsOverWithTheWindow(t *testing.T) {
	var hits atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		io.WriteString(w, "ok")
	}))
	defer srv.Close()

	now := time.Date(2026, 11, 18, 10, 0, 15, 0, time.UTC)
	b := NewBudget(Limit{Max: 2, Per: time.Minute}, Limit{Max: 3, Per: time.Hour})
	b.now = func() time.Time { return now }
	var buf bytes.Buffer
	c := testClient(&buf, time.Second, WithBudget(b))

	get := func() error {
		resp, err := c.Get(srv.URL)
		if err == nil {
			io.ReadAll(resp.Body)
			resp.Body.Close()
		}
		return err
	}
	for i := 0; i < 2; i++ {
		if err := get(); err != nil {
			t.Fatalf("request %d: %v", i, err)
		}
	}
	err := get()
	var ob *OverBudgetError
	if !errors.Is(err, ErrOverBudget) || !errors.As(err, &ob) {
		t.Fatalf("third request in the minute: %v, want over budget", err)
	}
	if ob.Upstream != "test-api" || ob.RetryAfter != 45*time.Second {
		t.Fatalf("got %+v, want test-api and 45s", ob)
	}
	if hits.Load() != 2 {
		t.Fatalf("upstream saw %d requests, want 2", hits.Load())
	}

	// The next minute has room, but the hour has only one request left.
	now = now.Add(time.Minute)
	if err := get(); err != nil {
		t.Fatalf("next minute: %v", err)
	}
	if err := get(); !errors.As(err, &ob) || ob.RetryAfter != 58*time.Minute+45*time.Second {
		t.Fatalf("hour spent: %v", err)
	}

	lines := logged(t, &buf)
	last := lines[len(lines)-1]
	if last["over_budget"] != true || last["ok"] != false {
		t.Fatalf("refusal not logged as over budget: %v", last)
	}
}
