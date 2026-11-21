// Package avalanche fetches the Avalanche.org map layer: one public, keyless
// GeoJSON feed of forecast zone polygons, each carrying its zone's highest
// danger rating for the day. The backend fetches it so the browser gets it
// from the same origin, and caches it: centers publish once a morning, so an
// hour-old copy is never out of date by more than a fraction of a day.
//
// The Crested Butte Avalanche Center keeps itself off that national layer,
// so its own layer (same shape) is fetched too and its zones added. If it
// doesn't answer, the national layer is served without it.
package avalanche

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"sync"
	"time"

	"coldsmokelabs/internal/upstream"
)

// DefaultURL is the all-centers map layer (Avalanche.org Public API docs).
const DefaultURL = "https://api.avalanche.org/v2/public/products/map-layer"

// ExtraURLs are centers' own layers, for centers that aren't on DefaultURL.
var ExtraURLs = []string{DefaultURL + "/CBAC"}

// cacheTTL is how long a fetched layer is served before the next request
// fetches it again. Centers publish mostly from 6 to 10 a.m. Mountain Time,
// when people plan their tours, so a new rating shows within ten minutes.
// The fetch is lazy: no request, no fetch.
const cacheTTL = 10 * time.Minute

// maxStale is how old a copy can be and still stand in while Avalanche.org
// is failing. The browser greys each zone past its own end_date, so an old
// copy never shows an expired rating; past a day it's dropped all the same.
const maxStale = 24 * time.Hour

// maxBytes bounds the upstream body; the all-centers layer is a few hundred KB.
const maxBytes = 8 << 20

type Client struct {
	httpClient *http.Client
	url        string
	extraURLs  []string
	userAgent  string

	// now is the clock, replaced in tests.
	now func() time.Time

	mu      sync.Mutex
	body    []byte
	fetched time.Time
}

func NewClient() *Client {
	return &Client{
		// Two layers on each refresh, at most every ten minutes.
		httpClient: upstream.Client("avalanche.org", 10*time.Second, upstream.WithBudget(upstream.NewBudget(
			upstream.Limit{Max: 30, Per: time.Minute},
			upstream.Limit{Max: 200, Per: time.Hour},
		))),
		url:       DefaultURL,
		extraURLs: ExtraURLs,
		userAgent: "coldsmokelabs",
		now:       time.Now,
	}
}

// Layer returns the map layer as GeoJSON bytes, from the cache while it's
// fresh. If a refresh fails, the last good copy is served rather than an
// error, while it's under maxStale; over budget is always an error (a 503).
func (c *Client) Layer(ctx context.Context) ([]byte, error) {
	c.mu.Lock()
	defer c.mu.Unlock()

	if c.body != nil && c.now().Sub(c.fetched) < cacheTTL {
		return c.body, nil
	}
	body, err := c.fetchAll(ctx)
	if err != nil {
		if c.body != nil && !errors.Is(err, upstream.ErrOverBudget) && c.now().Sub(c.fetched) < maxStale {
			return c.body, nil
		}
		return nil, err
	}
	c.body = body
	c.fetched = c.now()
	return body, nil
}

// featureCollection keeps each feature as it came, to pass through untouched.
type featureCollection struct {
	Type     string            `json:"type"`
	Features []json.RawMessage `json:"features"`
}

// fetchAll is the national layer with the extra centers' zones added. A
// zone already on the national layer (by id) isn't added twice, in case a
// center joins it.
func (c *Client) fetchAll(ctx context.Context) ([]byte, error) {
	body, err := c.fetch(ctx, c.url)
	if err != nil || len(c.extraURLs) == 0 {
		return body, err
	}
	var all featureCollection
	if err := json.Unmarshal(body, &all); err != nil {
		return nil, err
	}
	seen := map[string]bool{}
	for _, f := range all.Features {
		seen[featureID(f)] = true
	}
	for _, u := range c.extraURLs {
		extra, err := c.fetch(ctx, u)
		if err != nil {
			log.Printf("avalanche.org layer %s: %v (served without it)", u, err)
			continue
		}
		var fc featureCollection
		if err := json.Unmarshal(extra, &fc); err != nil {
			log.Printf("avalanche.org layer %s: %v (served without it)", u, err)
			continue
		}
		for _, f := range fc.Features {
			if id := featureID(f); id == "" || !seen[id] {
				seen[id] = true
				all.Features = append(all.Features, f)
			}
		}
	}
	return json.Marshal(all)
}

// featureID is a feature's id as text (the feed's are numbers), or "" without one.
func featureID(f json.RawMessage) string {
	var v struct {
		ID json.RawMessage `json:"id"`
	}
	if json.Unmarshal(f, &v) != nil {
		return ""
	}
	return string(v.ID)
}

func (c *Client) fetch(ctx context.Context, url string) ([]byte, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", c.userAgent)
	req.Header.Set("Accept", "application/geo+json")

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("avalanche.org map layer: status %d", resp.StatusCode)
	}

	body, err := io.ReadAll(io.LimitReader(resp.Body, maxBytes))
	if err != nil {
		return nil, err
	}
	// Check the shape before caching it, so a changed or error page never reaches the browser.
	var fc struct {
		Type string `json:"type"`
	}
	if err := json.Unmarshal(body, &fc); err != nil {
		return nil, err
	}
	if fc.Type != "FeatureCollection" {
		return nil, errors.New("avalanche.org map layer: not a FeatureCollection")
	}
	return body, nil
}
