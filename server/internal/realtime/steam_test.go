package realtime

import (
	"context"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"google.golang.org/protobuf/proto"

	"ludra/internal/account"
	"ludra/internal/database"
	"ludra/internal/friends"
	"ludra/internal/github"
	"ludra/internal/protocol"
	"ludra/internal/steam"
)

type stubSteamStore struct {
	mu    sync.Mutex
	rows  map[string]database.SteamLink
	reads int
}

func (s *stubSteamStore) GetSteamLink(_ context.Context, userID string) (database.SteamLink, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.reads++
	row, ok := s.rows[userID]
	if !ok {
		return database.SteamLink{}, pgx.ErrNoRows
	}
	return row, nil
}

func (s *stubSteamStore) SaveSteamLink(context.Context, database.SaveSteamLinkParams) error {
	return nil
}

func (s *stubSteamStore) DeleteSteamLink(_ context.Context, userID string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	delete(s.rows, userID)
	return nil
}

func TestProfileSteamPrivacyEnforcement(t *testing.T) {
	store := &stubSteamStore{
		rows: map[string]database.SteamLink{
			"owner": {
				UserID:      "owner",
				SteamID:     "76561198000000001",
				PersonaName: "OwnerSteam",
				ProfileUrl:  "https://steamcommunity.com/id/ownersteam/",
				LinkedAt:    time.Now(),
			},
		},
	}

	steamSvc := steam.NewService(store, steam.NewClient("", ""))
	defer steamSvc.Close()

	cases := []struct {
		name       string
		viewerID   string
		visibility string
		isFriend   bool
		wantShown  bool
	}{
		{
			name:       "public visible to stranger",
			viewerID:   "stranger",
			visibility: account.VisibilityPublic,
			isFriend:   false,
			wantShown:  true,
		},
		{
			name:       "private hidden from stranger",
			viewerID:   "stranger",
			visibility: account.VisibilityPrivate,
			isFriend:   false,
			wantShown:  false,
		},
		{
			name:       "private hidden from friend",
			viewerID:   "friend",
			visibility: account.VisibilityPrivate,
			isFriend:   true,
			wantShown:  false,
		},
		{
			name:       "friends visible to friend",
			viewerID:   "friend",
			visibility: account.VisibilityFriends,
			isFriend:   true,
			wantShown:  true,
		},
		{
			name:       "friends hidden from non-friend",
			viewerID:   "stranger",
			visibility: account.VisibilityFriends,
			isFriend:   false,
			wantShown:  false,
		},
		{
			name:       "private always visible to self",
			viewerID:   "owner",
			visibility: account.VisibilityPrivate,
			isFriend:   false,
			wantShown:  true,
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			beforeReads := store.reads
			s := &session{
				user:  &protocol.User{Id: tc.viewerID},
				steam: steamSvc,
				checkFriend: func(_ context.Context, _, _ string) (friends.Friend, error) {
					if tc.isFriend {
						return friends.Friend{ID: "owner", State: friends.Accepted}, nil
					}
					return friends.Friend{}, friends.ErrNotFriends
				},
			}
			profile := &protocol.Profile{User: &protocol.User{Id: "owner"}}
			if err := s.applyConnections(context.Background(), profile, "owner", tc.visibility, "owner-gh"); err != nil {
				t.Fatalf("applyConnections: %v", err)
			}

			if tc.wantShown {
				if profile.Github != "owner-gh" {
					t.Fatalf("github = %q, want owner-gh", profile.Github)
				}
				if profile.Steam == nil || profile.Steam.PersonaName != "OwnerSteam" {
					t.Fatalf("expected steam profile, got %+v", profile.Steam)
				}
			} else {
				if profile.Github != "" {
					t.Fatalf("github leaked: %q", profile.Github)
				}
				if profile.Steam != nil {
					t.Fatalf("steam profile leaked: %+v", profile.Steam)
				}
				if store.reads != beforeReads {
					t.Fatalf("steam store should not be queried when connections are hidden")
				}
			}
		})
	}
}

func TestSteamConnectRateLimitAndUnavailable(t *testing.T) {
	store := &stubSteamStore{rows: make(map[string]database.SteamLink)}
	unavailableSvc := steam.NewService(store, steam.NewClient("", ""))
	defer unavailableSvc.Close()

	s := &session{
		user:  &protocol.User{Id: "user-1"},
		guard: newGuard(),
		steam: unavailableSvc,
	}

	reply := s.handle(context.Background(), &protocol.ClientFrame{
		Payload: &protocol.ClientFrame_ConnectSteam{ConnectSteam: &protocol.ConnectSteam{}},
	})
	if reply.GetError() == nil || reply.GetError().Code != protocol.ErrorCode_ERROR_CODE_UNAVAILABLE {
		t.Fatalf("expected UNAVAILABLE when unconfigured, got %+v", reply)
	}

	availableSvc := steam.NewService(store, steam.NewClient("test-key", "https://ludra.example"))
	defer availableSvc.Close()
	s.steam = availableSvc

	var rateLimited bool
	for i := 0; i < 8; i++ {
		resp := s.handle(context.Background(), &protocol.ClientFrame{
			Payload: &protocol.ClientFrame_ConnectSteam{ConnectSteam: &protocol.ConnectSteam{}},
		})
		if resp.GetError() != nil && resp.GetError().Code == protocol.ErrorCode_ERROR_CODE_TOO_MANY_REQUESTS {
			rateLimited = true
			break
		}
	}
	if !rateLimited {
		t.Fatalf("expected ConnectSteam to enforce rate limit")
	}
}

func TestSteamNotifyPushesRealtimeFrame(t *testing.T) {
	h := newHub()
	s := &session{
		user: &protocol.User{Id: "user-1"},
		send: make(chan []byte, 4),
	}
	h.register("user-1", s, protocol.Presence_PRESENCE_ONLINE)

	frame := connectionsFrame(github.State{Available: true}, steam.State{
		Available: true,
		Link: &steam.Link{
			PersonaName: "LiveSteam",
			ProfileURL:  "https://steamcommunity.com/id/livesteam/",
		},
	})
	h.publish([]string{"user-1"}, frame, nil)

	select {
	case raw := <-s.send:
		decoded := &protocol.ServerFrame{}
		if err := proto.Unmarshal(raw, decoded); err != nil {
			t.Fatalf("unmarshal frame: %v", err)
		}
		conn := decoded.GetConnections()
		if conn == nil || conn.Steam == nil || conn.Steam.PersonaName != "LiveSteam" {
			t.Fatalf("unexpected pushed connections frame: %+v", conn)
		}
	default:
		t.Fatalf("expected real-time Connections frame to be pushed to session")
	}
}
