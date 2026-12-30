package music

import (
	"context"
	"encoding/json"
	"errors"
	"net/url"
	"regexp"
	"strings"
	"sync"
	"time"
)

const (
	spotifyEmbedLimit = 4 << 20
	maxSpotify        = 100
	spotifyWorkers    = 16
	spotifyMatchTTL   = 24 * time.Hour
	spotifyMissTTL    = 10 * time.Minute
	spotifyMatchMax   = 4000
	spotifyCandidates = 5
	spotifySlack      = 15
)

var (
	spotifyID    = regexp.MustCompile(`^[A-Za-z0-9]{22}$`)
	spotifyData  = regexp.MustCompile(`(?s)<script id="__NEXT_DATA__" type="application/json">(.*?)</script>`)
	spotifyKind  = map[string]bool{"track": true, "album": true, "playlist": true}
	spotifyAvoid = []string{"tradução", "traducao", "legendado", "cover", "karaoke", "karaokê", "reaction", "react", "8d audio", "sped up", "slowed", "nightcore", "instrumental"}
)

type SpotifyLink struct {
	Kind string
	ID   string
}

func (l SpotifyLink) List() bool {
	return l.Kind != "track"
}

func (l SpotifyLink) key() string {
	return "spotify:" + l.Kind + ":" + l.ID
}

type spotifyTrack struct {
	uri      string
	title    string
	artists  string
	duration int
}

type spotifyMatch struct {
	info    TrackInfo
	found   bool
	expires time.Time
}

func ExtractSpotify(raw string) (SpotifyLink, bool) {
	raw = strings.TrimSpace(raw)
	if rest, ok := strings.CutPrefix(raw, "spotify:"); ok {
		kind, id, _ := strings.Cut(rest, ":")
		return spotifyLink(kind, id)
	}
	if !strings.Contains(raw, "://") {
		raw = "https://" + raw
	}
	target, err := url.Parse(raw)
	if err != nil || (target.Scheme != "https" && target.Scheme != "http") || strings.ToLower(target.Hostname()) != "open.spotify.com" {
		return SpotifyLink{}, false
	}
	parts := strings.Split(strings.Trim(target.Path, "/"), "/")
	if len(parts) > 0 && strings.HasPrefix(parts[0], "intl-") {
		parts = parts[1:]
	}
	if len(parts) > 0 && parts[0] == "embed" {
		parts = parts[1:]
	}
	if len(parts) < 2 {
		return SpotifyLink{}, false
	}
	return spotifyLink(parts[0], parts[1])
}

func spotifyLink(kind, id string) (SpotifyLink, bool) {
	if !spotifyKind[kind] || !spotifyID.MatchString(id) {
		return SpotifyLink{}, false
	}
	return SpotifyLink{Kind: kind, ID: id}, true
}

func (c *Client) IsCachedSpotify(link SpotifyLink) bool {
	_, ok := c.lookupPlaylist(link.key())
	return ok
}

func (c *Client) Spotify(ctx context.Context, link SpotifyLink) ([]TrackInfo, error) {
	if cached, ok := c.lookupPlaylist(link.key()); ok {
		return cached, nil
	}
	if c.fetcher == nil {
		return nil, ErrUnavailable
	}
	tracks, err := c.spotifyTracks(ctx, link)
	if err != nil {
		return nil, err
	}
	matched := c.matchSpotify(ctx, tracks, len(tracks) == 1)
	if len(matched) == 0 {
		if ctx.Err() != nil {
			return nil, ErrUnavailable
		}
		return nil, ErrNotFound
	}
	c.remember(matched)
	c.storePlaylist(link.key(), matched)
	return matched, nil
}

func (c *Client) spotifyTracks(ctx context.Context, link SpotifyLink) ([]spotifyTrack, error) {
	body, err := c.fetcher.Download(ctx, "https://open.spotify.com/embed/"+link.Kind+"/"+link.ID, spotifyEmbedLimit, "text/html")
	if err != nil {
		return nil, ErrNotFound
	}
	found := spotifyData.FindSubmatch(body)
	if found == nil {
		return nil, ErrUnavailable
	}
	var parsed struct {
		Props struct {
			PageProps struct {
				State struct {
					Data struct {
						Entity struct {
							URI      string `json:"uri"`
							Name     string `json:"name"`
							Duration int    `json:"duration"`
							Artists  []struct {
								Name string `json:"name"`
							} `json:"artists"`
							TrackList []struct {
								URI        string `json:"uri"`
								Title      string `json:"title"`
								Subtitle   string `json:"subtitle"`
								Duration   int    `json:"duration"`
								IsPlayable bool   `json:"isPlayable"`
								EntityType string `json:"entityType"`
							} `json:"trackList"`
						} `json:"entity"`
					} `json:"data"`
				} `json:"state"`
			} `json:"pageProps"`
		} `json:"props"`
	}
	if err := json.Unmarshal(found[1], &parsed); err != nil {
		return nil, ErrUnavailable
	}
	entity := parsed.Props.PageProps.State.Data.Entity
	var tracks []spotifyTrack
	if link.Kind == "track" {
		names := make([]string, 0, len(entity.Artists))
		for _, artist := range entity.Artists {
			names = append(names, artist.Name)
		}
		tracks = append(tracks, spotifyTrack{uri: entity.URI, title: entity.Name, artists: strings.Join(names, ", "), duration: entity.Duration / 1000})
	}
	for _, item := range entity.TrackList {
		if item.EntityType != "" && item.EntityType != "track" {
			continue
		}
		tracks = append(tracks, spotifyTrack{uri: item.URI, title: item.Title, artists: item.Subtitle, duration: item.Duration / 1000})
		if len(tracks) == maxSpotify {
			break
		}
	}
	var named []spotifyTrack
	for _, track := range tracks {
		track.title = cleanText(track.title, 200)
		track.artists = cleanText(strings.ReplaceAll(track.artists, "\u00a0", " "), 200)
		if track.title != "" && track.uri != "" {
			named = append(named, track)
		}
	}
	if len(named) == 0 {
		return nil, ErrNotFound
	}
	return named, nil
}

func (c *Client) matchSpotify(ctx context.Context, tracks []spotifyTrack, fallback bool) []TrackInfo {
	results := make([]TrackInfo, len(tracks))
	found := make([]bool, len(tracks))
	slots := make(chan struct{}, spotifyWorkers)
	var group sync.WaitGroup
	for i, track := range tracks {
		if match, ok := c.lookupSpotifyMatch(track.uri); ok {
			results[i], found[i] = match.info, match.found
			continue
		}
		group.Add(1)
		go func() {
			defer group.Done()
			select {
			case slots <- struct{}{}:
			case <-ctx.Done():
				return
			}
			defer func() { <-slots }()
			info, ok, err := c.matchSpotifyTrack(ctx, track, fallback)
			if err != nil {
				if ctx.Err() == nil {
					c.storeSpotifyMiss(track.uri)
				}
				return
			}
			results[i], found[i] = info, ok
			c.storeSpotifyMatch(track.uri, info, ok)
		}()
	}
	group.Wait()
	matched := make([]TrackInfo, 0, len(tracks))
	for i := range tracks {
		if found[i] {
			matched = append(matched, results[i])
		}
	}
	return matched
}

func (c *Client) matchSpotifyTrack(ctx context.Context, track spotifyTrack, fallback bool) (TrackInfo, bool, error) {
	query := track.title
	if artist, _, _ := strings.Cut(track.artists, ","); strings.TrimSpace(artist) != "" {
		query = strings.TrimSpace(artist) + " - " + track.title
	}
	candidates, err := c.searchWeb(ctx, query)
	if err != nil && fallback && c.apiKey != "" && !errors.Is(err, context.Canceled) && ctx.Err() == nil {
		candidates, err = c.searchDataAPI(ctx, query)
	}
	if err != nil {
		return TrackInfo{}, false, err
	}
	artist := strings.ToLower(strings.TrimSpace(strings.SplitN(track.artists, ",", 2)[0]))
	title := strings.ToLower(track.title)
	best, bestScore := -1, 0
	for i := range candidates {
		if i == spotifyCandidates {
			break
		}
		candidate := candidates[i]
		if candidate.Live || candidate.Unplayable {
			continue
		}
		score := i
		if track.duration > 0 && candidate.DurationSeconds > 0 {
			gap := int(candidate.DurationSeconds) - track.duration
			if gap < 0 {
				gap = -gap
			}
			if gap > spotifySlack {
				score += 20
			} else {
				score += gap / 3
			}
		}
		if artist != "" && !strings.Contains(strings.ToLower(candidate.Author), artist) {
			score += 8
		}
		lowered := strings.ToLower(candidate.Title)
		for _, word := range spotifyAvoid {
			if strings.Contains(lowered, word) && !strings.Contains(title, word) {
				score += 15
			}
		}
		if best < 0 || score < bestScore {
			best, bestScore = i, score
		}
	}
	if best >= 0 {
		return candidates[best], true, nil
	}
	return TrackInfo{}, false, nil
}

func (c *Client) lookupSpotifyMatch(uri string) (spotifyMatch, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	match, ok := c.spotifyMatches[uri]
	if !ok || time.Now().After(match.expires) {
		return spotifyMatch{}, false
	}
	return match, true
}

func (c *Client) storeSpotifyMatch(uri string, info TrackInfo, found bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if len(c.spotifyMatches) >= spotifyMatchMax {
		clear(c.spotifyMatches)
	}
	c.spotifyMatches[uri] = spotifyMatch{info: info, found: found, expires: time.Now().Add(spotifyMatchTTL)}
}

func (c *Client) storeSpotifyMiss(uri string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if len(c.spotifyMatches) >= spotifyMatchMax {
		clear(c.spotifyMatches)
	}
	c.spotifyMatches[uri] = spotifyMatch{expires: time.Now().Add(spotifyMissTTL)}
}
