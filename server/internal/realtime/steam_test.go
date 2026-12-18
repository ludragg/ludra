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
	rows  map[string]database.GetSteamLinkWithStatsRow
	reads int
}

func (s *stubSteamStore) GetSteamLinkWithStats(_ context.Context, userID string) (database.GetSteamLinkWithStatsRow, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.reads++
	row, ok := s.rows[userID]
	if !ok {
		return database.GetSteamLinkWithStatsRow{}, pgx.ErrNoRows
	}
	return row, nil
}

func (s *stubSteamStore) SaveSteamLink(context.Context, database.SaveSteamLinkParams) error {
	return nil
}

func (s *stubSteamStore) UpdateSteamLinkProfile(context.Context, database.UpdateSteamLinkProfileParams) (int64, error) {
	return 0, nil
}

func (s *stubSteamStore) DeleteSteamLink(_ context.Context, userID string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	delete(s.rows, userID)
	return nil
}

func (s *stubSteamStore) SaveSteamCS2Stats(context.Context, database.SaveSteamCS2StatsParams) error {
	return nil
}

func (s *stubSteamStore) MarkSteamCS2StatsFailed(context.Context, database.MarkSteamCS2StatsFailedParams) error {
	return nil
}

func int64Ptr(v int64) *int64 { return &v }

func TestProfileSteamPrivacyEnforcement(t *testing.T) {
	now := time.Now()
	statusOK := string(steam.StatusOK)
	failed := false

	store := &stubSteamStore{
		rows: map[string]database.GetSteamLinkWithStatsRow{
			"owner": {
				UserID:          "owner",
				SteamID:         "76561198000000001",
				PersonaName:     "OwnerSteam",
				ProfileUrl:      "https://steamcommunity.com/id/ownersteam/",
				LinkedAt:        now,
				StatsStatus:     &statusOK,
				StatsFailed:     &failed,
				Kills:           int64Ptr(1000),
				Deaths:          int64Ptr(800),
				Headshots:       int64Ptr(500),
				MatchesPlayed:   int64Ptr(120),
				MatchesWon:      int64Ptr(66),
				PlaytimeSeconds: int64Ptr(360000),
				StatsUpdatedAt:  &now,
				StatsCheckedAt:  &now,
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
				if profile.Steam.Cs2 == nil || profile.Steam.Cs2.Status != protocol.SteamStatsStatus_STEAM_STATS_STATUS_OK {
					t.Fatalf("expected cs2 stats, got %+v", profile.Steam.Cs2)
				}
				if profile.Steam.Cs2.Kd == nil || *profile.Steam.Cs2.Kd != 1.25 {
					t.Fatalf("unexpected kd: %v", profile.Steam.Cs2.Kd)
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
	store := &stubSteamStore{rows: make(map[string]database.GetSteamLinkWithStatsRow)}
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
			StatsStatus: steam.StatusOK,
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
