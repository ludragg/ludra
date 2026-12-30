package updates

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	manifestName  = "latest.json"
	changelogPath = "apps/desktop/src/changelog.json"
	pollEvery     = 30 * time.Second
	maxWait       = time.Hour
	maxBody       = 1 << 20
)

var ErrNoRelease = errors.New("no published release with an update manifest")

type Feed struct {
	repo      string
	client    *http.Client
	mu        sync.RWMutex
	body      []byte
	changelog []byte
	version   string
	asset     string
	tag       string
	etag      string
	wait      time.Duration
}

func NewFeed(repo string) *Feed {
	return &Feed{
		repo:   repo,
		client: &http.Client{Timeout: 10 * time.Second},
	}
}

func (f *Feed) Latest() ([]byte, error) {
	f.mu.RLock()
	defer f.mu.RUnlock()

	if f.body == nil {
		return nil, ErrNoRelease
	}
	return f.body, nil
}

func (f *Feed) Changelog() ([]byte, error) {
	f.mu.RLock()
	defer f.mu.RUnlock()

	if f.changelog == nil {
		return nil, ErrNoRelease
	}
	return f.changelog, nil
}

func (f *Feed) Run(ctx context.Context, released func(version string)) {
	timer := time.NewTimer(0)
	defer timer.Stop()

	for {
		select {
		case <-ctx.Done():
			return
		case <-timer.C:
		}

		previous := f.currentVersion()
		version, err := f.refresh(ctx)
		if err != nil && ctx.Err() == nil && !errors.Is(err, ErrNoRelease) {
			slog.Warn("update feed unavailable", "error", err)
		}
		if err == nil && previous != "" && version != previous {
			slog.Info("new release published", "version", version)
			released(version)
		}
		timer.Reset(f.nextWait())
	}
}

func (f *Feed) nextWait() time.Duration {
	f.mu.Lock()
	defer f.mu.Unlock()
	wait := f.wait
	f.wait = 0
	return max(wait, pollEvery)
}

func (f *Feed) pace(header http.Header) {
	if seconds, err := strconv.Atoi(header.Get("Retry-After")); err == nil && seconds > 0 {
		f.mu.Lock()
		f.wait = min(time.Duration(seconds)*time.Second, maxWait)
		f.mu.Unlock()
		return
	}
	remaining, err := strconv.Atoi(header.Get("X-RateLimit-Remaining"))
	if err != nil {
		return
	}
	reset, err := strconv.ParseInt(header.Get("X-RateLimit-Reset"), 10, 64)
	if err != nil {
		return
	}
	window := time.Until(time.Unix(reset, 0))
	if window <= 0 {
		return
	}
	wait := min(window/time.Duration(max(remaining, 1)), maxWait)
	f.mu.Lock()
	f.wait = wait
	f.mu.Unlock()
}

func (f *Feed) currentVersion() string {
	f.mu.RLock()
	defer f.mu.RUnlock()
	return f.version
}

type release struct {
	Draft  bool   `json:"draft"`
	Tag    string `json:"tag_name"`
	Assets []struct {
		Name string `json:"name"`
		URL  string `json:"browser_download_url"`
	} `json:"assets"`
}

func (f *Feed) refresh(ctx context.Context) (string, error) {
	f.mu.RLock()
	etag, current, version := f.etag, f.asset, f.version
	f.mu.RUnlock()

	listURL := fmt.Sprintf("https://api.github.com/repos/%s/releases?per_page=20", f.repo)
	body, newETag, err := f.get(ctx, listURL, "application/vnd.github+json", etag, f.pace)
	if err != nil {
		return "", err
	}
	if body == nil {
		f.keepChangelog(ctx)
		return version, nil
	}

	var releases []release
	if err := json.Unmarshal(body, &releases); err != nil {
		return "", err
	}

	asset, tag := newestManifest(releases)
	if asset == "" {
		return "", ErrNoRelease
	}
	if asset == current {
		f.setETag(newETag)
		f.keepChangelog(ctx)
		return version, nil
	}

	manifest, _, err := f.get(ctx, asset, "application/octet-stream", "", nil)
	if err != nil {
		return "", err
	}
	var parsed struct {
		Version string `json:"version"`
	}
	if err := json.Unmarshal(manifest, &parsed); err != nil || parsed.Version == "" {
		return "", fmt.Errorf("invalid update manifest in %s", asset)
	}
	if "v"+parsed.Version != tag {
		return "", fmt.Errorf("update manifest version %s does not match release %s", parsed.Version, tag)
	}
	if !newer(parsed.Version, version) {
		f.setETag(newETag)
		return version, nil
	}

	f.mu.Lock()
	f.body, f.version, f.asset, f.tag, f.etag, f.changelog = manifest, parsed.Version, asset, tag, newETag, nil
	f.mu.Unlock()
	f.keepChangelog(ctx)
	return parsed.Version, nil
}

func (f *Feed) keepChangelog(ctx context.Context) {
	f.mu.RLock()
	tag, missing := f.tag, f.changelog == nil
	f.mu.RUnlock()
	if !missing || tag == "" {
		return
	}

	url := fmt.Sprintf("https://raw.githubusercontent.com/%s/%s/%s", f.repo, tag, changelogPath)
	body, _, err := f.get(ctx, url, "application/json", "", nil)
	if err != nil {
		slog.Warn("release notes unavailable", "tag", tag, "error", err)
		return
	}
	var entries []json.RawMessage
	if err := json.Unmarshal(body, &entries); err != nil || len(entries) == 0 {
		slog.Warn("release notes unreadable", "tag", tag)
		return
	}

	f.mu.Lock()
	if f.tag == tag {
		f.changelog = body
	}
	f.mu.Unlock()
}

func (f *Feed) setETag(etag string) {
	f.mu.Lock()
	f.etag = etag
	f.mu.Unlock()
}

func newestManifest(releases []release) (string, string) {
	var best []int
	url, tag := "", ""
	for _, release := range releases {
		if release.Draft {
			continue
		}
		version, ok := parseVersion(strings.TrimPrefix(release.Tag, "v"))
		if !ok || (best != nil && compareVersions(version, best) <= 0) {
			continue
		}
		for _, asset := range release.Assets {
			if asset.Name == manifestName {
				best, url, tag = version, asset.URL, release.Tag
				break
			}
		}
	}
	return url, tag
}

func (f *Feed) get(ctx context.Context, url, accept, etag string, limits func(http.Header)) ([]byte, string, error) {
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, "", err
	}
	request.Header.Set("Accept", accept)
	request.Header.Set("User-Agent", "ludra-server")
	if etag != "" {
		request.Header.Set("If-None-Match", etag)
	}

	response, err := f.client.Do(request)
	if err != nil {
		return nil, "", err
	}
	defer response.Body.Close()
	if limits != nil {
		limits(response.Header)
	}

	switch response.StatusCode {
	case http.StatusNotModified:
		return nil, etag, nil
	case http.StatusOK:
		body, err := io.ReadAll(io.LimitReader(response.Body, maxBody))
		return body, response.Header.Get("ETag"), err
	default:
		return nil, "", fmt.Errorf("GET %s: %s", url, response.Status)
	}
}
