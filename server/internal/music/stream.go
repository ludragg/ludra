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
	"time"

	"ludra/internal/failure"
	"ludra/internal/unfurl"
)

const (
	twitchPrefix       = "twitch:"
	kickPrefix         = "kick:"
	streamLimit        = 512 << 10
	streamTTL          = time.Minute
	streamRecheck      = 15 * time.Second
	streamMax          = 500
	streamFetchTimeout = 12 * time.Second
	twitchPublicClient = "kimne78kx3ncx6brgo4mv6wki5h1ko"
	browserAgent       = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36"
)

var (
	ErrOffline = failure.New(failure.NotFound, "channel is not live")

	twitchLogin = regexp.MustCompile(`^[a-z0-9_]{3,25}$`)
	kickSlug    = regexp.MustCompile(`^[a-z0-9_-]{3,25}$`)

	twitchReserved = map[string]bool{
		"directory": true, "videos": true, "settings": true, "subscriptions": true, "inventory": true,
		"wallet": true, "drops": true, "downloads": true, "jobs": true, "search": true, "turbo": true,
		"friends": true, "messages": true, "login": true, "signup": true, "prime": true, "store": true,
	}
	kickReserved = map[string]bool{
		"categories": true, "browse": true, "following": true, "search": true, "video": true, "clips": true,
		"dashboard": true, "terms-of-service": true, "privacy-policy": true, "community-guidelines": true,
	}
)

type cachedStream struct {
	info    TrackInfo
	thumb   string
	err     error
	expires time.Time
}

type twitchToken struct {
	value   string
	expires time.Time
}

func (c *Client) UseTwitch(clientID, secret string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.twitchID = strings.TrimSpace(clientID)
	c.twitchSecret = strings.TrimSpace(secret)
}

func IsStreamID(id string) bool {
	if login, ok := strings.CutPrefix(id, twitchPrefix); ok {
		return twitchLogin.MatchString(login)
	}
	if slug, ok := strings.CutPrefix(id, kickPrefix); ok {
		return kickSlug.MatchString(slug)
	}
	return false
}

func ExtractStream(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if !strings.Contains(trimmed, "://") {
		trimmed = "https://" + trimmed
	}
	target, err := url.Parse(trimmed)
	if err != nil {
		return ""
	}
	segment := strings.ToLower(strings.Trim(strings.SplitN(strings.TrimPrefix(target.Path, "/"), "/", 2)[0], " "))
	switch strings.ToLower(target.Hostname()) {
	case "twitch.tv", "www.twitch.tv", "m.twitch.tv":
		if twitchLogin.MatchString(segment) && !twitchReserved[segment] {
			return twitchPrefix + segment
		}
	case "kick.com", "www.kick.com":
		if kickSlug.MatchString(segment) && !kickReserved[segment] {
			return kickPrefix + segment
		}
	}
	return ""
}

func (c *Client) resolveStream(ctx context.Context, id string) (TrackInfo, error) {
	entry, err := c.stream(ctx, id)
	return entry.info, err
}

func (c *Client) stream(ctx context.Context, id string) (cachedStream, error) {
	if !IsStreamID(id) {
		return cachedStream{}, ErrInvalidID
	}
	c.mu.Lock()
	entry, ok := c.streams[id]
	c.mu.Unlock()
	if ok && time.Now().Before(entry.expires) {
		return entry, entry.err
	}
	if c.fetcher == nil {
		return cachedStream{}, ErrUnavailable
	}
	result := c.streamWork.DoChan(id, func() (any, error) {
		return c.fetchStream(context.WithoutCancel(ctx), id)
	})
	select {
	case done := <-result:
		fresh, _ := done.Val.(cachedStream)
		return fresh, done.Err
	case <-ctx.Done():
		return cachedStream{}, ErrUnavailable
	}
}

func (c *Client) KnownStream(id string) bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	entry, ok := c.streams[id]
	return ok && time.Now().Before(entry.expires)
}

func (c *Client) fetchStream(ctx context.Context, id string) (cachedStream, error) {
	ctx, cancel := context.WithTimeout(ctx, streamFetchTimeout)
	defer cancel()
	var fresh cachedStream
	if login, isTwitch := strings.CutPrefix(id, twitchPrefix); isTwitch {
		fresh.info, fresh.err = c.twitch(ctx, login)
		fresh.thumb = "https://static-cdn.jtvnw.net/previews-ttv/live_user_" + login + "-320x180.jpg"
	} else {
		fresh.info, fresh.thumb, fresh.err = c.kick(ctx, strings.TrimPrefix(id, kickPrefix))
	}
	fresh.info.VideoID = id
	fresh.info.Live = true
	if fresh.err != nil && !errors.Is(fresh.err, ErrOffline) && !errors.Is(fresh.err, ErrNotFound) {
		return cachedStream{}, fresh.err
	}
	fresh.expires = time.Now().Add(streamTTL)
	c.mu.Lock()
	if len(c.streams) >= streamMax {
		c.evictStreamsLocked()
	}
	c.streams[id] = fresh
	c.mu.Unlock()
	return fresh, fresh.err
}

func (c *Client) StreamOffline(ctx context.Context, id string) bool {
	c.mu.Lock()
	entry, ok := c.streams[id]
	if ok && time.Until(entry.expires) < streamTTL-streamRecheck {
		delete(c.streams, id)
	}
	c.mu.Unlock()
	_, err := c.stream(ctx, id)
	return errors.Is(err, ErrOffline) || errors.Is(err, ErrNotFound)
}

func (c *Client) streamThumbnail(ctx context.Context, id string) ([]byte, string, error) {
	entry, err := c.stream(ctx, id)
	if err != nil && !errors.Is(err, ErrOffline) {
		return nil, "", err
	}
	if entry.thumb == "" {
		return nil, "", ErrNotFound
	}
	body, err := c.fetcher.Download(ctx, entry.thumb, thumbLimit, "image/")
	if err != nil {
		return nil, "", ErrNotFound
	}
	return body, http.DetectContentType(body), nil
}

func (c *Client) twitch(ctx context.Context, login string) (TrackInfo, error) {
	info, err := c.twitchInfo(ctx, login)
	info.Unplayable = true
	return info, err
}

func (c *Client) twitchInfo(ctx context.Context, login string) (TrackInfo, error) {
	c.mu.Lock()
	official := c.twitchID != "" && c.twitchSecret != ""
	c.mu.Unlock()
	if official {
		info, err := c.twitchHelix(ctx, login)
		if err == nil || errors.Is(err, ErrOffline) {
			return info, err
		}
	}
	return c.twitchWeb(ctx, login)
}

func (c *Client) twitchToken(ctx context.Context) (string, error) {
	c.mu.Lock()
	token := c.twitchAccess
	clientID, secret := c.twitchID, c.twitchSecret
	c.mu.Unlock()
	if token.value != "" && time.Now().Before(token.expires) {
		return token.value, nil
	}
	form := url.Values{}
	form.Set("client_id", clientID)
	form.Set("client_secret", secret)
	form.Set("grant_type", "client_credentials")
	header := http.Header{}
	header.Set("Content-Type", "application/x-www-form-urlencoded")
	body, err := c.fetcher.Send(ctx, http.MethodPost, "https://id.twitch.tv/oauth2/token", header, []byte(form.Encode()), streamLimit)
	if err != nil {
		return "", err
	}
	var parsed struct {
		AccessToken string `json:"access_token"`
		ExpiresIn   int64  `json:"expires_in"`
	}
	if err := json.Unmarshal(body, &parsed); err != nil || parsed.AccessToken == "" {
		return "", errors.New("twitch token missing")
	}
	token = twitchToken{value: parsed.AccessToken, expires: time.Now().Add(time.Duration(parsed.ExpiresIn)*time.Second - time.Hour)}
	c.mu.Lock()
	c.twitchAccess = token
	c.mu.Unlock()
	return token.value, nil
}

func (c *Client) twitchHelix(ctx context.Context, login string) (TrackInfo, error) {
	token, err := c.twitchToken(ctx)
	if err != nil {
		return TrackInfo{}, err
	}
	c.mu.Lock()
	clientID := c.twitchID
	c.mu.Unlock()
	header := http.Header{}
	header.Set("Client-Id", clientID)
	header.Set("Authorization", "Bearer "+token)
	body, err := c.helix(ctx, header, "streams?user_login="+url.QueryEscape(login))
	if err != nil {
		return TrackInfo{}, err
	}
	var parsed struct {
		Data []struct {
			UserID   string `json:"user_id"`
			UserName string `json:"user_name"`
			Title    string `json:"title"`
			Type     string `json:"type"`
		} `json:"data"`
	}
	if err := json.Unmarshal(body, &parsed); err != nil {
		return TrackInfo{}, err
	}
	if len(parsed.Data) == 0 || parsed.Data[0].Type != "live" {
		return TrackInfo{Title: login, Author: login}, ErrOffline
	}
	stream := parsed.Data[0]
	body, err = c.helix(ctx, header, "channels?broadcaster_id="+url.QueryEscape(stream.UserID))
	if err != nil {
		return TrackInfo{}, err
	}
	var channel struct {
		Data []struct {
			Labels []string `json:"content_classification_labels"`
		} `json:"data"`
	}
	if err := json.Unmarshal(body, &channel); err != nil || len(channel.Data) == 0 {
		return TrackInfo{}, ErrUnavailable
	}
	info := TrackInfo{Title: streamTitle(stream.Title, stream.UserName), Author: cleanText(stream.UserName, 100)}
	return restrict(info, len(channel.Data[0].Labels) > 0), nil
}

func (c *Client) helix(ctx context.Context, header http.Header, path string) ([]byte, error) {
	body, err := c.fetcher.Send(ctx, http.MethodGet, "https://api.twitch.tv/helix/"+path, header, nil, streamLimit)
	var status *unfurl.StatusError
	if errors.As(err, &status) && status.Code == http.StatusUnauthorized {
		c.mu.Lock()
		c.twitchAccess = twitchToken{}
		c.mu.Unlock()
	}
	return body, err
}

func restrict(info TrackInfo, adult bool) TrackInfo {
	info.AgeRestricted = adult
	info.Unplayable = adult
	return info
}

func (c *Client) twitchWeb(ctx context.Context, login string) (TrackInfo, error) {
	payload, err := json.Marshal(map[string]any{
		"query":     "query($login:String!){user(login:$login){displayName broadcastSettings{title} stream{type contentClassificationLabels{id}}}}",
		"variables": map[string]string{"login": login},
	})
	if err != nil {
		return TrackInfo{}, err
	}
	header := http.Header{}
	header.Set("Client-Id", twitchPublicClient)
	header.Set("Content-Type", "application/json")
	body, err := c.fetcher.Send(ctx, http.MethodPost, "https://gql.twitch.tv/gql", header, payload, streamLimit)
	if err != nil {
		return TrackInfo{}, ErrUnavailable
	}
	var parsed struct {
		Data struct {
			User *struct {
				DisplayName       string `json:"displayName"`
				BroadcastSettings struct {
					Title string `json:"title"`
				} `json:"broadcastSettings"`
				Stream *struct {
					Type   string `json:"type"`
					Labels []struct {
						ID string `json:"id"`
					} `json:"contentClassificationLabels"`
				} `json:"stream"`
			} `json:"user"`
		} `json:"data"`
	}
	if err := json.Unmarshal(body, &parsed); err != nil {
		return TrackInfo{}, ErrUnavailable
	}
	user := parsed.Data.User
	if user == nil {
		return TrackInfo{}, ErrNotFound
	}
	info := TrackInfo{Title: streamTitle(user.BroadcastSettings.Title, user.DisplayName), Author: cleanText(user.DisplayName, 100)}
	if user.Stream == nil || user.Stream.Type != "live" {
		return info, ErrOffline
	}
	return restrict(info, len(user.Stream.Labels) > 0), nil
}

func (c *Client) kick(ctx context.Context, slug string) (TrackInfo, string, error) {
	header := http.Header{}
	header.Set("User-Agent", browserAgent)
	body, err := c.fetcher.Send(ctx, http.MethodGet, "https://kick.com/api/v2/channels/"+url.PathEscape(slug), header, nil, streamLimit)
	if err != nil {
		var status *unfurl.StatusError
		if errors.As(err, &status) && status.Code == http.StatusNotFound {
			return TrackInfo{}, "", ErrNotFound
		}
		return TrackInfo{}, "", ErrUnavailable
	}
	var parsed struct {
		ID   int64 `json:"id"`
		User struct {
			Username   string `json:"username"`
			ProfilePic string `json:"profile_pic"`
		} `json:"user"`
		Livestream *struct {
			IsLive    bool   `json:"is_live"`
			Title     string `json:"session_title"`
			Thumbnail *struct {
				URL string `json:"url"`
			} `json:"thumbnail"`
		} `json:"livestream"`
	}
	if err := json.Unmarshal(body, &parsed); err != nil {
		return TrackInfo{}, "", ErrUnavailable
	}
	name := parsed.User.Username
	if name == "" {
		name = slug
	}
	thumb := parsed.User.ProfilePic
	live := parsed.Livestream
	if live == nil || !live.IsLive {
		return TrackInfo{Title: name, Author: cleanText(name, 100)}, thumb, ErrOffline
	}
	if live.Thumbnail != nil && live.Thumbnail.URL != "" {
		thumb = live.Thumbnail.URL
	} else if parsed.ID > 0 {
		thumb = "https://web.kick.com/api/v1/channels/" + strconv.FormatInt(parsed.ID, 10) + "/thumbnail.jpeg?height=360"
	}
	return TrackInfo{Title: streamTitle(live.Title, name), Author: cleanText(name, 100)}, thumb, nil
}

func streamTitle(title, fallback string) string {
	if cleaned := cleanText(title, 200); cleaned != "" {
		return cleaned
	}
	return cleanText(fallback, 200)
}

func (c *Client) evictStreamsLocked() {
	now := time.Now()
	oldest, at := "", time.Time{}
	for id, entry := range c.streams {
		if now.After(entry.expires) {
			delete(c.streams, id)
			continue
		}
		if oldest == "" || entry.expires.Before(at) {
			oldest, at = id, entry.expires
		}
	}
	if len(c.streams) >= streamMax {
		delete(c.streams, oldest)
	}
}
