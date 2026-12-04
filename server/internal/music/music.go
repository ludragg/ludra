package music

import (
	"context"
	"encoding/json"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"ludra/internal/failure"
	"ludra/internal/unfurl"
)

const (
	maxQueryLength = 100
	maxResults     = 8
	searchCacheTTL = 24 * time.Hour
	searchCacheMax = 500
	knownTTL       = 6 * time.Hour
	knownMax       = 2000
	thumbBudget    = 16 << 20
	thumbLimit     = 512 << 10
	apiLimit       = 1 << 20
	htmlLimit      = 2 << 20
	oembedLimit    = 64 << 10
)

var (
	ErrUnavailable = failure.New(failure.Unavailable, "music search is unavailable")
	ErrInvalidID   = failure.New(failure.Invalid, "invalid video id")
	ErrNotFound    = failure.New(failure.NotFound, "track not found")

	isoDurationRegex = regexp.MustCompile(`^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$`)
	durationSecRegex = regexp.MustCompile(`"lengthSeconds":"(\d+)"`)
)

type TrackInfo struct {
	VideoID         string
	Title           string
	Author          string
	DurationSeconds uint32
	Unplayable      bool
}

type cachedSearch struct {
	results []TrackInfo
	expires time.Time
}

type cachedTrack struct {
	info    TrackInfo
	expires time.Time
}

type Client struct {
	apiKey  string
	fetcher *unfurl.Fetcher

	mu         sync.Mutex
	queries    map[string]cachedSearch
	known      map[string]cachedTrack
	thumbs     map[string][]byte
	thumbOrder []string
	thumbBytes int
}

func New(apiKey string, fetcher *unfurl.Fetcher) *Client {
	return &Client{
		apiKey:  strings.TrimSpace(apiKey),
		fetcher: fetcher,
		queries: make(map[string]cachedSearch),
		known:   make(map[string]cachedTrack),
		thumbs:  make(map[string][]byte),
	}
}

func ValidVideoID(id string) bool {
	return unfurl.ValidYouTubeVideoID(id)
}

func ExtractVideoID(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return ""
	}
	if ValidVideoID(trimmed) {
		return trimmed
	}
	if !strings.Contains(trimmed, "://") && (strings.HasPrefix(trimmed, "youtube.com/") || strings.HasPrefix(trimmed, "www.youtube.com/") || strings.HasPrefix(trimmed, "m.youtube.com/") || strings.HasPrefix(trimmed, "youtu.be/") || strings.HasPrefix(trimmed, "music.youtube.com/")) {
		trimmed = "https://" + trimmed
	}
	target, err := url.Parse(trimmed)
	if err != nil || target.Hostname() == "" {
		return ""
	}
	return unfurl.YouTubeVideoID(target)
}

func trimQuery(raw string) string {
	query := strings.TrimSpace(raw)
	if runes := []rune(query); len(runes) > maxQueryLength {
		query = strings.TrimSpace(string(runes[:maxQueryLength]))
	}
	return query
}

func (c *Client) IsCachedSearch(raw string) bool {
	query := trimQuery(raw)
	if query == "" {
		return false
	}
	_, ok := c.lookupSearch(normalizeQuery(query))
	return ok
}

func (c *Client) Search(ctx context.Context, raw string) ([]TrackInfo, error) {
	query := trimQuery(raw)
	if query == "" {
		return nil, nil
	}

	if id := ExtractVideoID(query); id != "" {
		info, err := c.Resolve(ctx, id)
		if err != nil {
			return nil, err
		}
		return []TrackInfo{info}, nil
	}

	key := normalizeQuery(query)
	if cached, ok := c.lookupSearch(key); ok {
		return cached, nil
	}

	var (
		results []TrackInfo
		err     error
	)
	if c.apiKey != "" {
		results, err = c.searchDataAPI(ctx, query)
	}
	if len(results) == 0 {
		fallback, fallbackErr := c.searchPublic(ctx, query)
		if fallbackErr == nil {
			results = fallback
			err = nil
		} else if err == nil {
			err = fallbackErr
		}
	}
	if err != nil {
		return nil, ErrUnavailable
	}

	c.storeSearch(key, results)
	c.remember(results)
	return results, nil
}

func (c *Client) Resolve(ctx context.Context, videoID string) (TrackInfo, error) {
	if !ValidVideoID(videoID) {
		return TrackInfo{}, ErrInvalidID
	}
	if info, ok := c.lookupKnown(videoID); ok {
		return info, nil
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
		}
	}

	info, err := c.resolveOEmbed(ctx, videoID)
	if err != nil {
		return TrackInfo{}, ErrNotFound
	}
	c.remember([]TrackInfo{info})
	return info, nil
}

func (c *Client) Thumbnail(ctx context.Context, videoID string) ([]byte, string, error) {
	if !ValidVideoID(videoID) {
		return nil, "", ErrInvalidID
	}
	c.mu.Lock()
	data, ok := c.thumbs[videoID]
	c.mu.Unlock()
	if ok {
		return data, "image/jpeg", nil
	}
	if c.fetcher == nil {
		return nil, "", ErrUnavailable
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
			Unplayable:      !item.Status.Embeddable || ageRestricted,
		}
	}
	return result, nil
}

func (c *Client) searchPublic(ctx context.Context, query string) ([]TrackInfo, error) {
	endpoint := "https://www.youtube.com/results?search_query=" + url.QueryEscape(query)
	body, err := c.fetcher.Download(ctx, endpoint, htmlLimit, "text/html")
	if err != nil {
		return nil, err
	}
	return parsePublicSearchHTML(string(body)), nil
}

func parsePublicSearchHTML(page string) []TrackInfo {
	rawJSON := extractInitialData(page)
	if rawJSON == "" {
		return nil
	}
	var root any
	if err := json.Unmarshal([]byte(rawJSON), &root); err != nil {
		return nil
	}

	var results []TrackInfo
	seen := make(map[string]bool)
	walkVideoRenderers(root, seen, &results)
	return results
}

func extractInitialData(page string) string {
	for _, marker := range []string{"var ytInitialData = ", "window[\"ytInitialData\"] = ", "ytInitialData = "} {
		idx := strings.Index(page, marker)
		if idx < 0 {
			continue
		}
		rest := page[idx+len(marker):]
		start := strings.IndexByte(rest, '{')
		if start < 0 {
			continue
		}
		if extracted := sliceJSONObject(rest[start:]); extracted != "" {
			return extracted
		}
	}
	return ""
}

func sliceJSONObject(text string) string {
	depth := 0
	inString := false
	escaped := false
	for i := 0; i < len(text); i++ {
		ch := text[i]
		if inString {
			if escaped {
				escaped = false
			} else if ch == '\\' {
				escaped = true
			} else if ch == '"' {
				inString = false
			}
			continue
		}
		switch ch {
		case '"':
			inString = true
		case '{':
			depth++
		case '}':
			depth--
			if depth == 0 {
				return text[:i+1]
			}
		}
	}
	return ""
}

func walkVideoRenderers(node any, seen map[string]bool, out *[]TrackInfo) {
	if len(*out) >= maxResults {
		return
	}
	switch value := node.(type) {
	case map[string]any:
		if renderer, ok := value["videoRenderer"].(map[string]any); ok {
			if info, ok := decodeRenderer(renderer); ok && !seen[info.VideoID] {
				seen[info.VideoID] = true
				*out = append(*out, info)
			}
			return
		}
		for _, child := range value {
			walkVideoRenderers(child, seen, out)
			if len(*out) >= maxResults {
				return
			}
		}
	case []any:
		for _, child := range value {
			walkVideoRenderers(child, seen, out)
			if len(*out) >= maxResults {
				return
			}
		}
	}
}

func decodeRenderer(renderer map[string]any) (TrackInfo, bool) {
	id, _ := renderer["videoId"].(string)
	if !ValidVideoID(id) {
		return TrackInfo{}, false
	}
	title := cleanText(readTextField(renderer["title"]), 140)
	if title == "" {
		return TrackInfo{}, false
	}
	author := cleanText(readTextField(renderer["ownerText"]), 80)
	if author == "" {
		author = cleanText(readTextField(renderer["longBylineText"]), 80)
	}
	durText := readTextField(renderer["lengthText"])
	if durText == "" {
		return TrackInfo{}, false
	}
	duration := parseClockDuration(durText)
	if duration == 0 {
		return TrackInfo{}, false
	}
	return TrackInfo{
		VideoID:         id,
		Title:           title,
		Author:          author,
		DurationSeconds: duration,
	}, true
}

func readTextField(field any) string {
	obj, ok := field.(map[string]any)
	if !ok {
		return ""
	}
	if simple, ok := obj["simpleText"].(string); ok {
		return simple
	}
	runs, ok := obj["runs"].([]any)
	if !ok {
		return ""
	}
	var b strings.Builder
	for _, entry := range runs {
		if m, ok := entry.(map[string]any); ok {
			if text, ok := m["text"].(string); ok {
				b.WriteString(text)
			}
		}
	}
	return b.String()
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
	duration := c.probeDuration(ctx, videoID)
	return TrackInfo{
		VideoID:         videoID,
		Title:           title,
		Author:          cleanText(data.Author, 80),
		DurationSeconds: duration,
	}, nil
}

func (c *Client) probeDuration(ctx context.Context, videoID string) uint32 {
	body, err := c.fetcher.Download(ctx, "https://www.youtube.com/watch?v="+videoID, htmlLimit, "text/html")
	if err != nil {
		return 0
	}
	match := durationSecRegex.FindSubmatch(body)
	if match == nil {
		return 0
	}
	seconds, err := strconv.ParseUint(string(match[1]), 10, 32)
	if err != nil {
		return 0
	}
	return uint32(seconds)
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

func parseClockDuration(raw string) uint32 {
	parts := strings.Split(strings.TrimSpace(raw), ":")
	if len(parts) < 2 || len(parts) > 3 {
		return 0
	}
	var total uint64
	for _, part := range parts {
		n, err := strconv.ParseUint(strings.TrimSpace(part), 10, 32)
		if err != nil {
			return 0
		}
		total = total*60 + n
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

func (c *Client) lookupKnown(id string) (TrackInfo, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	entry, ok := c.known[id]
	if !ok || time.Now().After(entry.expires) {
		return TrackInfo{}, false
	}
	return entry.info, true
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
