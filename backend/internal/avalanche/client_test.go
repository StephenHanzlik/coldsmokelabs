package avalanche

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

// A national layer with two zones, and an extra center's layer with one of
// its own and one already on the national layer.
func newFake(t *testing.T, extraStatus int) *httptest.Server {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/map-layer":
			_, _ = w.Write([]byte(`{"type":"FeatureCollection","features":[
				{"type":"Feature","id":1,"properties":{"center_id":"CAIC"}},
				{"type":"Feature","id":2,"properties":{"center_id":"UAC"}}]}`))
		case "/map-layer/CBAC":
			w.WriteHeader(extraStatus)
			_, _ = w.Write([]byte(`{"type":"FeatureCollection","features":[
				{"type":"Feature","id":2,"properties":{"center_id":"UAC"}},
				{"type":"Feature","id":2987,"properties":{"center_id":"CBAC"}}]}`))
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(srv.Close)
	return srv
}

func centers(t *testing.T, body []byte) []string {
	t.Helper()
	var fc struct {
		Type     string `json:"type"`
		Features []struct {
			Properties struct {
				CenterID string `json:"center_id"`
			} `json:"properties"`
		} `json:"features"`
	}
	if err := json.Unmarshal(body, &fc); err != nil || fc.Type != "FeatureCollection" {
		t.Fatalf("not a FeatureCollection: %v %s", err, body)
	}
	var out []string
	for _, f := range fc.Features {
		out = append(out, f.Properties.CenterID)
	}
	return out
}

func TestAddsExtraCentersOnce(t *testing.T) {
	srv := newFake(t, http.StatusOK)
	c := NewClient()
	c.url = srv.URL + "/map-layer"
	c.extraURLs = []string{srv.URL + "/map-layer/CBAC"}
	body, err := c.Layer(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if got := centers(t, body); len(got) != 3 || got[2] != "CBAC" {
		t.Fatalf("centers %v", got)
	}
}

func TestServesTheNationalLayerWithoutAnExtra(t *testing.T) {
	srv := newFake(t, http.StatusBadGateway)
	c := NewClient()
	c.url = srv.URL + "/map-layer"
	c.extraURLs = []string{srv.URL + "/map-layer/CBAC"}
	body, err := c.Layer(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if got := centers(t, body); len(got) != 2 {
		t.Fatalf("centers %v", got)
	}
}
