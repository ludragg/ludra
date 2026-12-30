package steam

import (
	"context"
	"errors"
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

func TestDisconnectDeletesLink(t *testing.T) {
	now := time.Date(2026, 6, 1, 12, 0, 0, 0, time.UTC)
	store := newMemStore()
	_, server := newFakeSteam(t)
	service := newTestService(t, server, store, &now)

	s1, _ := service.Connect(context.Background(), "user-1")
	t1, rt1 := extractStateAndReturnTo(t, s1.Pending.AuthURL)
	q1 := validCallbackQuery(server.URL+"/openid/login", rt1, t1, "76561198000000001", now, "disc1")
	service.CompleteCallback(context.Background(), q1)

	if len(store.links) != 1 {
		t.Fatalf("expected a link before disconnect, links=%d", len(store.links))
	}

	state, err := service.Disconnect(context.Background(), "user-1")
	if err != nil {
		t.Fatalf("disconnect: %v", err)
	}
	if state.Link != nil {
		t.Fatalf("expected nil link after disconnect: %+v", state)
	}
	if len(store.links) != 0 {
		t.Fatalf("expected the link deleted, links=%d", len(store.links))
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
