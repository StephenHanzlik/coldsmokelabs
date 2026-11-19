package upstream

import (
	"errors"
	"fmt"
	"sync"
	"time"
)

// ErrOverBudget is what a request gets, without reaching the upstream, once
// the upstream's Budget is spent. Match it with errors.Is; errors.As with an
// *OverBudgetError also gives the wait.
var ErrOverBudget = errors.New("upstream request budget spent")

// OverBudgetError says which upstream is out of requests, and how long until
// the window that ran out starts over.
type OverBudgetError struct {
	Upstream   string
	RetryAfter time.Duration
}

func (e *OverBudgetError) Error() string {
	return fmt.Sprintf("%s: %v (retry in %s)", e.Upstream, ErrOverBudget, e.RetryAfter.Round(time.Second))
}

func (e *OverBudgetError) Is(target error) bool { return target == ErrOverBudget }

// Limit is at most Max requests in each Per (a fixed window on the clock:
// each minute, each hour, or each UTC day).
type Limit struct {
	Max int
	Per time.Duration
}

// Budget caps how many requests the whole backend sends one upstream, across
// every user, so that no one can spend a free upstream's allowance for
// everyone else. It lives in memory, which suits the single backend instance
// this runs as.
//
// A request over the budget fails at once with an *OverBudgetError. Callers
// answer 503 rather than serve an older copy from a cache.
type Budget struct {
	limits []Limit
	now    func() time.Time

	mu     sync.Mutex
	starts []time.Time
	counts []int
}

// NewBudget is a budget that allows a request only while every limit has
// room.
func NewBudget(limits ...Limit) *Budget {
	return &Budget{
		limits: limits,
		now:    time.Now,
		starts: make([]time.Time, len(limits)),
		counts: make([]int, len(limits)),
	}
}

// take counts a request against every limit, or, when any limit is full,
// counts nothing and says how long until the last full one starts over.
func (b *Budget) take() (bool, time.Duration) {
	b.mu.Lock()
	defer b.mu.Unlock()
	now := b.now().UTC()
	var wait time.Duration
	for i, l := range b.limits {
		start := now.Truncate(l.Per)
		if !start.Equal(b.starts[i]) {
			b.starts[i], b.counts[i] = start, 0
		}
		if b.counts[i] >= l.Max {
			wait = max(wait, start.Add(l.Per).Sub(now))
		}
	}
	if wait > 0 {
		return false, wait
	}
	for i := range b.limits {
		b.counts[i]++
	}
	return true, 0
}

// WithBudget makes the client refuse requests once b is spent.
func WithBudget(b *Budget) Option {
	return func(t *Transport) { t.Budget = b }
}
