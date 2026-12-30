package games

import (
	"context"
	"sync"
	"time"
)

const (
	progressFetches = 8
	maxProgress     = 4000
	retryAfter      = time.Minute
)

type progress struct {
	done    int32
	total   int32
	expires time.Time
}

func (s *Service) fillAchievements(ctx context.Context, userID string, entries []Entry) {
	link, err := s.queries.GetSteamLink(ctx, userID)
	if err != nil {
		return
	}

	var wait sync.WaitGroup
	slots := make(chan struct{}, progressFetches)
	for i := range entries {
		wait.Add(1)
		slots <- struct{}{}
		go func(entry *Entry) {
			defer func() {
				<-slots
				wait.Done()
			}()
			done, total := s.cachedAchievements(ctx, link.SteamID, entry.ID)
			entry.AchievementsDone = int(done)
			entry.AchievementsTotal = max(int(total), 0)
			entry.AchievementsHidden = total == hiddenTotal
		}(&entries[i])
	}
	wait.Wait()
}

func (s *Service) cachedAchievements(ctx context.Context, steamID, appID string) (int32, int32) {
	key := steamID + "/" + appID
	s.mu.Lock()
	cached, found := s.progress[key]
	s.mu.Unlock()
	if found && time.Now().Before(cached.expires) {
		return cached.done, cached.total
	}

	done, total, fresh := s.achievements(ctx, steamID, appID, cached.done, cached.total)
	lifetime := cacheTTL
	if !fresh {
		lifetime = retryAfter
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if len(s.progress) >= maxProgress {
		clear(s.progress)
	}
	s.progress[key] = progress{done: done, total: total, expires: time.Now().Add(lifetime)}
	return done, total
}
