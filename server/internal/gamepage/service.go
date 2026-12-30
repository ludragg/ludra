package gamepage

import (
	"context"
	"errors"
	"io"
	"net/http"
	"regexp"
	"strings"
	"sync"
	"time"
	"unicode"
	"unicode/utf8"

	"ludra/internal/failure"
)

const (
	defaultAPIURL      = "https://api.steampowered.com"
	defaultStoreURL    = "https://store.steampowered.com"
	defaultAssetsURL   = "https://shared.fastly.steamstatic.com/store_item_assets"
	defaultVideoURL    = "https://video.fastly.steamstatic.com/store_trailers"
	defaultWikidataURL = "https://query.wikidata.org/sparql"
	userAgent          = "ludra-server"
	httpTimeout        = 8 * time.Second
	maxBrowseBody      = 512 << 10
	maxCoverBytes      = 2 << 20
	minCoverBytes      = 4096
	maxGameNameLen     = 80
	coverCacheTTL      = 24 * time.Hour
	coverMissTTL       = 10 * time.Minute
)

var (
	ErrInvalidGame = failure.New(failure.Invalid, "invalid game")

	numericIDPattern = regexp.MustCompile(`^[1-9][0-9]{0,9}$`)
	assetFilePattern = regexp.MustCompile(`^[a-zA-Z0-9._/-]+$`)
)

type Entry struct {
	ID   string
	Name string
}

type coverCacheEntry struct {
	data      []byte
	mime      string
	missing   bool
	expiresAt time.Time
}

type Service struct {
	http        *http.Client
	apiURL      string
	storeURL    string
	assetsURL   string
	videoURL    string
	wikidataURL string
	now         func() time.Time

	mu               sync.Mutex
	details          map[string]detailsCacheEntry
	media            map[string]coverCacheEntry
	mediaPaths       map[string]mediaAssetPaths
	trailers         map[string]trailerManifestCacheEntry
	trailerSegs      map[string]trailerSegmentCacheEntry
	trailerSegBytes  int64
	trailerInflight  map[string]*inflightBytes
	manifestInflight map[string]*inflightManifest
}

func NewService() *Service {
	transport := &http.Transport{
		MaxIdleConns:          64,
		MaxIdleConnsPerHost:   16,
		IdleConnTimeout:       90 * time.Second,
		TLSHandshakeTimeout:   5 * time.Second,
		ExpectContinueTimeout: 1 * time.Second,
		ForceAttemptHTTP2:     true,
	}
	return &Service{
		apiURL:      defaultAPIURL,
		storeURL:    defaultStoreURL,
		assetsURL:   defaultAssetsURL,
		videoURL:    defaultVideoURL,
		wikidataURL: defaultWikidataURL,
		now:         time.Now,
		http: &http.Client{
			Timeout:   httpTimeout,
			Transport: transport,
			CheckRedirect: func(*http.Request, []*http.Request) error {
				return http.ErrUseLastResponse
			},
		},
		details:          make(map[string]detailsCacheEntry),
		media:            make(map[string]coverCacheEntry),
		mediaPaths:       make(map[string]mediaAssetPaths),
		trailers:         make(map[string]trailerManifestCacheEntry),
		trailerSegs:      make(map[string]trailerSegmentCacheEntry),
		trailerInflight:  make(map[string]*inflightBytes),
		manifestInflight: make(map[string]*inflightManifest),
	}
}

func (s *Service) doGet(ctx context.Context, endpoint string, limit int64) (int, []byte, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return 0, nil, err
	}
	req.Header.Set("User-Agent", userAgent)
	resp, err := s.http.Do(req)
	if err != nil {
		return 0, nil, err
	}
	defer resp.Body.Close()

	body, err := io.ReadAll(io.LimitReader(resp.Body, limit+1))
	if err != nil {
		return resp.StatusCode, nil, err
	}
	if int64(len(body)) > limit {
		return resp.StatusCode, nil, errors.New("response too large")
	}
	return resp.StatusCode, body, nil
}

func cleanText(raw string, maxRunes int) (string, bool) {
	if strings.ContainsFunc(raw, func(r rune) bool {
		return (unicode.IsControl(r) && !unicode.IsSpace(r)) || unicode.Is(unicode.Bidi_Control, r)
	}) {
		return "", false
	}
	cleaned := strings.Join(strings.Fields(raw), " ")
	if utf8.RuneCountInString(cleaned) > maxRunes {
		return "", false
	}
	return cleaned, true
}

func cleanGameName(raw string) string {
	stripped := strings.NewReplacer("™", "", "®", "").Replace(raw)
	cleaned, ok := cleanText(stripped, maxGameNameLen)
	if ok {
		return cleaned
	}
	runes := []rune(strings.Join(strings.Fields(stripped), " "))
	if len(runes) <= maxGameNameLen {
		return ""
	}
	return string(runes[:maxGameNameLen])
}
