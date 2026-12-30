package music

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"golang.org/x/sync/singleflight"

	"ludra/internal/failure"
	"ludra/internal/limit"
	"ludra/internal/unfurl"
)

const (
	maxQueryLength = 100
	maxResults     = 8
	searchCacheTTL = 72 * time.Hour
	searchCacheMax = 1000
	knownTTL       = 24 * time.Hour
	missingTTL     = time.Hour
	knownMax       = 2000
	thumbBudget    = 16 << 20
	thumbLimit     = 512 << 10
	apiLimit       = 1 << 20
	oembedLimit    = 64 << 10
)

var (
	ErrUnavailable   = failure.New(failure.Unavailable, "music search is unavailable")
	ErrQuotaExceeded = failure.New(failure.QuotaExceeded, "daily search quota exceeded")
	ErrInvalidID     = failure.New(failure.Invalid, "invalid video id")
	ErrNotFound      = failure.New(failure.NotFound, "track not found")

	isoDurationRegex = regexp.MustCompile(`^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$`)
)

type TrackInfo struct {
	VideoID         string
	Title           string
	Author          string
	DurationSeconds uint32
	Unplayable      bool
	AgeRestricted   bool
	CategoryID      string
	Live            bool
}

type cachedSearch struct {
	results []TrackInfo
	expires time.Time
}

type cachedTrack struct {
	info    TrackInfo
	missing bool
	expires time.Time
}

const outboundPerMinute = 600

type Client struct {
	apiKey  string
	fetcher *unfurl.Fetcher

	mu             sync.Mutex
	queries        map[string]cachedSearch
	known          map[string]cachedTrack
	thumbs         map[string][]byte
	thumbOrder     []string
	thumbBytes     int
	playlists      map[string]cachedPlaylist
	kinds          map[string]cachedKind
	lyrics         map[string]cachedLyrics
	lives          map[string]cachedLive
	streams        map[string]cachedStream
	spotifyMatches map[string]spotifyMatch
	lyricsWork     singleflight.Group
	streamWork     singleflight.Group

	twitchID     string
	twitchSecret string
	twitchAccess twitchToken

	outbound *limit.Limiter
}

func (c *Client) youtubei(ctx context.Context, address string, payload []byte, size int64) ([]byte, error) {
	if !c.outbound.Allow("") {
		return nil, ErrUnavailable
	}
	return c.fetcher.PostJSON(ctx, address, payload, size)
}

func New(apiKey string, fetcher *unfurl.Fetcher) *Client {
	return &Client{
		apiKey:         strings.TrimSpace(apiKey),
		fetcher:        fetcher,
		outbound:       limit.New(outboundPerMinute, time.Minute),
		queries:        make(map[string]cachedSearch),
		known:          make(map[string]cachedTrack),
		thumbs:         make(map[string][]byte),
		playlists:      make(map[string]cachedPlaylist),
		kinds:          make(map[string]cachedKind),
		lyrics:         make(map[string]cachedLyrics),
		lives:          make(map[string]cachedLive),
		streams:        make(map[string]cachedStream),
		spotifyMatches: make(map[string]spotifyMatch),
	}
}

func ValidVideoID(id string) bool {
	return unfurl.ValidYouTubeVideoID(id)
}

func ExtractVideoID(raw string) string {
	target := youtubeURL(raw)
	if target == nil {
		return ""
	}
	return unfurl.YouTubeVideoID(target)
}

func youtubeURL(raw string) *url.URL {
	trimmed := strings.TrimSpace(raw)
	if !strings.Contains(trimmed, "://") && (strings.HasPrefix(trimmed, "youtube.com/") || strings.HasPrefix(trimmed, "www.youtube.com/") || strings.HasPrefix(trimmed, "m.youtube.com/") || strings.HasPrefix(trimmed, "youtu.be/") || strings.HasPrefix(trimmed, "music.youtube.com/")) {
		trimmed = "https://" + trimmed
	}
	target, err := url.Parse(trimmed)
	if err != nil {
		return nil
	}
	switch strings.ToLower(target.Hostname()) {
	case "youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com", "youtu.be":
		return target
	}
	return nil
}

func trimQuery(raw string) string {
	query := strings.TrimSpace(raw)
	if runes := []rune(query); len(runes) > maxQueryLength {
		query = strings.TrimSpace(string(runes[:maxQueryLength]))
	}
	return query
}

func (c *Client) IsCachedSearch(raw string, musicOnly bool) bool {
	query := trimQuery(raw)
	if query == "" {
		return false
	}
	_, ok := c.lookupSearch(searchKey(query, musicOnly))
	return ok
}

func searchKey(query string, musicOnly bool) string {
	if musicOnly {
		return normalizeQuery(query)
	}
	return "video:" + normalizeQuery(query)
}

func (c *Client) IsCachedTrack(videoID string) bool {
	if !ValidVideoID(videoID) {
		return false
	}
	_, ok := c.lookupKnown(videoID)
	return ok
}

func (c *Client) Search(ctx context.Context, raw string) ([]TrackInfo, error) {
	return c.search(ctx, raw, true)
}

func (c *Client) SearchVideos(ctx context.Context, raw string) ([]TrackInfo, error) {
	return c.search(ctx, raw, false)
}

func (c *Client) search(ctx context.Context, raw string, musicOnly bool) ([]TrackInfo, error) {
	query := trimQuery(raw)
	if query == "" {
		return nil, nil
	}

	if id := ExtractStream(raw); id != "" {
		if musicOnly {
			return nil, nil
		}
		info, err := c.Resolve(ctx, id)
		if err != nil {
			return nil, err
		}
		return []TrackInfo{info}, nil
	}

	if id := ExtractVideoID(strings.TrimSpace(raw)); id != "" {
		info, err := c.Resolve(ctx, id)
		if err != nil {
			return nil, err
		}
		if !musicOnly {
			return []TrackInfo{info}, nil
		}
		return c.OnlyMusic(ctx, []TrackInfo{info}), nil
	}

	key := searchKey(query, musicOnly)
	if cached, ok := c.lookupSearch(key); ok {
		return cached, nil
	}

	if c.fetcher == nil {
		return nil, ErrUnavailable
	}

	results, err := c.searchProviders(ctx, query)
	if err != nil {
		return nil, err
	}
	if musicOnly {
		results = c.OnlyMusic(ctx, results)
	}

	if len(results) > 0 && ctx.Err() == nil {
		c.storeSearch(key, results)
		c.remember(results)
	}
	return results, nil
}

func (c *Client) searchProviders(ctx context.Context, query string) ([]TrackInfo, error) {
	var apiErr error
	if c.apiKey != "" {
		results, err := c.searchDataAPI(ctx, query)
		if err == nil {
			return results, nil
		}
		apiErr = err
	}
	results, err := c.searchWeb(ctx, query)
	if err == nil {
		return results, nil
	}
	if isQuotaError(apiErr) {
		return nil, ErrQuotaExceeded
	}
	return nil, ErrUnavailable
}

func (c *Client) Resolve(ctx context.Context, videoID string) (TrackInfo, error) {
	if IsStreamID(videoID) {
		return c.resolveStream(ctx, videoID)
	}
	if !ValidVideoID(videoID) {
		return TrackInfo{}, ErrInvalidID
	}
	if entry, ok := c.lookupKnown(videoID); ok {
		if entry.missing {
			return TrackInfo{}, ErrNotFound
		}
		return entry.info, nil
	}
	if c.fetcher == nil {
		return TrackInfo{}, ErrUnavailable
	}

	if c.apiKey != "" {
		if details, err := c.fetchVideoDetails(ctx, []string{videoID}); err == nil {
			if info, ok := details[videoID]; ok {
				c.remember([]TrackInfo{info})
				return info, nil
			}
			c.rememberMissing(videoID)
			return TrackInfo{}, ErrNotFound
		}
	}

	info, err := c.resolveOEmbed(ctx, videoID)
	if err != nil {
		if isNotFoundError(err) {
			c.rememberMissing(videoID)
		}
		return TrackInfo{}, ErrNotFound
	}
	c.remember([]TrackInfo{info})
	return info, nil
}

func (c *Client) Thumbnail(ctx context.Context, videoID string) ([]byte, string, error) {
	stream := IsStreamID(videoID)
	if !stream && !ValidVideoID(videoID) {
		return nil, "", ErrInvalidID
	}
	c.mu.Lock()
	data, ok := c.thumbs[videoID]
	c.mu.Unlock()
	if ok {
		return data, http.DetectContentType(data), nil
	}
	if c.fetcher == nil {
		return nil, "", ErrUnavailable
	}
	if stream {
		return c.streamThumbnail(ctx, videoID)
	}

	endpoint := "https://i.ytimg.com/vi/" + videoID + "/mqdefault.jpg"
	body, err := c.fetcher.Download(ctx, endpoint, thumbLimit, "image/")
	if err != nil {
		return nil, "", ErrNotFound
	}
	c.keepThumb(videoID, body)
	return body, "image/jpeg", nil
}

func (c *Client) searchDataAPI(ctx context.Context, query string) ([]TrackInfo, error) {
	params := url.Values{}
	params.Set("key", c.apiKey)
	params.Set("part", "snippet")
	params.Set("type", "video")
	params.Set("videoEmbeddable", "true")
	params.Set("maxResults", strconv.Itoa(maxResults))
	params.Set("q", query)

	body, err := c.fetcher.Download(ctx, "https://www.googleapis.com/youtube/v3/search?"+params.Encode(), apiLimit, "application/json")
	if err != nil {
		return nil, err
	}
	var parsed struct {
		Items []struct {
			ID struct {
				VideoID string `json:"videoId"`
			} `json:"id"`
			Snippet struct {
				Title        string `json:"title"`
				ChannelTitle string `json:"channelTitle"`
			} `json:"snippet"`
		} `json:"items"`
	}
	if err := json.Unmarshal(body, &parsed); err != nil {
		return nil, err
	}

	ids := make([]string, 0, len(parsed.Items))
	base := make([]TrackInfo, 0, len(parsed.Items))
	for _, item := range parsed.Items {
		if !ValidVideoID(item.ID.VideoID) {
			continue
		}
		ids = append(ids, item.ID.VideoID)
		base = append(base, TrackInfo{
			VideoID: item.ID.VideoID,
			Title:   cleanText(item.Snippet.Title, 140),
			Author:  cleanText(item.Snippet.ChannelTitle, 80),
		})
	}
	if len(ids) == 0 {
		return nil, nil
	}

	details, err := c.fetchVideoDetails(ctx, ids)
	if err != nil {
		return base, nil
	}
	results := make([]TrackInfo, 0, len(base))
	for _, item := range base {
		if full, ok := details[item.VideoID]; ok {
			results = append(results, full)
		} else {
			results = append(results, item)
		}
	}
	return results, nil
}

func (c *Client) fetchVideoDetails(ctx context.Context, ids []string) (map[string]TrackInfo, error) {
	params := url.Values{}
	params.Set("key", c.apiKey)
	params.Set("part", "snippet,contentDetails,status")
	params.Set("id", strings.Join(ids, ","))

	body, err := c.fetcher.Download(ctx, "https://www.googleapis.com/youtube/v3/videos?"+params.Encode(), apiLimit, "application/json")
	if err != nil {
		return nil, err
	}
	var parsed struct {
		Items []struct {
			ID      string `json:"id"`
			Snippet struct {
				Title        string `json:"title"`
				ChannelTitle string `json:"channelTitle"`
				CategoryID   string `json:"categoryId"`
				Broadcast    string `json:"liveBroadcastContent"`
			} `json:"snippet"`
			ContentDetails struct {
				Duration      string `json:"duration"`
				ContentRating struct {
					YTRating string `json:"ytRating"`
				} `json:"contentRating"`
			} `json:"contentDetails"`
			Status struct {
				Embeddable bool `json:"embeddable"`
			} `json:"status"`
		} `json:"items"`
	}
	if err := json.Unmarshal(body, &parsed); err != nil {
		return nil, err
	}

	result := make(map[string]TrackInfo, len(parsed.Items))
	for _, item := range parsed.Items {
		if !ValidVideoID(item.ID) {
			continue
		}
		ageRestricted := item.ContentDetails.ContentRating.YTRating == "ytAgeRestricted"
		result[item.ID] = TrackInfo{
			VideoID:         item.ID,
			Title:           cleanText(item.Snippet.Title, 140),
			Author:          cleanText(item.Snippet.ChannelTitle, 80),
			DurationSeconds: parseISODuration(item.ContentDetails.Duration),
			Unplayable:      !item.Status.Embeddable || ageRestricted || item.Snippet.Broadcast == "upcoming",
			Live:            item.Snippet.Broadcast == "live",
			AgeRestricted:   ageRestricted,
			CategoryID:      item.Snippet.CategoryID,
		}
	}
	return result, nil
}

func (c *Client) resolveOEmbed(ctx context.Context, videoID string) (TrackInfo, error) {
	endpoint := "https://www.youtube.com/oembed?format=json&url=" + url.QueryEscape("https://www.youtube.com/watch?v="+videoID)
	body, err := c.fetcher.Download(ctx, endpoint, oembedLimit, "application/json")
	if err != nil {
		return TrackInfo{}, err
	}
	var data struct {
		Title  string `json:"title"`
		Author string `json:"author_name"`
	}
	if err := json.Unmarshal(body, &data); err != nil {
		return TrackInfo{}, err
	}
	title := cleanText(data.Title, 140)
	if title == "" {
		return TrackInfo{}, ErrNotFound
	}
	return TrackInfo{
		VideoID: videoID,
		Title:   title,
		Author:  cleanText(data.Author, 80),
	}, nil
}

func isQuotaError(err error) bool {
	var statusErr *unfurl.StatusError
	if !errors.As(err, &statusErr) || statusErr.Code != http.StatusForbidden {
		return false
	}
	body := strings.ToLower(string(statusErr.Body))
	return strings.Contains(body, "quotaexceeded") || strings.Contains(body, "dailylimitexceeded")
}

func isNotFoundError(err error) bool {
	if errors.Is(err, ErrNotFound) {
		return true
	}
	var statusErr *unfurl.StatusError
	if !errors.As(err, &statusErr) {
		return false
	}
	switch statusErr.Code {
	case http.StatusBadRequest, http.StatusUnauthorized, http.StatusForbidden, http.StatusNotFound:
		return true
	default:
		return false
	}
}

func parseISODuration(raw string) uint32 {
	match := isoDurationRegex.FindStringSubmatch(raw)
	if match == nil {
		return 0
	}
	var total uint64
	if match[1] != "" {
		if h, err := strconv.ParseUint(match[1], 10, 32); err == nil {
			total += h * 3600
		}
	}
	if match[2] != "" {
		if m, err := strconv.ParseUint(match[2], 10, 32); err == nil {
			total += m * 60
		}
	}
	if match[3] != "" {
		if s, err := strconv.ParseUint(match[3], 10, 32); err == nil {
			total += s
		}
	}
	return uint32(total)
}

func normalizeQuery(raw string) string {
	return strings.ToLower(strings.Join(strings.Fields(raw), " "))
}

func cleanText(raw string, limit int) string {
	text := strings.Join(strings.Fields(raw), " ")
	runes := []rune(text)
	if len(runes) > limit {
		return strings.TrimSpace(string(runes[:limit]))
	}
	return text
}

func (c *Client) lookupSearch(key string) ([]TrackInfo, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	entry, ok := c.queries[key]
	if !ok || time.Now().After(entry.expires) {
		return nil, false
	}
	copied := make([]TrackInfo, len(entry.results))
	copy(copied, entry.results)
	return copied, true
}

func (c *Client) storeSearch(key string, results []TrackInfo) {
	c.mu.Lock()
	defer c.mu.Unlock()
	now := time.Now()
	if len(c.queries) >= searchCacheMax {
		for k, entry := range c.queries {
			if now.After(entry.expires) || len(c.queries) >= searchCacheMax/2 {
				delete(c.queries, k)
			}
		}
	}
	copied := make([]TrackInfo, len(results))
	copy(copied, results)
	c.queries[key] = cachedSearch{results: copied, expires: now.Add(searchCacheTTL)}
}

func (c *Client) remember(list []TrackInfo) {
	c.mu.Lock()
	defer c.mu.Unlock()
	now := time.Now()
	if len(c.known)+len(list) > knownMax {
		for id, entry := range c.known {
			if now.After(entry.expires) || len(c.known)+len(list) > knownMax {
				delete(c.known, id)
			}
		}
	}
	for _, info := range list {
		c.known[info.VideoID] = cachedTrack{info: info, expires: now.Add(knownTTL)}
	}
}

func (c *Client) rememberMissing(id string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	now := time.Now()
	if len(c.known)+1 > knownMax {
		for k, entry := range c.known {
			if now.After(entry.expires) || len(c.known)+1 > knownMax {
				delete(c.known, k)
			}
		}
	}
	c.known[id] = cachedTrack{missing: true, expires: now.Add(missingTTL)}
}

func (c *Client) lookupKnown(id string) (cachedTrack, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	entry, ok := c.known[id]
	if !ok || time.Now().After(entry.expires) {
		return cachedTrack{}, false
	}
	return entry, true
}

func (c *Client) IsCachedThumb(videoID string) bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	_, ok := c.thumbs[videoID]
	return ok
}

func (c *Client) keepThumb(id string, data []byte) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if _, ok := c.thumbs[id]; ok {
		return
	}
	c.thumbs[id] = data
	c.thumbOrder = append(c.thumbOrder, id)
	c.thumbBytes += len(data)
	for c.thumbBytes > thumbBudget && len(c.thumbOrder) > 0 {
		oldest := c.thumbOrder[0]
		c.thumbOrder = c.thumbOrder[1:]
		c.thumbBytes -= len(c.thumbs[oldest])
		delete(c.thumbs, oldest)
	}
}
