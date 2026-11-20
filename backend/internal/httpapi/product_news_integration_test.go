package httpapi_test

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"testing"
	"time"
)

func productNews(t *testing.T, body []byte) bool {
	t.Helper()
	var p struct {
		ProductNews *bool `json:"product_news"`
	}
	if err := json.Unmarshal(body, &p); err != nil || p.ProductNews == nil {
		t.Fatalf("profile has no product_news: %s", body)
	}
	return *p.ProductNews
}

// Product news is off unless asked for, at sign-up or on the profile, and
// turning it back on keeps the time consent was first given.
func TestProductNews(t *testing.T) {
	q := setupTestDB(t)
	h := newRouter(q)

	// Off by default.
	c, p := signUp(t, h, "quiet@example.com", "quiet")
	if productNews(t, c.do(http.MethodGet, "/api/me", "").Body.Bytes()) {
		t.Error("a plain sign-up opted in to product news")
	}

	// Ticked at sign-up: carried through the emailed code.
	in := &client{t: t, h: h}
	if rec := in.do(http.MethodPost, "/api/auth/signup", fmt.Sprintf(`{"email":"news@example.com","username":"news","password":%q,"product_news":true}`, testPassword)); rec.Code != http.StatusAccepted {
		t.Fatalf("signup: %d %s", rec.Code, rec.Body.String())
	}
	rec := in.do(http.MethodPost, "/api/auth/signup/verify", fmt.Sprintf(`{"email":"news@example.com","code":%q}`, inbox.take(t, "news@example.com")))
	if rec.Code != http.StatusCreated || !productNews(t, rec.Body.Bytes()) {
		t.Fatalf("verify with product news: %d %s", rec.Code, rec.Body.String())
	}

	// On, then on again: the first opt-in time stays.
	if rec := c.do(http.MethodPut, "/api/me/product-news", `{"subscribed":true}`); rec.Code != http.StatusOK || !productNews(t, rec.Body.Bytes()) {
		t.Fatalf("turn on: %d %s", rec.Code, rec.Body.String())
	}
	first, err := q.GetUser(context.Background(), p.ID)
	if err != nil || !first.ProductNewsAt.Valid {
		t.Fatalf("opt-in time not stored: %v", err)
	}
	time.Sleep(5 * time.Millisecond)
	c.do(http.MethodPut, "/api/me/product-news", `{"subscribed":true}`)
	again, _ := q.GetUser(context.Background(), p.ID)
	if !again.ProductNewsAt.Time.Equal(first.ProductNewsAt.Time) {
		t.Error("turning product news on again moved its opt-in time")
	}

	// Off clears it; a body without a choice is refused.
	if rec := c.do(http.MethodPut, "/api/me/product-news", `{"subscribed":false}`); rec.Code != http.StatusOK || productNews(t, rec.Body.Bytes()) {
		t.Errorf("turn off: %d %s", rec.Code, rec.Body.String())
	}
	if rec := c.do(http.MethodPut, "/api/me/product-news", `{}`); rec.Code != http.StatusBadRequest {
		t.Errorf("no choice: %d", rec.Code)
	}
	if rec := (&client{t: t, h: h}).do(http.MethodPut, "/api/me/product-news", `{"subscribed":true}`); rec.Code != http.StatusUnauthorized {
		t.Errorf("signed out: %d", rec.Code)
	}
}
