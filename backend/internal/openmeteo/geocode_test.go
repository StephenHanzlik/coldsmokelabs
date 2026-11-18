package openmeteo

import (
	"context"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
)

// fakeGeocoder answers /search with three Goldens, in Open-Meteo's order
// (most prominent first), and one in Canada.
func fakeGeocoder(t *testing.T, calls *atomic.Int32) *Client {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/search" {
			http.NotFound(w, r)
			return
		}
		calls.Add(1)
		if r.URL.Query().Get("countryCode") != "US" {
			t.Errorf("countryCode = %q", r.URL.Query().Get("countryCode"))
		}
		if r.URL.Query().Get("name") != "Golden" {
			_, _ = w.Write([]byte(`{"generationtime_ms":0.1}`))
			return
		}
		_, _ = w.Write([]byte(`{"results":[
			{"name":"Golden","latitude":51.3,"longitude":-116.97,"country_code":"CA","admin1":"British Columbia"},
			{"name":"Golden","latitude":39.75554,"longitude":-105.2211,"country_code":"US","admin1":"Colorado"},
			{"name":"Golden","latitude":40.10921,"longitude":-91.01764,"country_code":"US","admin1":"Illinois"},
			{"name":"Golden","latitude":36.52423,"longitude":-93.6538,"country_code":"US","admin1":"Missouri"}
		]}`))
	}))
	t.Cleanup(srv.Close)
	c := NewClient("test")
	c.GeocodeURL = srv.URL
	return c
}

func TestFindUSPlaceInItsState(t *testing.T) {
	var calls atomic.Int32
	c := fakeGeocoder(t, &calls)
	ctx := context.Background()

	p, err := c.FindUSPlace(ctx, "Golden", "Illinois")
	if err != nil || p == nil || p.State != "Illinois" || p.Latitude != 40.10921 {
		t.Fatalf("Golden, Illinois: %+v %v", p, err)
	}
	// Without a state, the first US match; the Canadian one never counts.
	if p, _ := c.FindUSPlace(ctx, "Golden", ""); p == nil || p.State != "Colorado" {
		t.Fatalf("Golden: %+v", p)
	}
	// A state with no such town, and a town that doesn't exist: nil, no error.
	if p, err := c.FindUSPlace(ctx, "Golden", "Vermont"); p != nil || err != nil {
		t.Fatalf("Golden, Vermont: %+v %v", p, err)
	}
	if p, err := c.FindUSPlace(ctx, "Nowhere", "Colorado"); p != nil || err != nil {
		t.Fatalf("Nowhere: %+v %v", p, err)
	}
	if p, err := c.FindUSPlace(ctx, "  ", "Colorado"); p != nil || err != nil {
		t.Fatalf("blank: %+v %v", p, err)
	}
	// Answers, found or not, are cached.
	before := calls.Load()
	_, _ = c.FindUSPlace(ctx, "golden", "illinois")
	_, _ = c.FindUSPlace(ctx, "Nowhere", "Colorado")
	if calls.Load() != before {
		t.Fatalf("cached lookups called Open-Meteo again")
	}
}

func TestFindUSPlaceUpstreamDown(t *testing.T) {
	c := NewClient("test")
	c.GeocodeURL = "http://127.0.0.1:1"
	if _, err := c.FindUSPlace(context.Background(), "Golden", "Colorado"); err == nil {
		t.Fatal("expected an error")
	}
}
