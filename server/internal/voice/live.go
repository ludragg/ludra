package voice

import "sync"

type live struct {
	mu    sync.Mutex
	users map[string]int
	hosts map[string]int
}

func newLive() *live {
	return &live{users: make(map[string]int), hosts: make(map[string]int)}
}

func (l *live) admits(user, host string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.users[user] < liveAllocations && l.hosts[host] < liveAllocationsIP
}

func (l *live) add(user, host string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.users[user]++
	l.hosts[host]++
}

func (l *live) remove(user, host string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	drop(l.users, user)
	drop(l.hosts, host)
}

func drop(counts map[string]int, key string) {
	counts[key]--
	if counts[key] <= 0 {
		delete(counts, key)
	}
}
