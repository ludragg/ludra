package music

import (
	"context"
	"encoding/json"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"
)

const (
	MaxPlaylist      = 100
	apiPage          = 50
	maxPlaylistPages = 3
	playlistTTL      = 10 * time.Minute
	playlistCacheMax = 200
	webNextURL       = "https://www.youtube.com/youtubei/v1/next?prettyPrint=false"
	webNextLimit     = 8 << 20
)

var playlistID = regexp.MustCompile(`^[A-Za-z0-9_-]{2,64}$`)

type PlaylistLink struct {
	ListID  string
	VideoID string
}

func (p PlaylistLink) radio() bool {
	return strings.HasPrefix(p.ListID, "RD")
}

func (p PlaylistLink) key() string {
	if p.radio() {
		return p.ListID + " " + p.VideoID
	}
	return p.ListID
}

type cachedPlaylist struct {
	tracks  []TrackInfo
	expires time.Time
}

func ExtractPlaylist(raw string) (PlaylistLink, bool) {
	target := youtubeURL(raw)
	if target == nil {
		return PlaylistLink{}, false
	}
	list := target.Query().Get("list")
	if !playlistID.MatchString(list) {
		return PlaylistLink{}, false
	}
	link := PlaylistLink{ListID: list, VideoID: ExtractVideoID(raw)}
	if seed, ok := strings.CutPrefix(list, "RD"); ok && link.VideoID == "" && ValidVideoID(seed) {
		link.VideoID = seed
	}
	return link, true
}

func (c *Client) IsCachedPlaylist(link PlaylistLink, musicOnly bool) bool {
	_, ok := c.lookupPlaylist(playlistKey(link, musicOnly))
	return ok
}

func playlistKey(link PlaylistLink, musicOnly bool) string {
	if musicOnly {
		return link.key()
	}
	return "video:" + link.key()
}

func (c *Client) Playlist(ctx context.Context, link PlaylistLink, musicOnly bool) ([]TrackInfo, error) {
	key := playlistKey(link, musicOnly)
	if cached, ok := c.lookupPlaylist(key); ok {
		return cached, nil
	}
	if c.fetcher == nil {
		return nil, ErrUnavailable
	}

	var tracks []TrackInfo
	var err error
	if c.apiKey != "" && !link.radio() {
		tracks, err = c.playlistDataAPI(ctx, link.ListID, musicOnly)
	}
	if tracks == nil {
		tracks, err = c.playlistWeb(ctx, link)
	}
	if err != nil {
		return nil, ErrUnavailable
	}
	if len(tracks) == 0 {
		return nil, ErrNotFound
	}

	if ctx.Err() == nil {
		c.remember(tracks)
		c.storePlaylist(key, tracks)
	}
	return tracks, nil
}

func (c *Client) playlistDataAPI(ctx context.Context, listID string, musicOnly bool) ([]TrackInfo, error) {
	ids, err := c.playlistIDs(ctx, listID)
	if err != nil || len(ids) == 0 {
		return nil, err
	}
	tracks := make([]TrackInfo, 0, len(ids))
	for start := 0; start < len(ids); start += apiPage {
		chunk := ids[start:min(start+apiPage, len(ids))]
		details, err := c.fetchVideoDetails(ctx, chunk)
		if err != nil {
			return nil, err
		}
		for _, id := range chunk {
			if info, ok := details[id]; ok && !info.Unplayable {
				tracks = append(tracks, info)
			}
		}
	}
	if !musicOnly {
		return tracks, nil
	}
	return append([]TrackInfo{}, c.OnlyMusic(ctx, tracks)...), nil
}

func (c *Client) playlistIDs(ctx context.Context, listID string) ([]string, error) {
	var ids []string
	seen := make(map[string]bool)
	page := ""
	for pages := 0; len(ids) < MaxPlaylist && pages < maxPlaylistPages; pages++ {
		params := url.Values{}
		params.Set("key", c.apiKey)
		params.Set("part", "contentDetails")
		params.Set("maxResults", strconv.Itoa(apiPage))
		params.Set("playlistId", listID)
		if page != "" {
			params.Set("pageToken", page)
		}
		body, err := c.fetcher.Download(ctx, "https://www.googleapis.com/youtube/v3/playlistItems?"+params.Encode(), apiLimit, "application/json")
		if err != nil {
			if len(ids) > 0 {
				return ids, nil
			}
			return nil, err
		}
		var parsed struct {
			Next  string `json:"nextPageToken"`
			Items []struct {
				Content struct {
					VideoID string `json:"videoId"`
				} `json:"contentDetails"`
			} `json:"items"`
		}
		if err := json.Unmarshal(body, &parsed); err != nil {
			return nil, err
		}
		before := len(ids)
		for _, item := range parsed.Items {
			id := item.Content.VideoID
			if ValidVideoID(id) && !seen[id] && len(ids) < MaxPlaylist {
				seen[id] = true
				ids = append(ids, id)
			}
		}
		if parsed.Next == "" || len(ids) == before {
			break
		}
		page = parsed.Next
	}
	return ids, nil
}

func (c *Client) playlistWeb(ctx context.Context, link PlaylistLink) ([]TrackInfo, error) {
	request := map[string]any{
		"context": map[string]any{
			"client": map[string]string{"clientName": "WEB", "clientVersion": webClientVersion, "hl": "pt", "gl": "BR"},
		},
		"playlistId": link.ListID,
	}
	if link.radio() && link.VideoID != "" {
		request["videoId"] = link.VideoID
	}
	payload, err := json.Marshal(request)
	if err != nil {
		return nil, err
	}
	body, err := c.youtubei(ctx, webNextURL, payload, webNextLimit)
	if err != nil {
		return nil, err
	}
	return parseWebPlaylist(body)
}

func parseWebPlaylist(body []byte) ([]TrackInfo, error) {
	var parsed struct {
		Contents struct {
			Columns *struct {
				Side struct {
					Panel struct {
						Items []struct {
							Video *struct {
								VideoID string  `json:"videoId"`
								Title   webText `json:"title"`
								Owner   webText `json:"shortBylineText"`
								Length  webText `json:"lengthText"`
							} `json:"playlistPanelVideoRenderer"`
						} `json:"contents"`
					} `json:"playlist"`
				} `json:"playlist"`
			} `json:"twoColumnWatchNextResults"`
		} `json:"contents"`
	}
	if err := json.Unmarshal(body, &parsed); err != nil {
		return nil, err
	}
	if parsed.Contents.Columns == nil {
		return nil, errWebFormat
	}
	var tracks []TrackInfo
	seen := make(map[string]bool)
	for _, item := range parsed.Contents.Columns.Side.Panel.Items {
		video := item.Video
		if video == nil || !ValidVideoID(video.VideoID) || seen[video.VideoID] {
			continue
		}
		duration := parseClockDuration(video.Length.String())
		if duration == 0 {
			continue
		}
		seen[video.VideoID] = true
		tracks = append(tracks, TrackInfo{
			VideoID:         video.VideoID,
			Title:           cleanText(video.Title.String(), 140),
			Author:          cleanText(video.Owner.String(), 80),
			DurationSeconds: duration,
		})
		if len(tracks) == MaxPlaylist {
			break
		}
	}
	return tracks, nil
}

func (c *Client) lookupPlaylist(key string) ([]TrackInfo, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	entry, ok := c.playlists[key]
	if !ok || time.Now().After(entry.expires) {
		return nil, false
	}
	return entry.tracks, true
}

func (c *Client) storePlaylist(key string, tracks []TrackInfo) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if len(c.playlists) >= playlistCacheMax {
		for stale := range c.playlists {
			delete(c.playlists, stale)
			break
		}
	}
	c.playlists[key] = cachedPlaylist{tracks: tracks, expires: time.Now().Add(playlistTTL)}
}
