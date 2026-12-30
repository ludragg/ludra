package games

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"ludra/internal/imaging"
)

const (
	defaultArt    = "default"
	artSide       = 256
	steamArt      = "steam"
	gridPrefix    = "grid-"
	maxGrids      = 24
	maxImageBytes = 4 << 20
	maxListBytes  = 1 << 20
	artTTL        = 6 * time.Hour
	artRetryTTL   = time.Minute
	maxArtGames   = 200
	maxPreviews   = 32 << 20
	maxRenders    = 8
	httpTimeout   = 8 * time.Second
	userAgent     = "ludra-server"
)

type artSource struct {
	id      string
	full    string
	preview string
	logo    string
}

type artEntry struct {
	sources []artSource
	expires time.Time
}

type artCatalog struct {
	gridKey  string
	gridURL  string
	steamURL string
	http     *http.Client
	renders  chan struct{}

	mu           sync.Mutex
	games        map[string]artEntry
	previews     map[string][]byte
	previewBytes int
}

func newArtCatalog(gridKey string) *artCatalog {
	return &artCatalog{
		gridKey:  strings.TrimSpace(gridKey),
		gridURL:  "https://www.steamgriddb.com/api/v2",
		steamURL: "https://shared.fastly.steamstatic.com/store_item_assets/steam/apps",
		http: &http.Client{
			Timeout: httpTimeout,
			CheckRedirect: func(*http.Request, []*http.Request) error {
				return http.ErrUseLastResponse
			},
		},
		renders:  make(chan struct{}, maxRenders),
		games:    make(map[string]artEntry),
		previews: make(map[string][]byte),
	}
}

func (c *artCatalog) list(ctx context.Context, appID string) []string {
	sources := c.sources(ctx, appID)
	ids := make([]string, len(sources))
	for i, source := range sources {
		ids[i] = source.id
	}
	return ids
}

func (c *artCatalog) image(ctx context.Context, appID, art string) ([]byte, string, error) {
	for _, source := range c.candidates(ctx, appID, art) {
		if data, err := c.render(ctx, source.full, source.logo); err == nil {
			return data, source.id, nil
		}
	}
	return nil, "", ErrNotFound
}

func (c *artCatalog) preview(ctx context.Context, appID, art string) ([]byte, error) {
	for _, source := range c.candidates(ctx, appID, art) {
		if data, err := c.cachedPreview(ctx, source); err == nil {
			return data, nil
		}
	}
	return nil, ErrNotFound
}

func (c *artCatalog) cachedPreview(ctx context.Context, source artSource) ([]byte, error) {
	c.mu.Lock()
	data, cached := c.previews[source.preview]
	c.mu.Unlock()
	if cached {
		return data, nil
	}

	data, err := c.render(ctx, source.preview, source.logo)
	if err != nil {
		return nil, err
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.previewBytes+len(data) > maxPreviews {
		clear(c.previews)
		c.previewBytes = 0
	}
	if _, stored := c.previews[source.preview]; !stored {
		c.previews[source.preview] = data
		c.previewBytes += len(data)
	}
	return data, nil
}

func (c *artCatalog) render(ctx context.Context, picture, logo string) ([]byte, error) {
	select {
	case c.renders <- struct{}{}:
		defer func() { <-c.renders }()
	case <-ctx.Done():
		return nil, ctx.Err()
	}
	data, err := c.download(ctx, picture)
	if err != nil {
		return nil, err
	}
	var ok bool
	if logo == "" {
		data, ok = imaging.Square(data, artSide)
	} else {
		mark, err := c.download(ctx, logo)
		if err != nil {
			return nil, err
		}
		data, ok = imaging.Poster(data, mark, artSide)
	}
	if !ok {
		return nil, ErrNotFound
	}
	return data, nil
}

func (c *artCatalog) candidates(ctx context.Context, appID, art string) []artSource {
	sources := c.sources(ctx, appID)
	if art == defaultArt {
		return sources
	}
	i := slices.IndexFunc(sources, func(source artSource) bool { return source.id == art })
	if i < 0 {
		return nil
	}
	return sources[i : i+1]
}

func (c *artCatalog) sources(ctx context.Context, appID string) []artSource {
	c.mu.Lock()
	cached, found := c.games[appID]
	c.mu.Unlock()
	if found && time.Now().Before(cached.expires) {
		return cached.sources
	}

	base := c.steamURL + "/" + appID + "/"
	sources := []artSource{{
		id:      steamArt,
		full:    base + "library_hero.jpg",
		preview: base + "library_hero.jpg",
		logo:    base + "logo.png",
	}}
	ttl := artTTL
	if c.gridKey != "" {
		grids, err := c.grids(ctx, appID)
		if err != nil {
			slog.Warn("steamgriddb art", "app", appID, "error", err)
			ttl = artRetryTTL
		}
		sources = append(sources, grids...)
	}
	if ctx.Err() != nil {
		return sources
	}

	c.mu.Lock()
	defer c.mu.Unlock()
	if len(c.games) >= maxArtGames {
		clear(c.games)
	}
	c.games[appID] = artEntry{sources: sources, expires: time.Now().Add(ttl)}
	return sources
}

func (c *artCatalog) grids(ctx context.Context, appID string) ([]artSource, error) {
	query := url.Values{
		"dimensions": {"512x512,1024x1024"},
		"types":      {"static"},
		"mimes":      {"image/png,image/jpeg"},
		"nsfw":       {"false"},
		"humor":      {"false"},
		"epilepsy":   {"false"},
	}
	body, err := c.get(ctx, c.gridURL+"/grids/steam/"+appID+"?"+query.Encode(), c.gridKey, maxListBytes)
	if errors.Is(err, ErrNotFound) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}

	var payload struct {
		Data []struct {
			ID    int64  `json:"id"`
			URL   string `json:"url"`
			Thumb string `json:"thumb"`
		} `json:"data"`
	}
	if err := json.Unmarshal(body, &payload); err != nil {
		return nil, err
	}

	sources := make([]artSource, 0, min(len(payload.Data), maxGrids))
	for _, grid := range payload.Data {
		if len(sources) == maxGrids {
			break
		}
		if fromGridCDN(grid.URL) && fromGridCDN(grid.Thumb) {
			sources = append(sources, artSource{id: gridPrefix + strconv.FormatInt(grid.ID, 10), full: grid.URL, preview: grid.Thumb})
		}
	}
	return sources, nil
}

func fromGridCDN(raw string) bool {
	parsed, err := url.Parse(raw)
	return err == nil && parsed.Scheme == "https" && strings.HasSuffix(parsed.Hostname(), ".steamgriddb.com") && parsed.Port() == ""
}

func (c *artCatalog) download(ctx context.Context, target string) ([]byte, error) {
	data, err := c.get(ctx, target, "", maxImageBytes)
	if err != nil {
		return nil, err
	}
	switch http.DetectContentType(data) {
	case "image/jpeg", "image/png", "image/webp":
		return data, nil
	}
	return nil, ErrNotFound
}

func (c *artCatalog) get(ctx context.Context, target, token string, limit int64) ([]byte, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, target, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", userAgent)
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	resp, err := c.http.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	if resp.StatusCode == http.StatusNotFound {
		return nil, ErrNotFound
	}
	if resp.StatusCode != http.StatusOK {
		return nil, errors.New("unexpected status")
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, limit+1))
	if err != nil {
		return nil, err
	}
	if int64(len(body)) > limit {
		return nil, errors.New("response too large")
	}
	return body, nil
}
