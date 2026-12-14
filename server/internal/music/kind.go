package music

import (
	"context"
	"encoding/json"
	"regexp"
	"slices"
	"sync"
	"time"
)

const (
	kindTTL         = 24 * time.Hour
	kindCacheMax    = 4000
	kindWorkers     = 4
	kindTimeout     = 8 * time.Second
	musicCategoryID = "10"
	webPlayerURL    = "https://www.youtube.com/youtubei/v1/player?prettyPrint=false"
	remixNextURL    = "https://music.youtube.com/youtubei/v1/next?prettyPrint=false"
	remixVersion    = "1.20250101.01.00"
	webPlayerLimit  = 4 << 20
	remixNextLimit  = 4 << 20
)

var (
	videoType    = regexp.MustCompile(`"musicVideoType":\s*"MUSIC_VIDEO_TYPE_(\w+)"`)
	musicOrigins = []string{"ATV", "OMV", "OFFICIAL_SOURCE_MUSIC", "PODCAST_EPISODE"}
)

type cachedKind struct {
	music   bool
	expires time.Time
}

func (c *Client) OnlyMusic(ctx context.Context, tracks []TrackInfo) []TrackInfo {
	verdicts := make([]bool, len(tracks))
	slots := make(chan struct{}, kindWorkers)
	var group sync.WaitGroup
	for i, track := range tracks {
		slots <- struct{}{}
		group.Add(1)
		go func() {
			defer group.Done()
			defer func() { <-slots }()
			verdicts[i] = c.isMusic(ctx, track)
		}()
	}
	group.Wait()

	kept := make([]TrackInfo, 0, len(tracks))
	for i, track := range tracks {
		if verdicts[i] {
			kept = append(kept, track)
		}
	}
	return kept
}

func (c *Client) IsMusic(ctx context.Context, track TrackInfo) bool {
	return c.isMusic(ctx, track)
}

func (c *Client) isMusic(ctx context.Context, track TrackInfo) bool {
	if verdict, ok := c.lookupKind(track.VideoID); ok {
		return verdict
	}
	if c.fetcher == nil {
		return true
	}
	ctx, cancel := context.WithTimeout(ctx, kindTimeout)
	defer cancel()

	category := track.CategoryID
	if category == "" {
		found, err := c.playerCategory(ctx, track.VideoID)
		if err != nil {
			return true
		}
		category = found
	}
	if category == musicCategoryID || category == "Music" {
		c.storeKind(track.VideoID, true)
		return true
	}
	verdict, err := c.inMusicCatalog(ctx, track.VideoID)
	if err != nil {
		return true
	}
	c.storeKind(track.VideoID, verdict)
	return verdict
}

func (c *Client) playerCategory(ctx context.Context, videoID string) (string, error) {
	body, err := c.playerResponse(ctx, videoID)
	if err != nil {
		return "", err
	}
	return parseCategory(body)
}

func (c *Client) playerResponse(ctx context.Context, videoID string) ([]byte, error) {
	payload, err := json.Marshal(map[string]any{
		"context": map[string]any{
			"client": map[string]string{"clientName": "WEB", "clientVersion": webClientVersion},
		},
		"videoId": videoID,
	})
	if err != nil {
		return nil, err
	}
	return c.fetcher.PostJSON(ctx, webPlayerURL, payload, webPlayerLimit)
}

func parseCategory(body []byte) (string, error) {
	var parsed struct {
		Microformat struct {
			Player struct {
				Category string `json:"category"`
			} `json:"playerMicroformatRenderer"`
		} `json:"microformat"`
	}
	if err := json.Unmarshal(body, &parsed); err != nil {
		return "", err
	}
	if parsed.Microformat.Player.Category == "" {
		return "", errWebFormat
	}
	return parsed.Microformat.Player.Category, nil
}

func (c *Client) inMusicCatalog(ctx context.Context, videoID string) (bool, error) {
	payload, err := json.Marshal(map[string]any{
		"context": map[string]any{
			"client": map[string]string{"clientName": "WEB_REMIX", "clientVersion": remixVersion, "hl": "pt", "gl": "BR"},
		},
		"videoId": videoID,
	})
	if err != nil {
		return false, err
	}
	body, err := c.fetcher.PostJSON(ctx, remixNextURL, payload, remixNextLimit)
	if err != nil {
		return false, err
	}
	return catalogMusic(body), nil
}

func catalogMusic(body []byte) bool {
	found := videoType.FindSubmatch(body)
	return found != nil && slices.Contains(musicOrigins, string(found[1]))
}

func (c *Client) lookupKind(videoID string) (bool, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	entry, ok := c.kinds[videoID]
	if !ok || time.Now().After(entry.expires) {
		return false, false
	}
	return entry.music, true
}

func (c *Client) storeKind(videoID string, music bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if len(c.kinds) >= kindCacheMax {
		for stale := range c.kinds {
			delete(c.kinds, stale)
			break
		}
	}
	c.kinds[videoID] = cachedKind{music: music, expires: time.Now().Add(kindTTL)}
}
