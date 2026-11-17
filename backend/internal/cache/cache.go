// Package cache is a small in-memory TTL cache for the map layers' upstream
// data (Open-Meteo, NRCS AWDB, and the state DOT feeds). It keeps repeat
// pans and every signed-in user inside the upstreams' free limits. It's
// per process, which suits the single backend instance the Worker runs.
package cache

import (
	"sync"
	"time"
)

type entry[V any] struct {
	value   V
	expires time.Time
}

// TTL holds values for a fixed time. Past maxEntries it drops what has
// expired, and then everything if that wasn't enough, so a burst of unique
// keys can't grow it without bound.
type TTL[K comparable, V any] struct {
	mu         sync.Mutex
	ttl        time.Duration
	maxEntries int
	entries    map[K]entry[V]
	now        func() time.Time
}

func NewTTL[K comparable, V any](ttl time.Duration, maxEntries int) *TTL[K, V] {
	return &TTL[K, V]{ttl: ttl, maxEntries: maxEntries, entries: map[K]entry[V]{}, now: time.Now}
}

// SetNow replaces the clock, for tests.
func (c *TTL[K, V]) SetNow(now func() time.Time) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.now = now
}

// Get returns the value for key while it's fresh.
func (c *TTL[K, V]) Get(key K) (V, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	e, ok := c.entries[key]
	if !ok || !c.now().Before(e.expires) {
		var zero V
		return zero, false
	}
	return e.value, true
}

// Stale returns the value for key even after it has expired, for serving
// the last good answer while an upstream is down.
func (c *TTL[K, V]) Stale(key K) (V, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	e, ok := c.entries[key]
	return e.value, ok
}

func (c *TTL[K, V]) Set(key K, value V) {
	c.mu.Lock()
	defer c.mu.Unlock()
	now := c.now()
	if len(c.entries) >= c.maxEntries {
		for k, e := range c.entries {
			if !now.Before(e.expires) {
				delete(c.entries, k)
			}
		}
		if len(c.entries) >= c.maxEntries {
			c.entries = map[K]entry[V]{}
		}
	}
	c.entries[key] = entry[V]{value: value, expires: now.Add(c.ttl)}
}
