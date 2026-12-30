package limit

import (
	"sync"
	"time"
)

const sweepEvery = 1024

type Limiter struct {
	mu      sync.Mutex
	limit   float64
	rate    float64
	entries map[string]*entry
	calls   int
}

type entry struct {
	tokens float64
	at     time.Time
}

func New(limit int, window time.Duration) *Limiter {
	return &Limiter{
		limit:   float64(limit),
		rate:    float64(limit) / window.Seconds(),
		entries: make(map[string]*entry),
	}
}

func (l *Limiter) Allow(key string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()

	now := time.Now()
	l.sweep(now)

	current, ok := l.entries[key]
	if !ok {
		l.entries[key] = &entry{tokens: l.limit - 1, at: now}
		return true
	}
	l.refill(current, now)
	if current.tokens < 1 {
		return false
	}
	current.tokens--
	return true
}

func (l *Limiter) refill(current *entry, now time.Time) {
	elapsed := now.Sub(current.at).Seconds()
	if elapsed > 0 {
		current.tokens = min(l.limit, current.tokens+elapsed*l.rate)
		current.at = now
	}
}

func (l *Limiter) sweep(now time.Time) {
	l.calls++
	if l.calls < sweepEvery {
		return
	}
	l.calls = 0
	for key, current := range l.entries {
		l.refill(current, now)
		if current.tokens >= l.limit {
			delete(l.entries, key)
		}
	}
}
