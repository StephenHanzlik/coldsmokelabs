// Package avalanche fetches the Avalanche.org map layer: one public, keyless
// GeoJSON feed of forecast zone polygons, each carrying its zone's highest
// danger rating for the day. The backend fetches it so the browser gets it
// from the same origin, and caches it: centers publish once a morning, so an
// hour-old copy is never out of date by more than a fraction of a day.
package avalanche

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"sync"
	"time"
)

// DefaultURL is the all-centers map layer (Avalanche.org Public API docs).
const DefaultURL = "https://api.avalanche.org/v2/public/products/map-layer"

const cacheTTL = time.Hour

// maxBytes bounds the upstream body; the all-centers layer is a few hundred KB.
const maxBytes = 8 << 20

type Client struct {
	httpClient *http.Client
	url        string
	userAgent  string

	mu      sync.Mutex
	body    []byte
	fetched time.Time
}

func NewClient() *Client {
	return &Client{
		httpClient: &http.Client{Timeout: 10 * time.Second},
		url:        DefaultURL,
		userAgent:  "coldsmokelabs",
	}
}

// Layer returns the map layer as GeoJSON bytes, from the cache while it's
// fresh. If a refresh fails, the last good copy is served rather than an error.
func (c *Client) Layer(ctx context.Context) ([]byte, error) {
	c.mu.Lock()
	defer c.mu.Unlock()

	if c.body != nil && time.Since(c.fetched) < cacheTTL {
		return c.body, nil
	}
	body, err := c.fetch(ctx)
	if err != nil {
		if c.body != nil {
			return c.body, nil
		}
		return nil, err
	}
	c.body = body
	c.fetched = time.Now()
	return body, nil
}

func (c *Client) fetch(ctx context.Context) ([]byte, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.url, nil)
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
