package auth

import (
	"sync"
	"time"
)

// Limiter allows up to max events per key in each window (a fixed window per
// key). It lives in memory, which suits the single backend instance this
// runs as; more instances would each keep their own counts.
type Limiter struct {
	max    int
	window time.Duration
	now    func() time.Time

	mu        sync.Mutex
	counts    map[string]*windowCount
	lastPrune time.Time
}

type windowCount struct {
	start time.Time
	n     int
}

func NewLimiter(max int, window time.Duration) *Limiter {
	return &Limiter{max: max, window: window, now: time.Now, counts: map[string]*windowCount{}}
}

// Allow records an event for key and reports whether it's within the limit.
func (l *Limiter) Allow(key string) bool {
	ok, _ := l.Take(key)
	return ok
}

// Take is Allow that also says, when key is over the limit, how long until
// its window starts over (for a Retry-After header).
func (l *Limiter) Take(key string) (bool, time.Duration) {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := l.now()
	l.prune(now)
	c, ok := l.counts[key]
	if !ok || now.Sub(c.start) >= l.window {
		c = &windowCount{start: now}
		l.counts[key] = c
	}
	c.n++
	if c.n <= l.max {
		return true, 0
	}
	return false, c.start.Add(l.window).Sub(now)
}

// Blocked reports whether key has used up its limit, without recording an
// event.
func (l *Limiter) Blocked(key string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	c, ok := l.counts[key]
	return ok && l.now().Sub(c.start) < l.window && c.n >= l.max
}

// Reset clears key, after a successful sign-in.
func (l *Limiter) Reset(key string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	delete(l.counts, key)
}

// prune drops finished windows once per window, so the map can't grow
// without bound.
func (l *Limiter) prune(now time.Time) {
	if now.Sub(l.lastPrune) < l.window {
		return
	}
	l.lastPrune = now
	for k, c := range l.counts {
		if now.Sub(c.start) >= l.window {
			delete(l.counts, k)
		}
	}
}
