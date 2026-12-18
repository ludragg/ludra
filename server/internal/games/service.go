package games

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"

	"ludra/internal/database"
	"ludra/internal/failure"
	"ludra/internal/steam"
)

const (
	defaultAPIURL       = "https://api.steampowered.com"
	defaultStoreURL     = "https://store.steampowered.com"
	defaultAssetsURL    = "https://shared.fastly.steamstatic.com/store_item_assets"
	defaultVideoURL     = "https://video.fastly.steamstatic.com/store_trailers"
	defaultWikidataURL  = "https://query.wikidata.org/sparql"
	userAgent           = "ludra-server"
	httpTimeout         = 8 * time.Second
	maxBrowseBody       = 512 << 10
	maxCoverBytes       = 2 << 20
	minCoverBytes       = 4096
	maxLikedGames       = 8
	maxFavoriteTags     = 3
	maxHiddenStatsGames = 16
	maxGameNameLen      = 80
	maxNoteLen          = 140
	maxSearchQuery      = 64
	maxSearchResults    = 24
	libraryCacheTTL     = 15 * time.Minute
	coverCacheTTL       = 24 * time.Hour
	coverMissTTL        = 10 * time.Minute
	maxCoverEntries     = 160
)

type LibraryStatus string

const (
	LibraryOK          LibraryStatus = "ok"
	LibraryNotLinked   LibraryStatus = "not_linked"
	LibraryPrivate     LibraryStatus = "private"
	LibraryUnavailable LibraryStatus = "unavailable"
)

var (
	ErrInvalidWall   = failure.New(failure.Invalid, "invalid game wall")
	ErrGameNotOwned  = failure.New(failure.Invalid, "game not found in steam library")
	ErrSteamRequired = failure.New(failure.Forbidden, "connect steam first")
	ErrCoverNotFound = errors.New("game cover not found")

	numericIDPattern = regexp.MustCompile(`^[1-9][0-9]{0,9}$`)
	assetFilePattern = regexp.MustCompile(`^[a-zA-Z0-9._/-]+$`)
	allowedTagSet    = map[string]struct{}{
		"better_than_you": {},
		"want_to_teach":   {},
		"rage_quit":       {},
		"competitive":     {},
		"casual":          {},
		"looking_for_duo": {},
		"always_in_call":  {},
		"tryhard":         {},
	}
	allowedStatsGameSet = map[string]struct{}{
		"730": {},
	}
)

type Entry struct {
	ID              string `json:"id"`
	Name            string `json:"name"`
	PlaytimeMinutes uint64 `json:"playtime_minutes,omitempty"`
}

type Favorite struct {
	ID   string
	Name string
	Note string
	Tags []string
}

type Wall struct {
	Favorite         *Favorite
	Liked            []Entry
	HiddenStatsGames []string
}

type LibraryFetcher interface {
	Available() bool
	OwnedLibrary(ctx context.Context, steamID string) (bool, []steam.OwnedGameEntry, error)
}

type Store interface {
	GetUserGameWall(ctx context.Context, userID string) (database.GetUserGameWallRow, error)
	SaveUserGameWall(ctx context.Context, arg database.SaveUserGameWallParams) error
	DeleteUserGameWall(ctx context.Context, userID string) error
	GetSteamOwnedGames(ctx context.Context, userID string) (database.GetSteamOwnedGamesRow, error)
	SaveSteamOwnedGames(ctx context.Context, arg database.SaveSteamOwnedGamesParams) error
}

type coverCacheEntry struct {
	data      []byte
	mime      string
	missing   bool
	expiresAt time.Time
}

type Service struct {
	store       Store
	library     LibraryFetcher
	http        *http.Client
	apiURL      string
	storeURL    string
	assetsURL   string
	videoURL    string
	wikidataURL string
	now         func() time.Time

	mu               sync.Mutex
	covers           map[string]coverCacheEntry
	details          map[string]detailsCacheEntry
	media            map[string]coverCacheEntry
	mediaPaths       map[string]mediaAssetPaths
	trailers         map[string]trailerManifestCacheEntry
	trailerSegs      map[string]trailerSegmentCacheEntry
	trailerSegBytes  int64
	trailerInflight  map[string]*inflightBytes
	manifestInflight map[string]*inflightManifest
}

func NewService(store Store, library LibraryFetcher) *Service {
	transport := &http.Transport{
		MaxIdleConns:          64,
		MaxIdleConnsPerHost:   16,
		IdleConnTimeout:       90 * time.Second,
		TLSHandshakeTimeout:   5 * time.Second,
		ExpectContinueTimeout: 1 * time.Second,
		ForceAttemptHTTP2:     true,
	}
	return &Service{
		store:       store,
		library:     library,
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
		covers:           make(map[string]coverCacheEntry),
		details:          make(map[string]detailsCacheEntry),
		media:            make(map[string]coverCacheEntry),
		mediaPaths:       make(map[string]mediaAssetPaths),
		trailers:         make(map[string]trailerManifestCacheEntry),
		trailerSegs:      make(map[string]trailerSegmentCacheEntry),
		trailerInflight:  make(map[string]*inflightBytes),
		manifestInflight: make(map[string]*inflightManifest),
	}
}

func (s *Service) Wall(ctx context.Context, userID string) (*Wall, error) {
	if s == nil || s.store == nil {
		return nil, nil
	}
	row, err := s.store.GetUserGameWall(ctx, userID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	wall := fromRow(row)
	if wall.Favorite == nil && len(wall.Liked) == 0 && len(wall.HiddenStatsGames) == 0 {
		return nil, nil
	}
	return &wall, nil
}

func (s *Service) SearchLibrary(ctx context.Context, userID, rawQuery string) (LibraryStatus, []Entry, error) {
	query, ok := cleanText(rawQuery, maxSearchQuery)
	if !ok {
		return LibraryOK, nil, ErrInvalidWall
	}

	status, owned, err := s.loadOwnedLibrary(ctx, userID)
	if err != nil || status != LibraryOK {
		return status, nil, err
	}

	lowerQuery := strings.ToLower(query)
	results := make([]Entry, 0, min(maxSearchResults, len(owned)))
	for _, entry := range owned {
		if lowerQuery != "" && !strings.Contains(strings.ToLower(entry.Name), lowerQuery) {
			continue
		}
		results = append(results, entry)
		if len(results) >= maxSearchResults {
			break
		}
	}
	return LibraryOK, results, nil
}

func (s *Service) Save(ctx context.Context, userID string, input Wall) error {
	status, owned, err := s.loadOwnedLibrary(ctx, userID)
	if err != nil {
		return err
	}
	if status == LibraryNotLinked {
		return ErrSteamRequired
	}

	clean, err := sanitizeWall(input)
	if err != nil {
		return err
	}
	if clean.Favorite == nil && len(clean.Liked) == 0 && len(clean.HiddenStatsGames) == 0 {
		return s.store.DeleteUserGameWall(ctx, userID)
	}
	if clean.Favorite != nil || len(clean.Liked) > 0 {
		if status != LibraryOK || len(owned) == 0 {
			return ErrGameNotOwned
		}

		ownedByID := make(map[string]Entry, len(owned))
		for _, item := range owned {
			ownedByID[item.ID] = item
		}

		if clean.Favorite != nil {
			canonical, ok := ownedByID[clean.Favorite.ID]
			if !ok {
				return ErrGameNotOwned
			}
			clean.Favorite.Name = canonical.Name
		}
		for i, item := range clean.Liked {
			canonical, ok := ownedByID[item.ID]
			if !ok {
				return ErrGameNotOwned
			}
			clean.Liked[i] = Entry{ID: canonical.ID, Name: canonical.Name}
		}
	}

	likedJSON := []byte("[]")
	if len(clean.Liked) > 0 {
		encoded, err := json.Marshal(clean.Liked)
		if err != nil {
			return err
		}
		likedJSON = encoded
	}

	hiddenStats := []string{}
	if len(clean.HiddenStatsGames) > 0 {
		hiddenStats = clean.HiddenStatsGames
	}

	params := database.SaveUserGameWallParams{
		UserID:           userID,
		FavoriteTags:     []string{},
		LikedGames:       likedJSON,
		HiddenStatsGames: hiddenStats,
	}
	if clean.Favorite != nil {
		params.FavoriteGameID = clean.Favorite.ID
		params.FavoriteGameName = clean.Favorite.Name
		params.FavoriteNote = clean.Favorite.Note
		if len(clean.Favorite.Tags) > 0 {
			params.FavoriteTags = clean.Favorite.Tags
		}
	}
	return s.store.SaveUserGameWall(ctx, params)
}

func (s *Service) Cover(ctx context.Context, gameID string) ([]byte, string, error) {
	if !numericIDPattern.MatchString(gameID) {
		return nil, "", ErrCoverNotFound
	}

	now := s.now()
	s.mu.Lock()
	if cached, found := s.covers[gameID]; found && now.Before(cached.expiresAt) {
		s.mu.Unlock()
		if cached.missing {
			return nil, "", ErrCoverNotFound
		}
		return cached.data, cached.mime, nil
	}
	s.mu.Unlock()

	data, mime, ok := s.fetchSteamCover(ctx, gameID)
	s.mu.Lock()
	if len(s.covers) >= maxCoverEntries {
		for k, v := range s.covers {
			if now.After(v.expiresAt) || len(s.covers) >= maxCoverEntries {
				delete(s.covers, k)
			}
		}
	}
	if !ok {
		s.covers[gameID] = coverCacheEntry{
			missing:   true,
			expiresAt: now.Add(coverMissTTL),
		}
		s.mu.Unlock()
		return nil, "", ErrCoverNotFound
	}
	s.covers[gameID] = coverCacheEntry{
		data:      data,
		mime:      mime,
		expiresAt: now.Add(coverCacheTTL),
	}
	s.mu.Unlock()
	return data, mime, nil
}

func (s *Service) loadOwnedLibrary(ctx context.Context, userID string) (LibraryStatus, []Entry, error) {
	row, err := s.store.GetSteamOwnedGames(ctx, userID)
	if errors.Is(err, pgx.ErrNoRows) {
		return LibraryNotLinked, nil, nil
	}
	if err != nil {
		return LibraryUnavailable, nil, err
	}

	cached := decodeOwnedGames(row.Games)
	hasCache := row.Status != nil && row.CheckedAt != nil
	fresh := hasCache && s.now().Sub(*row.CheckedAt) < libraryCacheTTL

	if fresh {
		if *row.Status == string(LibraryPrivate) {
			return LibraryPrivate, nil, nil
		}
		return LibraryOK, cached, nil
	}

	if s.library != nil && s.library.Available() {
		visible, remote, fetchErr := s.library.OwnedLibrary(ctx, row.SteamID)
		if fetchErr == nil {
			now := s.now()
			if !visible {
				_ = s.store.SaveSteamOwnedGames(ctx, database.SaveSteamOwnedGamesParams{
					UserID:    userID,
					Status:    string(LibraryPrivate),
					Games:     []byte("[]"),
					CheckedAt: now,
				})
				return LibraryPrivate, nil, nil
			}
			entries := make([]Entry, 0, len(remote))
			for _, item := range remote {
				if !numericIDPattern.MatchString(item.AppID) {
					continue
				}
				name := cleanGameName(item.Name)
				if name == "" {
					continue
				}
				entries = append(entries, Entry{
					ID:              item.AppID,
					Name:            name,
					PlaytimeMinutes: item.PlaytimeMinutes,
				})
			}
			encoded, _ := json.Marshal(entries)
			if len(encoded) == 0 {
				encoded = []byte("[]")
			}
			_ = s.store.SaveSteamOwnedGames(ctx, database.SaveSteamOwnedGamesParams{
				UserID:    userID,
				Status:    string(LibraryOK),
				Games:     encoded,
				CheckedAt: now,
			})
			return LibraryOK, entries, nil
		}
	}

	if hasCache {
		if *row.Status == string(LibraryPrivate) {
			return LibraryPrivate, nil, nil
		}
		return LibraryOK, cached, nil
	}
	return LibraryUnavailable, nil, nil
}

func (s *Service) fetchSteamCover(ctx context.Context, gameID string) ([]byte, string, bool) {
	var candidates []string
	if resolved := s.resolveBrowseCapsules(ctx, gameID); len(resolved) > 0 {
		for _, rel := range resolved {
			candidates = append(candidates, fmt.Sprintf("%s/%s", s.assetsURL, rel))
		}
	}
	candidates = append(
		candidates,
		fmt.Sprintf("%s/steam/apps/%s/library_600x900.jpg", s.assetsURL, gameID),
		fmt.Sprintf("%s/steam/apps/%s/header.jpg", s.assetsURL, gameID),
	)

	seen := make(map[string]struct{}, len(candidates))
	for _, target := range candidates {
		if _, dup := seen[target]; dup {
			continue
		}
		seen[target] = struct{}{}
		status, body, err := s.doGet(ctx, target, maxCoverBytes)
		if err != nil || status != http.StatusOK || len(body) < minCoverBytes {
			continue
		}
		mime := http.DetectContentType(body)
		if mime != "image/jpeg" && mime != "image/png" && mime != "image/webp" {
			continue
		}
		return body, mime, true
	}
	return nil, "", false
}

func (s *Service) resolveBrowseCapsules(ctx context.Context, gameID string) []string {
	appID, err := strconv.ParseInt(gameID, 10, 64)
	if err != nil || appID <= 0 {
		return nil
	}
	input, err := json.Marshal(map[string]any{
		"ids":          []map[string]int64{{"appid": appID}},
		"context":      map[string]string{"language": "english", "country_code": "US"},
		"data_request": map[string]bool{"include_assets": true},
	})
	if err != nil {
		return nil
	}
	endpoint := s.apiURL + "/IStoreBrowseService/GetItems/v1/?input_json=" + url.QueryEscape(string(input))
	status, body, err := s.doGet(ctx, endpoint, maxBrowseBody)
	if err != nil || status != http.StatusOK {
		return nil
	}

	var payload struct {
		Response struct {
			StoreItems []struct {
				Assets struct {
					Format    string `json:"asset_url_format"`
					Capsule   string `json:"library_capsule"`
					Capsule2x string `json:"library_capsule_2x"`
					Main      string `json:"main_capsule"`
					Header    string `json:"header"`
				} `json:"assets"`
			} `json:"store_items"`
		} `json:"response"`
	}
	if err := json.Unmarshal(body, &payload); err != nil || len(payload.Response.StoreItems) == 0 {
		return nil
	}

	assets := payload.Response.StoreItems[0].Assets
	prefix := "steam/apps/" + gameID + "/"
	if !strings.HasPrefix(assets.Format, prefix) || !strings.Contains(assets.Format, "${FILENAME}") {
		return nil
	}
	baseFormat, _, _ := strings.Cut(assets.Format, "?")
	var out []string
	for _, file := range []string{assets.Capsule, assets.Capsule2x, assets.Main, assets.Header} {
		if file == "" || strings.Contains(file, "..") || strings.HasPrefix(file, "/") || !assetFilePattern.MatchString(file) {
			continue
		}
		resolved := strings.Replace(baseFormat, "${FILENAME}", file, 1)
		if !strings.HasPrefix(resolved, prefix) || strings.Contains(resolved, "..") || !assetFilePattern.MatchString(resolved) {
			continue
		}
		out = append(out, resolved)
	}
	return out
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

func sanitizeWall(input Wall) (Wall, error) {
	var clean Wall
	if input.Favorite != nil && strings.TrimSpace(input.Favorite.ID) != "" {
		id := strings.TrimSpace(input.Favorite.ID)
		if !numericIDPattern.MatchString(id) {
			return Wall{}, ErrInvalidWall
		}
		note, ok := cleanText(input.Favorite.Note, maxNoteLen)
		if !ok {
			return Wall{}, ErrInvalidWall
		}
		var tags []string
		for _, rawTag := range input.Favorite.Tags {
			tag := strings.TrimSpace(rawTag)
			if _, allowed := allowedTagSet[tag]; !allowed {
				return Wall{}, ErrInvalidWall
			}
			if slices.Contains(tags, tag) {
				continue
			}
			tags = append(tags, tag)
			if len(tags) > maxFavoriteTags {
				return Wall{}, ErrInvalidWall
			}
		}
		clean.Favorite = &Favorite{
			ID:   id,
			Name: strings.TrimSpace(input.Favorite.Name),
			Note: note,
			Tags: tags,
		}
	}

	if len(input.Liked) > maxLikedGames {
		return Wall{}, ErrInvalidWall
	}
	seen := make(map[string]struct{}, len(input.Liked))
	for _, entry := range input.Liked {
		id := strings.TrimSpace(entry.ID)
		if !numericIDPattern.MatchString(id) {
			return Wall{}, ErrInvalidWall
		}
		if _, dup := seen[id]; dup {
			continue
		}
		seen[id] = struct{}{}
		clean.Liked = append(clean.Liked, Entry{ID: id, Name: strings.TrimSpace(entry.Name)})
	}

	if len(input.HiddenStatsGames) > maxHiddenStatsGames {
		return Wall{}, ErrInvalidWall
	}
	seenHidden := make(map[string]struct{}, len(input.HiddenStatsGames))
	for _, rawID := range input.HiddenStatsGames {
		id := strings.TrimSpace(rawID)
		if _, allowed := allowedStatsGameSet[id]; !allowed {
			return Wall{}, ErrInvalidWall
		}
		if _, dup := seenHidden[id]; dup {
			continue
		}
		seenHidden[id] = struct{}{}
		clean.HiddenStatsGames = append(clean.HiddenStatsGames, id)
	}
	return clean, nil
}

func decodeOwnedGames(raw []byte) []Entry {
	if len(raw) == 0 {
		return nil
	}
	var list []Entry
	if err := json.Unmarshal(raw, &list); err != nil {
		return nil
	}
	out := make([]Entry, 0, len(list))
	for _, item := range list {
		if numericIDPattern.MatchString(item.ID) && item.Name != "" {
			out = append(out, item)
		}
	}
	return out
}

func fromRow(row database.GetUserGameWallRow) Wall {
	var wall Wall
	if numericIDPattern.MatchString(row.FavoriteGameID) && row.FavoriteGameName != "" {
		var tags []string
		for _, tag := range row.FavoriteTags {
			if _, ok := allowedTagSet[tag]; ok && !slices.Contains(tags, tag) && len(tags) < maxFavoriteTags {
				tags = append(tags, tag)
			}
		}
		wall.Favorite = &Favorite{
			ID:   row.FavoriteGameID,
			Name: row.FavoriteGameName,
			Note: row.FavoriteNote,
			Tags: tags,
		}
	}
	if len(row.LikedGames) > 0 {
		var liked []Entry
		if err := json.Unmarshal(row.LikedGames, &liked); err == nil {
			for _, item := range liked {
				if numericIDPattern.MatchString(item.ID) && item.Name != "" && len(wall.Liked) < maxLikedGames {
					wall.Liked = append(wall.Liked, Entry{ID: item.ID, Name: item.Name})
				}
			}
		}
	}
	for _, id := range row.HiddenStatsGames {
		if _, ok := allowedStatsGameSet[id]; ok && !slices.Contains(wall.HiddenStatsGames, id) && len(wall.HiddenStatsGames) < maxHiddenStatsGames {
			wall.HiddenStatsGames = append(wall.HiddenStatsGames, id)
		}
	}
	return wall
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
	if !ok {
		runes := []rune(strings.Join(strings.Fields(stripped), " "))
		if len(runes) > maxGameNameLen {
			return string(runes[:maxGameNameLen])
		}
		return ""
	}
	return cleaned
}
