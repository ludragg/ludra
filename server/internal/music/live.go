package music

import (
	"context"
	"encoding/json"
	"errors"
	"time"
)

const (
	liveTTL     = 2 * time.Minute
	liveTimeout = 8 * time.Second
	liveMax     = 500
)

type cachedLive struct {
	live    bool
	expires time.Time
}

func (c *Client) StillLive(ctx context.Context, ids []string) map[string]bool {
	live := make(map[string]bool, len(ids))
	var unknown []string
	for _, id := range ids {
		if entry, ok := c.lookupLive(id); ok {
			live[id] = entry
		} else if IsStreamID(id) {
			if _, err := c.resolveStream(ctx, id); err == nil || errors.Is(err, ErrOffline) {
				live[id] = err == nil
			}
		} else if ValidVideoID(id) {
			unknown = append(unknown, id)
		}
	}
	if len(unknown) == 0 || c.fetcher == nil {
		return live
	}

	ctx, cancel := context.WithTimeout(ctx, liveTimeout)
	defer cancel()

	if c.apiKey != "" {
		if details, err := c.fetchVideoDetails(ctx, unknown); err == nil {
			for _, id := range unknown {
				live[id] = details[id].Live
				c.storeLive(id, live[id])
			}
			return live
		}
	}

	for _, id := range unknown {
		body, err := c.playerResponse(ctx, id)
		if err != nil {
			continue
		}
		onAir, err := parseOnAir(body)
		if err != nil {
			continue
		}
		live[id] = onAir
		c.storeLive(id, onAir)
	}
	return live
}

func parseOnAir(body []byte) (bool, error) {
	var parsed struct {
		Microformat struct {
			Player struct {
				Category  string `json:"category"`
				Broadcast struct {
					LiveNow bool `json:"isLiveNow"`
				} `json:"liveBroadcastDetails"`
			} `json:"playerMicroformatRenderer"`
		} `json:"microformat"`
	}
	if err := json.Unmarshal(body, &parsed); err != nil {
		return false, err
	}
	if parsed.Microformat.Player.Category == "" {
		return false, errWebFormat
	}
	return parsed.Microformat.Player.Broadcast.LiveNow, nil
}

func (c *Client) lookupLive(id string) (bool, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	entry, ok := c.lives[id]
	if !ok || time.Now().After(entry.expires) {
		return false, false
	}
	return entry.live, true
}

func (c *Client) storeLive(id string, live bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if len(c.lives) >= liveMax {
		clear(c.lives)
	}
	c.lives[id] = cachedLive{live: live, expires: time.Now().Add(liveTTL)}
}
