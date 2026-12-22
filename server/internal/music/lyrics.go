package music

import (
	"cmp"
	"context"
	"encoding/json"
	"math"
	"net/url"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"
)

const (
	lyricsEndpoint = "https://lrclib.net/api/search?"
	lyricsLimit    = 2 << 20
	lyricsTimeout  = 8 * time.Second
	lyricsTTL      = 24 * time.Hour
	lyricsMissTTL  = time.Hour
	lyricsCacheMax = 500
	lyricsMaxLines = 500
	syncTolerance  = 4
	sureTolerance  = 2
	closeTolerance = 1.5
	sameStart      = 600
	sameStamp      = 100
	borrowedGap    = 60
)

var (
	lrcLine  = regexp.MustCompile(`^((?:\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\])+)(.*)$`)
	lrcStamp = regexp.MustCompile(`\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]`)
)

type LyricsLine struct {
	StartMs uint32
	Text    string
}

type Lyrics struct {
	Lines  []LyricsLine
	Synced bool
}

type cachedLyrics struct {
	lyrics  Lyrics
	expires time.Time
}

type lyricsEntry struct {
	ID           int     `json:"id"`
	TrackName    string  `json:"trackName"`
	ArtistName   string  `json:"artistName"`
	Duration     float64 `json:"duration"`
	PlainLyrics  string  `json:"plainLyrics"`
	SyncedLyrics string  `json:"syncedLyrics"`
}

func (c *Client) Lyrics(ctx context.Context, track TrackInfo) (Lyrics, error) {
	if cached, ok := c.lookupLyrics(track.VideoID); ok {
		return cached, nil
	}
	if c.fetcher == nil {
		return Lyrics{}, ErrUnavailable
	}
	found, err, _ := c.lyricsWork.Do(track.VideoID, func() (any, error) {
		return c.findLyrics(context.WithoutCancel(ctx), track)
	})
	if err != nil {
		return Lyrics{}, err
	}
	return found.(Lyrics), nil
}

func (c *Client) findLyrics(ctx context.Context, track TrackInfo) (Lyrics, error) {
	ctx, cancel := context.WithTimeout(ctx, lyricsTimeout)
	defer cancel()

	attempts := songNames(track.Title, track.Author)
	var (
		entries []lyricsEntry
		lyrics  Lyrics
		failure error
	)
	for _, query := range lyricsQueries(attempts) {
		found, err := c.searchLyrics(ctx, query)
		if err != nil {
			failure = err
			break
		}
		entries = append(entries, found...)
		if lyrics = pickLyrics(entries, attempts, track.DurationSeconds); lyrics.Synced {
			break
		}
	}
	if failure != nil {
		if len(lyrics.Lines) == 0 {
			return Lyrics{}, ErrUnavailable
		}
		return lyrics, nil
	}
	c.storeLyrics(track.VideoID, lyrics)
	return lyrics, nil
}

func (c *Client) searchLyrics(ctx context.Context, query url.Values) ([]lyricsEntry, error) {
	body, err := c.fetcher.Download(ctx, lyricsEndpoint+query.Encode(), lyricsLimit, "application/json")
	if err != nil {
		return nil, err
	}
	var entries []lyricsEntry
	if err := json.Unmarshal(body, &entries); err != nil {
		return nil, err
	}
	return entries, nil
}

func lyricsQueries(attempts []songName) []url.Values {
	main := attempts[0]
	queries := []url.Values{
		{"artist_name": {main.artist}, "track_name": {main.track}},
		{"q": {main.artist + " " + main.track}},
	}
	for _, other := range attempts[1:] {
		queries = append(queries, url.Values{"artist_name": {other.artist}, "track_name": {other.track}})
	}
	return append(queries, url.Values{"track_name": {main.track}})
}

type candidate struct {
	artist bool
	synced bool
	gap    float64
	lines  []LyricsLine
	entry  lyricsEntry
	votes  int
}

func pickLyrics(entries []lyricsEntry, attempts []songName, seconds uint32) Lyrics {
	var candidates []candidate
	seen := make(map[int]bool)
	for _, entry := range entries {
		if (entry.PlainLyrics == "" && entry.SyncedLyrics == "") || (entry.ID != 0 && seen[entry.ID]) {
			continue
		}
		seen[entry.ID] = true
		gap := math.Inf(1)
		if seconds > 0 && entry.Duration > 0 {
			gap = math.Abs(entry.Duration - float64(seconds))
		}
		title, artist := matches(entry, attempts)
		if !title || (!artist && gap > sureTolerance) {
			continue
		}
		lines := parseSynced(entry.SyncedLyrics)
		synced := len(lines) > 0 && gap <= syncTolerance
		candidates = append(candidates, candidate{entry: entry, artist: artist, gap: gap, synced: synced, lines: lines})
	}
	if len(candidates) == 0 {
		return Lyrics{}
	}
	for i := range candidates {
		if candidates[i].synced && borrowed(candidates[i], candidates) {
			candidates[i].synced = false
		}
	}
	countVotes(candidates)
	best := slices.MinFunc(candidates, func(a, b candidate) int {
		return cmp.Or(
			compareBool(a.synced, b.synced),
			compareBool(a.artist, b.artist),
			compareBool(a.gap <= closeTolerance, b.gap <= closeTolerance),
			compareBool(len(a.lines) > 0, len(b.lines) > 0),
			cmp.Compare(b.votes, a.votes),
			cmp.Compare(a.gap, b.gap),
		)
	})
	if len(best.lines) > 0 {
		return Lyrics{Lines: best.lines, Synced: best.synced}
	}
	return Lyrics{Lines: parsePlain(best.entry.PlainLyrics)}
}

func borrowed(target candidate, candidates []candidate) bool {
	return slices.ContainsFunc(candidates, func(other candidate) bool {
		return other.entry.Duration > 0 && target.entry.Duration-other.entry.Duration > borrowedGap &&
			slices.EqualFunc(target.lines, other.lines, func(a, b LyricsLine) bool {
				return max(a.StartMs, b.StartMs)-min(a.StartMs, b.StartMs) <= sameStamp
			})
	})
}

func countVotes(candidates []candidate) {
	for i := range candidates {
		start, ok := firstSung(candidates[i].lines)
		if !ok {
			continue
		}
		for _, other := range candidates {
			if at, found := firstSung(other.lines); found && max(at, start)-min(at, start) <= sameStart {
				candidates[i].votes++
			}
		}
	}
}

func firstSung(lines []LyricsLine) (uint32, bool) {
	for _, line := range lines {
		if line.Text != "" {
			return line.StartMs, true
		}
	}
	return 0, false
}

func compareBool(a, b bool) int {
	switch {
	case a == b:
		return 0
	case a:
		return -1
	default:
		return 1
	}
}

func parseSynced(raw string) []LyricsLine {
	var lines []LyricsLine
	for _, row := range strings.Split(raw, "\n") {
		parts := lrcLine.FindStringSubmatch(strings.TrimSpace(row))
		if parts == nil {
			continue
		}
		text := cleanText(parts[2], 200)
		for _, stamp := range lrcStamp.FindAllStringSubmatch(parts[1], -1) {
			minutes, _ := strconv.Atoi(stamp[1])
			seconds, _ := strconv.Atoi(stamp[2])
			fraction, _ := strconv.Atoi((stamp[3] + "000")[:3])
			lines = append(lines, LyricsLine{StartMs: uint32((minutes*60+seconds)*1000 + fraction), Text: text})
		}
	}
	slices.SortStableFunc(lines, func(a, b LyricsLine) int { return cmp.Compare(a.StartMs, b.StartMs) })
	return lines[:min(len(lines), lyricsMaxLines)]
}

func parsePlain(raw string) []LyricsLine {
	var lines []LyricsLine
	for _, row := range strings.Split(strings.TrimSpace(raw), "\n") {
		lines = append(lines, LyricsLine{Text: cleanText(row, 200)})
	}
	return lines[:min(len(lines), lyricsMaxLines)]
}

func (c *Client) lookupLyrics(videoID string) (Lyrics, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	entry, ok := c.lyrics[videoID]
	if !ok || time.Now().After(entry.expires) {
		return Lyrics{}, false
	}
	return entry.lyrics, true
}

func (c *Client) storeLyrics(videoID string, lyrics Lyrics) {
	ttl := lyricsTTL
	if len(lyrics.Lines) == 0 {
		ttl = lyricsMissTTL
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if len(c.lyrics) >= lyricsCacheMax {
		for stale := range c.lyrics {
			delete(c.lyrics, stale)
			break
		}
	}
	c.lyrics[videoID] = cachedLyrics{lyrics: lyrics, expires: time.Now().Add(ttl)}
}
