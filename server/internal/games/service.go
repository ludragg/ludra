package games

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/sync/errgroup"

	"ludra/internal/database"
	"ludra/internal/failure"
	"ludra/internal/steam"
)

const (
	MaxGames         = 3
	maxGameNameLen   = 80
	maxSearchQuery   = 64
	maxSearchResults = 24
	cacheTTL         = 15 * time.Minute
	hiddenTotal      = -1
	refreshTimeout   = 45 * time.Second
	saveTimeout      = 15 * time.Second
)

type LibraryStatus string

const (
	LibraryOK          LibraryStatus = "ok"
	LibraryNotLinked   LibraryStatus = "not_linked"
	LibraryPrivate     LibraryStatus = "private"
	LibraryUnavailable LibraryStatus = "unavailable"
)

var (
	ErrInvalidGames  = failure.New(failure.Invalid, "invalid game list")
	ErrGameNotOwned  = failure.New(failure.Invalid, "game not found in steam library")
	ErrSteamRequired = failure.New(failure.Forbidden, "connect steam first")
	ErrLibrary       = failure.New(failure.NotFound, "steam library not available")
	ErrImage         = failure.New(failure.Unavailable, "could not load the game image")
	ErrNotFound      = errors.New("game image not found")

	appIDPattern = regexp.MustCompile(`^[1-9][0-9]{0,9}$`)
)

type Entry struct {
	ID              string `json:"id"`
	Name            string `json:"name"`
	PlaytimeMinutes uint64 `json:"playtime_minutes,omitempty"`

	AchievementsDone   int  `json:"-"`
	AchievementsTotal  int  `json:"-"`
	AchievementsHidden bool `json:"-"`
}

type Game struct {
	ID                 string
	Name               string
	Art                string
	Image              string
	PlaytimeMinutes    uint64
	AchievementsDone   int
	AchievementsTotal  int
	AchievementsHidden bool
}

type Choice struct {
	ID  string
	Art string
}

type Steam interface {
	Available() bool
	OwnedLibrary(ctx context.Context, steamID string) (bool, []steam.OwnedGameEntry, error)
	Achievements(ctx context.Context, steamID, appID string) (int, int, error)
}

type Service struct {
	pool    *pgxpool.Pool
	queries *database.Queries
	steam   Steam
	art     *artCatalog

	mu         sync.Mutex
	refreshing map[string]bool
	progress   map[string]progress
}

func NewService(pool *pgxpool.Pool, client Steam, gridKey string) *Service {
	return &Service{
		pool:       pool,
		queries:    database.New(pool),
		steam:      client,
		art:        newArtCatalog(gridKey),
		refreshing: make(map[string]bool),
		progress:   make(map[string]progress),
	}
}

func (s *Service) Games(ctx context.Context, userID string) ([]Game, error) {
	rows, err := s.queries.ListProfileGames(ctx, userID)
	if err != nil || len(rows) == 0 {
		return nil, err
	}
	for _, row := range rows {
		if time.Since(row.CheckedAt) >= cacheTTL {
			go s.refresh(userID, slices.Clone(rows))
			break
		}
	}

	games := make([]Game, len(rows))
	for i, row := range rows {
		games[i] = Game{
			ID:                 row.AppID,
			Name:               row.Name,
			Art:                row.Art,
			Image:              row.ImageID,
			PlaytimeMinutes:    uint64(row.PlaytimeMinutes),
			AchievementsDone:   int(row.AchievementsDone),
			AchievementsTotal:  max(int(row.AchievementsTotal), 0),
			AchievementsHidden: row.AchievementsTotal == hiddenTotal,
		}
	}
	return games, nil
}

func (s *Service) SearchLibrary(ctx context.Context, userID, rawQuery string) (LibraryStatus, []Entry, error) {
	query, ok := cleanText(rawQuery, maxSearchQuery)
	if !ok {
		return LibraryOK, nil, ErrInvalidGames
	}
	status, owned, err := s.library(ctx, userID)
	if err != nil || status != LibraryOK {
		return status, nil, err
	}

	query = strings.ToLower(query)
	results := make([]Entry, 0, maxSearchResults)
	for _, entry := range owned {
		if !strings.Contains(strings.ToLower(entry.Name), query) {
			continue
		}
		results = append(results, entry)
		if len(results) == maxSearchResults {
			break
		}
	}
	s.fillAchievements(ctx, userID, results)
	return LibraryOK, results, nil
}

func (s *Service) Save(ctx context.Context, userID string, choices []Choice) error {
	if len(choices) > MaxGames {
		return ErrInvalidGames
	}
	if len(choices) == 0 {
		return s.queries.DeleteProfileGames(ctx, userID)
	}

	link, err := s.queries.GetSteamLink(ctx, userID)
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrSteamRequired
	}
	if err != nil {
		return err
	}
	remote, cancel := context.WithTimeout(ctx, saveTimeout)
	defer cancel()
	status, owned, err := s.library(remote, userID)
	if err != nil {
		return err
	}
	if status != LibraryOK {
		return ErrLibrary
	}
	ownedByID := make(map[string]Entry, len(owned))
	for _, entry := range owned {
		ownedByID[entry.ID] = entry
	}

	current, err := s.queries.ListProfileGames(ctx, userID)
	if err != nil {
		return err
	}
	saved := make(map[string]database.ListProfileGamesRow, len(current))
	for _, row := range current {
		saved[row.AppID] = row
	}

	now := time.Now()
	rows := make([]database.AddProfileGameParams, len(choices))
	seen := make(map[string]bool, len(choices))
	fetches, fetching := errgroup.WithContext(remote)
	for position, choice := range choices {
		entry, found := ownedByID[choice.ID]
		if !found {
			return ErrGameNotOwned
		}
		if seen[entry.ID] {
			return ErrInvalidGames
		}
		seen[entry.ID] = true

		row := &rows[position]
		*row = database.AddProfileGameParams{
			UserID:          userID,
			Position:        int16(position),
			AppID:           entry.ID,
			Name:            entry.Name,
			Art:             choice.Art,
			PlaytimeMinutes: int64(entry.PlaytimeMinutes),
			CheckedAt:       now,
		}
		previous, kept := saved[entry.ID]
		fetches.Go(func() error {
			return s.setImage(fetching, row, previous, kept)
		})
		fetches.Go(func() error {
			row.AchievementsDone, row.AchievementsTotal, _ = s.achievements(
				fetching, link.SteamID, entry.ID, previous.AchievementsDone, previous.AchievementsTotal,
			)
			return nil
		})
	}
	if err := fetches.Wait(); err != nil {
		return err
	}

	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		queries := s.queries.WithTx(tx)
		if err := queries.DeleteProfileGames(ctx, userID); err != nil {
			return err
		}
		for _, row := range rows {
			if err := queries.AddProfileGame(ctx, row); err != nil {
				return err
			}
		}
		return nil
	})
}

func (s *Service) setImage(
	ctx context.Context,
	row *database.AddProfileGameParams,
	previous database.ListProfileGamesRow,
	kept bool,
) error {
	if row.Art == "" {
		row.Art = defaultArt
	}

	if kept && previous.Art == row.Art && previous.ImageID != "" {
		image, err := s.queries.GetProfileGameData(ctx, database.GetProfileGameDataParams{UserID: row.UserID, AppID: row.AppID})
		if err != nil {
			return err
		}
		row.Image, row.ImageID = image, previous.ImageID
		return nil
	}
	image, art, err := s.art.image(ctx, row.AppID, row.Art)
	if err != nil {
		if row.Art == defaultArt {
			return nil
		}
		return ErrImage
	}
	row.Image, row.Art = image, art

	id := make([]byte, 16)
	if _, err := rand.Read(id); err != nil {
		return err
	}
	row.ImageID = hex.EncodeToString(id)
	return nil
}

func (s *Service) Art(ctx context.Context, appID string) []string {
	if !appIDPattern.MatchString(appID) {
		return nil
	}
	return s.art.list(ctx, appID)
}

func (s *Service) Preview(ctx context.Context, appID, art string) ([]byte, string, error) {
	if !appIDPattern.MatchString(appID) {
		return nil, "", ErrNotFound
	}
	data, err := s.art.preview(ctx, appID, art)
	if err != nil {
		return nil, "", ErrNotFound
	}
	return data, http.DetectContentType(data), nil
}

func (s *Service) Image(ctx context.Context, imageID string) ([]byte, error) {
	data, err := s.queries.GetGameImage(ctx, imageID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	return data, err
}

func (s *Service) refresh(userID string, rows []database.ListProfileGamesRow) {
	s.mu.Lock()
	busy := s.refreshing[userID]
	s.refreshing[userID] = true
	s.mu.Unlock()
	if busy {
		return
	}
	defer func() {
		s.mu.Lock()
		delete(s.refreshing, userID)
		s.mu.Unlock()
	}()

	ctx, cancel := context.WithTimeout(context.Background(), refreshTimeout)
	defer cancel()
	link, err := s.queries.GetSteamLink(ctx, userID)
	if err != nil {
		return
	}
	status, owned, err := s.library(ctx, userID)
	if err != nil {
		return
	}
	playtime := make(map[string]uint64, len(owned))
	for _, entry := range owned {
		playtime[entry.ID] = entry.PlaytimeMinutes
	}

	now := time.Now()
	for i := range rows {
		row := &rows[i]
		if status == LibraryPrivate {
			row.PlaytimeMinutes, row.AchievementsDone, row.AchievementsTotal = 0, 0, 0
		} else {
			if minutes, found := playtime[row.AppID]; found {
				row.PlaytimeMinutes = int64(minutes)
			}
			row.AchievementsDone, row.AchievementsTotal, _ = s.achievements(
				ctx, link.SteamID, row.AppID, row.AchievementsDone, row.AchievementsTotal,
			)
		}
		if err := s.queries.UpdateProfileGameStats(ctx, database.UpdateProfileGameStatsParams{
			UserID:            userID,
			AppID:             row.AppID,
			PlaytimeMinutes:   row.PlaytimeMinutes,
			AchievementsDone:  row.AchievementsDone,
			AchievementsTotal: row.AchievementsTotal,
			CheckedAt:         now,
		}); err != nil {
			slog.Warn("update profile game", "error", err)
		}
	}
}

func (s *Service) achievements(ctx context.Context, steamID, appID string, done, total int32) (int32, int32, bool) {
	freshDone, freshTotal, err := s.steam.Achievements(ctx, steamID, appID)
	if errors.Is(err, steam.ErrAchievementsPrivate) {
		return 0, hiddenTotal, true
	}
	if err != nil {
		slog.Warn("steam achievements", "app", appID, "error", err)
		return done, total, false
	}
	return int32(freshDone), int32(freshTotal), true
}

func (s *Service) library(ctx context.Context, userID string) (LibraryStatus, []Entry, error) {
	link, err := s.queries.GetSteamLink(ctx, userID)
	if errors.Is(err, pgx.ErrNoRows) {
		return LibraryNotLinked, nil, nil
	}
	if err != nil {
		return LibraryUnavailable, nil, err
	}

	cached, err := s.queries.GetSteamLibrary(ctx, userID)
	hasCache := err == nil
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return LibraryUnavailable, nil, err
	}
	fromCache := func() (LibraryStatus, []Entry, error) {
		if !cached.Visible {
			return LibraryPrivate, nil, nil
		}
		var entries []Entry
		if err := json.Unmarshal(cached.Games, &entries); err != nil {
			return LibraryUnavailable, nil, nil
		}
		return LibraryOK, entries, nil
	}
	if hasCache && time.Since(cached.CheckedAt) < cacheTTL {
		return fromCache()
	}

	if s.steam.Available() {
		visible, remote, err := s.steam.OwnedLibrary(ctx, link.SteamID)
		if err == nil {
			entries := make([]Entry, 0, len(remote))
			for _, item := range remote {
				name := cleanGameName(item.Name)
				if appIDPattern.MatchString(item.AppID) && name != "" {
					entries = append(entries, Entry{ID: item.AppID, Name: name, PlaytimeMinutes: item.PlaytimeMinutes})
				}
			}
			encoded, err := json.Marshal(entries)
			if err != nil {
				return LibraryUnavailable, nil, err
			}
			if err := s.queries.SaveSteamLibrary(ctx, database.SaveSteamLibraryParams{
				UserID:    userID,
				Visible:   visible,
				Games:     encoded,
				CheckedAt: time.Now(),
			}); err != nil {
				slog.Warn("save steam library", "error", err)
			}
			if !visible {
				return LibraryPrivate, nil, nil
			}
			return LibraryOK, entries, nil
		}
	}

	if hasCache {
		return fromCache()
	}
	return LibraryUnavailable, nil, nil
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
