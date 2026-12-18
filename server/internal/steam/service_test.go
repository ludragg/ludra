package steam

import (
	"context"
	"errors"
	"net/http"
	"testing"
	"time"
)

func TestSteamIDAlreadyLinked(t *testing.T) {
	now := time.Date(2026, 6, 1, 12, 0, 0, 0, time.UTC)
	store := newMemStore()
	_, server := newFakeSteam(t)
	service := newTestService(t, server, store, &now)

	s1, err := service.Connect(context.Background(), "user-1")
	if err != nil {
		t.Fatalf("connect user-1: %v", err)
	}
	t1, rt1 := extractStateAndReturnTo(t, s1.Pending.AuthURL)
	q1 := validCallbackQuery(server.URL+"/openid/login", rt1, t1, "76561198000000001", now, "n1")
	if outcome := service.CompleteCallback(context.Background(), q1); outcome != CallbackLinked {
		t.Fatalf("user-1 outcome = %v, want CallbackLinked", outcome)
	}

	var gotUser string
	var gotState State
	service.Notify(func(userID string, state State) {
		gotUser = userID
		gotState = state
	})

	s2, err := service.Connect(context.Background(), "user-2")
	if err != nil {
		t.Fatalf("connect user-2: %v", err)
	}
	t2, rt2 := extractStateAndReturnTo(t, s2.Pending.AuthURL)
	q2 := validCallbackQuery(server.URL+"/openid/login", rt2, t2, "76561198000000001", now, "n2")
	if outcome := service.CompleteCallback(context.Background(), q2); outcome != CallbackAlreadyLinked {
		t.Fatalf("user-2 outcome = %v, want CallbackAlreadyLinked", outcome)
	}
	if gotUser != "user-2" || gotState.Problem != AlreadyLinked {
		t.Fatalf("notified user=%q problem=%v", gotUser, gotState.Problem)
	}
	if _, ok := store.links["user-2"]; ok {
		t.Fatalf("user-2 should not have steam link")
	}
	if _, ok := store.links["user-1"]; !ok {
		t.Fatalf("user-1 should keep steam link")
	}
}

func TestCS2StatsPrivateProfileNoFakeZeros(t *testing.T) {
	t.Run("private steam profile", func(t *testing.T) {
		now := time.Date(2026, 6, 1, 12, 0, 0, 0, time.UTC)
		store := newMemStore()
		fake, server := newFakeSteam(t)
		fake.summaryBody = `{"response":{"players":[{"steamid":"76561198000000001","personaname":"PrivateUser","profileurl":"https://steamcommunity.com/profiles/76561198000000001/","communityvisibilitystate":1}]}}`
		service := newTestService(t, server, store, &now)

		s1, _ := service.Connect(context.Background(), "user-1")
		t1, rt1 := extractStateAndReturnTo(t, s1.Pending.AuthURL)
		q1 := validCallbackQuery(server.URL+"/openid/login", rt1, t1, "76561198000000001", now, "priv1")
		if outcome := service.CompleteCallback(context.Background(), q1); outcome != CallbackLinked {
			t.Fatalf("outcome = %v, want CallbackLinked", outcome)
		}

		profile, err := service.Profile(context.Background(), "user-1")
		if err != nil || profile == nil {
			t.Fatalf("profile err=%v profile=%+v", err, profile)
		}
		if profile.CS2.Status != StatusPrivate {
			t.Fatalf("status = %q, want private", profile.CS2.Status)
		}
		if profile.CS2.KD != nil || profile.CS2.HeadshotPercent != nil || profile.CS2.Matches != nil || profile.CS2.WinPercent != nil || profile.CS2.Hours != nil {
			t.Fatalf("private profile must not emit fake zero stats: %+v", profile.CS2)
		}
	})

	t.Run("private game details on public profile", func(t *testing.T) {
		now := time.Date(2026, 6, 1, 12, 0, 0, 0, time.UTC)
		store := newMemStore()
		fake, server := newFakeSteam(t)
		fake.statsCode = http.StatusForbidden
		fake.statsBody = `{"error":"Profile is not public"}`
		fake.ownedBody = `{"response":{}}`
		service := newTestService(t, server, store, &now)

		s1, _ := service.Connect(context.Background(), "user-1")
		t1, rt1 := extractStateAndReturnTo(t, s1.Pending.AuthURL)
		q1 := validCallbackQuery(server.URL+"/openid/login", rt1, t1, "76561198000000001", now, "priv2")
		service.CompleteCallback(context.Background(), q1)

		profile, err := service.Profile(context.Background(), "user-1")
		if err != nil || profile == nil {
			t.Fatalf("profile err=%v profile=%+v", err, profile)
		}
		if profile.CS2.Status != StatusPrivate {
			t.Fatalf("status = %q, want private", profile.CS2.Status)
		}
		if profile.CS2.KD != nil || profile.CS2.Matches != nil || profile.CS2.Hours != nil {
			t.Fatalf("private game details must not emit fake zero stats: %+v", profile.CS2)
		}
	})
}

func TestCS2StatsNoGameAndPartialFieldsNoFakeZeros(t *testing.T) {
	t.Run("account without cs2", func(t *testing.T) {
		now := time.Date(2026, 6, 1, 12, 0, 0, 0, time.UTC)
		store := newMemStore()
		fake, server := newFakeSteam(t)
		fake.statsCode = http.StatusBadRequest
		fake.statsBody = `{"error":"Requested app has no stats"}`
		fake.ownedBody = `{"response":{"game_count":0}}`
		service := newTestService(t, server, store, &now)

		s1, _ := service.Connect(context.Background(), "user-1")
		t1, rt1 := extractStateAndReturnTo(t, s1.Pending.AuthURL)
		q1 := validCallbackQuery(server.URL+"/openid/login", rt1, t1, "76561198000000001", now, "nogame1")
		service.CompleteCallback(context.Background(), q1)

		profile, err := service.Profile(context.Background(), "user-1")
		if err != nil || profile == nil {
			t.Fatalf("profile err=%v profile=%+v", err, profile)
		}
		if profile.CS2.Status != StatusNoGame {
			t.Fatalf("status = %q, want no_game", profile.CS2.Status)
		}
		if profile.CS2.KD != nil || profile.CS2.HeadshotPercent != nil || profile.CS2.Matches != nil || profile.CS2.WinPercent != nil || profile.CS2.Hours != nil {
			t.Fatalf("no_game must not emit fake zero stats: %+v", profile.CS2)
		}
	})

	t.Run("partial fields only", func(t *testing.T) {
		now := time.Date(2026, 6, 1, 12, 0, 0, 0, time.UTC)
		store := newMemStore()
		fake, server := newFakeSteam(t)
		fake.statsBody = `{"playerstats":{"stats":[{"name":"total_kills","value":300},{"name":"total_deaths","value":250}]}}`
		fake.ownedBody = `{"response":{"game_count":1,"games":[{"appid":730,"playtime_forever":0}]}}`
		service := newTestService(t, server, store, &now)

		s1, _ := service.Connect(context.Background(), "user-1")
		t1, rt1 := extractStateAndReturnTo(t, s1.Pending.AuthURL)
		q1 := validCallbackQuery(server.URL+"/openid/login", rt1, t1, "76561198000000001", now, "partial1")
		service.CompleteCallback(context.Background(), q1)

		profile, err := service.Profile(context.Background(), "user-1")
		if err != nil || profile == nil {
			t.Fatalf("profile err=%v profile=%+v", err, profile)
		}
		if profile.CS2.Status != StatusOK {
			t.Fatalf("status = %q, want ok", profile.CS2.Status)
		}
		if profile.CS2.KD == nil || *profile.CS2.KD != 1.2 {
			t.Fatalf("kd = %v, want 1.2", profile.CS2.KD)
		}
		if profile.CS2.HeadshotPercent != nil || profile.CS2.Matches != nil || profile.CS2.WinPercent != nil || profile.CS2.Hours != nil {
			t.Fatalf("missing fields must remain nil, got %+v", profile.CS2)
		}
	})
}

func TestCS2StatsSteamFailureServesCachedFallback(t *testing.T) {
	now := time.Date(2026, 6, 1, 12, 0, 0, 0, time.UTC)
	store := newMemStore()
	fake, server := newFakeSteam(t)
	service := newTestService(t, server, store, &now)

	s1, _ := service.Connect(context.Background(), "user-1")
	t1, rt1 := extractStateAndReturnTo(t, s1.Pending.AuthURL)
	q1 := validCallbackQuery(server.URL+"/openid/login", rt1, t1, "76561198000000001", now, "cache1")
	service.CompleteCallback(context.Background(), q1)

	first, err := service.Profile(context.Background(), "user-1")
	if err != nil || first == nil || first.CS2.Status != StatusOK || first.CS2.Stale {
		t.Fatalf("initial profile = %+v, err = %v", first, err)
	}
	initialUpdated := *first.CS2.UpdatedAt

	fake.mu.Lock()
	fake.summaryCode = http.StatusServiceUnavailable
	fake.statsCode = http.StatusServiceUnavailable
	fake.ownedCode = http.StatusServiceUnavailable
	fake.mu.Unlock()

	now = now.Add(cacheTTL + time.Minute)

	second, err := service.Profile(context.Background(), "user-1")
	if err != nil || second == nil {
		t.Fatalf("fallback profile err=%v profile=%+v", err, second)
	}
	if second.CS2.Status != StatusOK || !second.CS2.Stale {
		t.Fatalf("expected stale cached stats, got %+v", second.CS2)
	}
	if second.CS2.KD == nil || *second.CS2.KD != 1.5 {
		t.Fatalf("cached kd lost: %+v", second.CS2)
	}
	if second.CS2.UpdatedAt == nil || !second.CS2.UpdatedAt.Equal(initialUpdated) {
		t.Fatalf("cached updated_at changed: got %v want %v", second.CS2.UpdatedAt, initialUpdated)
	}
}

func TestCS2StatsSteamFailureWithoutCache(t *testing.T) {
	now := time.Date(2026, 6, 1, 12, 0, 0, 0, time.UTC)
	store := newMemStore()
	fake, server := newFakeSteam(t)
	fake.summaryCode = http.StatusServiceUnavailable
	fake.statsCode = http.StatusServiceUnavailable
	fake.ownedCode = http.StatusServiceUnavailable
	service := newTestService(t, server, store, &now)

	s1, _ := service.Connect(context.Background(), "user-1")
	t1, rt1 := extractStateAndReturnTo(t, s1.Pending.AuthURL)
	q1 := validCallbackQuery(server.URL+"/openid/login", rt1, t1, "76561198000000001", now, "nocache1")
	if outcome := service.CompleteCallback(context.Background(), q1); outcome != CallbackLinked {
		t.Fatalf("outcome = %v, want CallbackLinked", outcome)
	}

	profile, err := service.Profile(context.Background(), "user-1")
	if err != nil || profile == nil {
		t.Fatalf("profile err=%v profile=%+v", err, profile)
	}
	if profile.CS2.Status != StatusUnavailable || !profile.CS2.Stale {
		t.Fatalf("expected unavailable status, got %+v", profile.CS2)
	}
	if profile.CS2.KD != nil || profile.CS2.Matches != nil || profile.CS2.Hours != nil {
		t.Fatalf("unavailable stats must not emit fake zeros: %+v", profile.CS2)
	}
}

func TestDisconnectDeletesLinkAndCache(t *testing.T) {
	now := time.Date(2026, 6, 1, 12, 0, 0, 0, time.UTC)
	store := newMemStore()
	_, server := newFakeSteam(t)
	service := newTestService(t, server, store, &now)

	s1, _ := service.Connect(context.Background(), "user-1")
	t1, rt1 := extractStateAndReturnTo(t, s1.Pending.AuthURL)
	q1 := validCallbackQuery(server.URL+"/openid/login", rt1, t1, "76561198000000001", now, "disc1")
	service.CompleteCallback(context.Background(), q1)

	if len(store.links) != 1 || len(store.stats) != 1 {
		t.Fatalf("expected link and stats before disconnect, links=%d stats=%d", len(store.links), len(store.stats))
	}

	state, err := service.Disconnect(context.Background(), "user-1")
	if err != nil {
		t.Fatalf("disconnect: %v", err)
	}
	if state.Link != nil {
		t.Fatalf("expected nil link after disconnect: %+v", state)
	}
	if len(store.links) != 0 || len(store.stats) != 0 {
		t.Fatalf("expected link and cache deleted, links=%d stats=%d", len(store.links), len(store.stats))
	}
	profile, err := service.Profile(context.Background(), "user-1")
	if err != nil || profile != nil {
		t.Fatalf("expected nil profile after disconnect, got err=%v profile=%+v", err, profile)
	}
}

func TestSteamUnavailableWithoutConfig(t *testing.T) {
	store := newMemStore()

	noKey := NewService(store, NewClient("", "https://ludra.example"))
	defer noKey.Close()
	if noKey.Available() {
		t.Fatalf("expected unavailable without key")
	}
	if _, err := noKey.Connect(context.Background(), "user-1"); !errors.Is(err, ErrUnavailable) {
		t.Fatalf("err = %v, want ErrUnavailable", err)
	}

	noURL := NewService(store, NewClient("key", ""))
	defer noURL.Close()
	if noURL.Available() {
		t.Fatalf("expected unavailable without public url")
	}
	if _, err := noURL.Connect(context.Background(), "user-1"); !errors.Is(err, ErrUnavailable) {
		t.Fatalf("err = %v, want ErrUnavailable", err)
	}
}
