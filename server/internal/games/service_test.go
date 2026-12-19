package games

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"

	"ludra/internal/database"
	"ludra/internal/steam"
)

type stubStore struct {
	mu      sync.Mutex
	walls   map[string]database.GetUserGameWallRow
	library map[string]database.GetSteamOwnedGamesRow
}

func newStubStore() *stubStore {
	return &stubStore{
		walls:   make(map[string]database.GetUserGameWallRow),
		library: make(map[string]database.GetSteamOwnedGamesRow),
	}
}

func (s *stubStore) GetUserGameWall(_ context.Context, userID string) (database.GetUserGameWallRow, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	row, ok := s.walls[userID]
	if !ok {
		return database.GetUserGameWallRow{}, pgx.ErrNoRows
	}
	return row, nil
}

func (s *stubStore) SaveUserGameWall(_ context.Context, arg database.SaveUserGameWallParams) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.walls[arg.UserID] = database.GetUserGameWallRow{
		UserID:           arg.UserID,
		FavoriteGameID:   arg.FavoriteGameID,
		FavoriteGameName: arg.FavoriteGameName,
		FavoriteNote:     arg.FavoriteNote,
		FavoriteTags:     arg.FavoriteTags,
		LikedGames:       arg.LikedGames,
		HiddenStatsGames: arg.HiddenStatsGames,
	}
	return nil
}

func (s *stubStore) DeleteUserGameWall(_ context.Context, userID string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	delete(s.walls, userID)
	return nil
}

func (s *stubStore) GetSteamOwnedGames(_ context.Context, userID string) (database.GetSteamOwnedGamesRow, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	row, ok := s.library[userID]
	if !ok {
		return database.GetSteamOwnedGamesRow{}, pgx.ErrNoRows
	}
	return row, nil
}

func (s *stubStore) SaveSteamOwnedGames(_ context.Context, arg database.SaveSteamOwnedGamesParams) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	row := s.library[arg.UserID]
	status := arg.Status
	checked := arg.CheckedAt
	row.UserID = arg.UserID
	row.Status = &status
	row.Games = arg.Games
	row.CheckedAt = &checked
	s.library[arg.UserID] = row
	return nil
}

type stubLibrary struct {
	available bool
	visible   bool
	entries   []steam.OwnedGameEntry
	err       error
	calls     int
}

func (l *stubLibrary) Available() bool { return l.available }

func (l *stubLibrary) OwnedLibrary(context.Context, string) (bool, []steam.OwnedGameEntry, error) {
	l.calls++
	return l.visible, l.entries, l.err
}

func TestSearchLibraryRequiresSteamAndEnforcesPrivacy(t *testing.T) {
	store := newStubStore()
	lib := &stubLibrary{
		available: true,
		visible:   true,
		entries: []steam.OwnedGameEntry{
			{AppID: "730", Name: "Counter-Strike 2", PlaytimeMinutes: 50550},
			{AppID: "1144200", Name: "Ready or Not", PlaytimeMinutes: 7440},
		},
	}
	svc := NewService(store, lib)

	status, list, err := svc.SearchLibrary(context.Background(), "unlinked", "")
	if err != nil || status != LibraryNotLinked || len(list) != 0 {
		t.Fatalf("unlinked search = (%s, %v, %v), want not_linked", status, list, err)
	}

	store.library["u1"] = database.GetSteamOwnedGamesRow{UserID: "u1", SteamID: "76561198000000001"}
	status, list, err = svc.SearchLibrary(context.Background(), "u1", "ready")
	if err != nil || status != LibraryOK || len(list) != 1 || list[0].ID != "1144200" {
		t.Fatalf("filtered search = (%s, %+v, %v)", status, list, err)
	}
	if lib.calls != 1 {
		t.Fatalf("expected 1 steam fetch, got %d", lib.calls)
	}

	status, list, err = svc.SearchLibrary(context.Background(), "u1", "")
	if err != nil || status != LibraryOK || len(list) != 2 || lib.calls != 1 {
		t.Fatalf("expected cached library result, got (%s, len=%d, calls=%d, err=%v)", status, len(list), lib.calls, err)
	}

	lib.visible = false
	store.library["u2"] = database.GetSteamOwnedGamesRow{UserID: "u2", SteamID: "76561198000000002"}
	status, list, err = svc.SearchLibrary(context.Background(), "u2", "")
	if err != nil || status != LibraryPrivate || len(list) != 0 {
		t.Fatalf("private search = (%s, %v, %v), want private", status, list, err)
	}
}

func TestSaveEnforcesSteamOwnershipAndCanonicalNames(t *testing.T) {
	store := newStubStore()
	now := time.Now()
	statusOK := string(LibraryOK)
	ownedJSON, _ := json.Marshal([]Entry{
		{ID: "730", Name: "Counter-Strike 2", PlaytimeMinutes: 50550},
		{ID: "1144200", Name: "Ready or Not", PlaytimeMinutes: 7440},
	})
	store.library["u1"] = database.GetSteamOwnedGamesRow{
		UserID:    "u1",
		SteamID:   "76561198000000001",
		Status:    &statusOK,
		Games:     ownedJSON,
		CheckedAt: &now,
	}

	svc := NewService(store, nil)

	if err := svc.Save(context.Background(), "unlinked", Wall{
		Favorite: &Favorite{ID: "730", Name: "Counter-Strike 2"},
	}); !errors.Is(err, ErrSteamRequired) {
		t.Fatalf("expected ErrSteamRequired for unlinked user, got %v", err)
	}

	if err := svc.Save(context.Background(), "u1", Wall{
		Favorite: &Favorite{ID: "271590", Name: "Unowned Game"},
	}); !errors.Is(err, ErrGameNotOwned) {
		t.Fatalf("expected ErrGameNotOwned for unowned game, got %v", err)
	}

	if err := svc.Save(context.Background(), "u1", Wall{
		Favorite: &Favorite{ID: "minecraft", Name: "Minecraft"},
	}); !errors.Is(err, ErrInvalidWall) {
		t.Fatalf("expected ErrInvalidWall for non-steam id, got %v", err)
	}

	if err := svc.Save(context.Background(), "u1", Wall{
		Favorite: &Favorite{
			ID:   "730",
			Name: "Forged Name",
			Note: "  remember!   this isn't the killing house anymore!  ",
			Tags: []string{"better_than_you", "want_to_teach", "rage_quit"},
		},
		Liked: []Entry{{ID: "1144200", Name: "Forged Liked"}},
	}); err != nil {
		t.Fatalf("Save failed: %v", err)
	}

	wall, err := svc.Wall(context.Background(), "u1")
	if err != nil || wall == nil || wall.Favorite == nil {
		t.Fatalf("Wall failed: %+v err=%v", wall, err)
	}
	if wall.Favorite.Name != "Counter-Strike 2" {
		t.Fatalf("expected canonical Steam name, got %q", wall.Favorite.Name)
	}
	if len(wall.Liked) != 1 || wall.Liked[0].Name != "Ready or Not" {
		t.Fatalf("expected canonical liked game, got %+v", wall.Liked)
	}

	if err := svc.Save(context.Background(), "u1", Wall{
		Favorite: &Favorite{ID: "730", Name: "CS2", Note: "hi\u202ebad"},
	}); !errors.Is(err, ErrInvalidWall) {
		t.Fatalf("expected ErrInvalidWall for bidi control char, got %v", err)
	}

	if err := svc.Save(context.Background(), "u1", Wall{
		Favorite: &Favorite{ID: "730", Name: "CS2", Note: strings.Repeat("a", maxNoteLen+1)},
	}); !errors.Is(err, ErrInvalidWall) {
		t.Fatalf("expected ErrInvalidWall for long note, got %v", err)
	}

	if err := svc.Save(context.Background(), "u1", Wall{}); err != nil {
		t.Fatalf("clearing wall failed: %v", err)
	}
	cleared, err := svc.Wall(context.Background(), "u1")
	if err != nil || cleared != nil {
		t.Fatalf("expected nil after clear, got %+v err=%v", cleared, err)
	}
}

func TestCoverPrefersStoreBrowseHashedCapsuleOverBlankLegacy(t *testing.T) {
	blankLegacy := append([]byte{0xFF, 0xD8, 0xFF, 0xE0}, bytes.Repeat([]byte{0x00}, 1600)...)
	realCover := append([]byte{0xFF, 0xD8, 0xFF, 0xE0}, bytes.Repeat([]byte{0x42}, 6000)...)

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/IStoreBrowseService/GetItems/v1/":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"response": map[string]any{
					"store_items": []map[string]any{
						{
							"assets": map[string]string{
								"asset_url_format": "steam/apps/2807960/${FILENAME}?t=123",
								"library_capsule":  "5efba891/library_capsule.jpg",
							},
						},
					},
				},
			})
		case "/store_item_assets/steam/apps/2807960/5efba891/library_capsule.jpg":
			w.Header().Set("Content-Type", "image/jpeg")
			_, _ = w.Write(realCover)
		case "/store_item_assets/steam/apps/2807960/library_600x900.jpg":
			w.Header().Set("Content-Type", "image/jpeg")
			_, _ = w.Write(blankLegacy)
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()

	svc := NewService(newStubStore(), nil)
	svc.apiURL = server.URL
	svc.assetsURL = server.URL + "/store_item_assets"

	data, mime, err := svc.Cover(context.Background(), "2807960")
	if err != nil || mime != "image/jpeg" || len(data) != len(realCover) {
		t.Fatalf("expected hashed library_capsule cover (%dB), got mime=%q len=%d err=%v", len(realCover), mime, len(data), err)
	}
	if _, _, err := svc.Cover(context.Background(), "../bad"); !errors.Is(err, ErrCoverNotFound) {
		t.Fatalf("expected ErrCoverNotFound for invalid id, got %v", err)
	}
}

func TestSaveHiddenStatsGamesValidationAndPersistence(t *testing.T) {
	store := newStubStore()
	store.library["u1"] = database.GetSteamOwnedGamesRow{UserID: "u1", SteamID: "76561198000000001"}
	svc := NewService(store, &stubLibrary{available: true, visible: false})

	if err := svc.Save(context.Background(), "u1", Wall{HiddenStatsGames: []string{"unknown"}}); !errors.Is(err, ErrInvalidWall) {
		t.Fatalf("expected ErrInvalidWall for unsupported stats game, got %v", err)
	}

	if err := svc.Save(context.Background(), "u1", Wall{HiddenStatsGames: []string{"730", "730"}}); err != nil {
		t.Fatalf("saving hidden stats games failed: %v", err)
	}
	wall, err := svc.Wall(context.Background(), "u1")
	if err != nil || wall == nil || len(wall.HiddenStatsGames) != 1 || wall.HiddenStatsGames[0] != "730" {
		t.Fatalf("unexpected wall after saving hidden stats: %+v err=%v", wall, err)
	}

	if err := svc.Save(context.Background(), "u1", Wall{}); err != nil {
		t.Fatalf("clearing hidden stats failed: %v", err)
	}
	cleared, err := svc.Wall(context.Background(), "u1")
	if err != nil || cleared != nil {
		t.Fatalf("expected nil after clearing hidden stats, got %+v err=%v", cleared, err)
	}
}
