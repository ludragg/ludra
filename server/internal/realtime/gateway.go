package realtime

import (
	"context"
	"log/slog"
	"net"
	"net/http"
	"net/netip"
	"strings"
	"sync/atomic"
	"time"

	"github.com/coder/websocket"

	"ludra/internal/account"
	"ludra/internal/chat"
	"ludra/internal/friends"
	"ludra/internal/gamepage"
	"ludra/internal/gifs"
	"ludra/internal/github"
	"ludra/internal/history"
	"ludra/internal/music"
	"ludra/internal/protocol"
	"ludra/internal/unfurl"
	"ludra/internal/voice"
)

type Gateway struct {
	chat       *chat.Service
	friends    *friends.Service
	account    *account.Service
	relay      *voice.Relay
	rooms      *rooms
	musicRooms *musicRooms
	videoRooms *musicRooms
	origins    []string
	hub        *hub
	guard      *guard
	proxies    []netip.Prefix
	previews   *unfurl.Fetcher
	gifs       *gifs.Client
	music      *music.Client
	history    *history.Service
	github     *github.Service
	pages      *gamepage.Service
	pending    *atomic.Int32
}

func NewGateway(
	chat *chat.Service,
	friends *friends.Service,
	account *account.Service,
	relay *voice.Relay,
	previews *unfurl.Fetcher,
	gifs *gifs.Client,
	musicClient *music.Client,
	plays *history.Service,
	links *github.Service,
	pages *gamepage.Service,
	origins []string,
	proxies []netip.Prefix,
) *Gateway {
	hub := newHub()
	pending := &atomic.Int32{}
	finishRoom := func(conversationID, messageID, outcome string, duration time.Duration) {
		pending.Add(1)
		go func() {
			defer pending.Add(-1)
			ctx, cancel := context.WithTimeout(context.Background(), writeTimeout)
			defer cancel()

			message, err := chat.FinishCallMessage(ctx, messageID, outcome, duration)
			if err != nil {
				slog.Error("finish call message", "error", err)
				return
			}
			members, err := chat.ParticipantIDs(ctx, conversationID)
			if err != nil {
				slog.Error("load group members", "error", err)
				return
			}
			hub.publish(members, messageUpdatedFrame(toMessage(message)), nil)
		}()
	}

	links.Notify(func(userID string, state github.State) {
		hub.publish([]string{userID}, connectionsFrame(state), nil)
	})

	var (
		roomMgr  *rooms
		musicMgr *musicRooms
		videoMgr *musicRooms
	)
	broadcast := func(conversationID string, frame *protocol.ServerFrame) {
		if roomMgr == nil {
			return
		}
		replyAll(roomMgr.sessionsOf(conversationID), frame, nil)
	}
	broadcastMusic := func(conversationID string, state *protocol.MusicRoomState) {
		broadcast(conversationID, musicStateFrame(state))
	}
	broadcastVideo := func(conversationID string, state *protocol.MusicRoomState) {
		broadcast(conversationID, videoStateFrame(state))
	}
	musicMgr = newMusicRooms(broadcastMusic)
	videoMgr = newVideoRooms(broadcastVideo)
	alive := func(conversationID string, s *session) bool {
		if s == nil {
			return roomMgr.exists(conversationID)
		}
		return roomMgr.hasMember(conversationID, s)
	}
	musicMgr.alive = alive
	videoMgr.alive = alive
	roomMgr = newRooms(finishRoom, func(conversationID string, s *session, empty bool) {
		if state, changed := musicMgr.leave(conversationID, s, empty); changed {
			broadcastMusic(conversationID, state)
		}
		if state, changed := videoMgr.leave(conversationID, s, empty); changed {
			broadcastVideo(conversationID, state)
		}
	})

	record := func(userID string, track *protocol.MusicTrack, save func(context.Context, string, music.TrackInfo) error) {
		info := music.TrackInfo{
			VideoID:         track.VideoId,
			Title:           track.Title,
			Author:          track.Author,
			DurationSeconds: track.DurationSeconds,
			Live:            track.Live,
		}
		pending.Add(1)
		go func() {
			defer pending.Add(-1)
			ctx, cancel := context.WithTimeout(context.Background(), writeTimeout)
			defer cancel()
			if err := save(ctx, userID, info); err != nil {
				slog.Error("save media history", "error", err)
			}
		}()
	}

	musicMgr.onPlayed = func(conversationID string, track *protocol.MusicTrack) {
		for _, userID := range roomMgr.usersOf(conversationID) {
			record(userID, track, plays.CountPlay)
		}
	}

	announceCall := func(conversationID string) {
		if !roomMgr.exists(conversationID) {
			return
		}
		ctx, cancel := context.WithTimeout(context.Background(), writeTimeout)
		defer cancel()
		members, err := chat.ParticipantIDs(ctx, conversationID)
		if err != nil {
			slog.Error("load group members", "error", err)
			return
		}
		hub.publish(members, groupCallUpdatedFrame(conversationID, callState(roomMgr, musicMgr, videoMgr, conversationID)), nil)
	}

	musicMgr.onTrack = announceCall
	videoMgr.onTrack = func(conversationID string) {
		if track := videoMgr.playing(conversationID); track != nil {
			record(track.AddedById, track, plays.SaveVideo)
		}
		announceCall(conversationID)
	}

	return &Gateway{
		chat:       chat,
		friends:    friends,
		account:    account,
		relay:      relay,
		rooms:      roomMgr,
		musicRooms: musicMgr,
		videoRooms: videoMgr,
		origins:    origins,
		proxies:    proxies,
		hub:        hub,
		guard:      newGuard(),
		previews:   previews,
		gifs:       gifs,
		music:      musicClient,
		history:    plays,
		github:     links,
		pages:      pages,
		pending:    pending,
	}
}

func (g *Gateway) Recover(calls []chat.OngoingCall) {
	g.rooms.recover(calls, recoveryGrace)
}

func (g *Gateway) Close(ctx context.Context) {
	g.rooms.stopAll()
	g.musicRooms.clearAll()
	g.videoRooms.clearAll()
	for g.pending.Load() > 0 {
		select {
		case <-ctx.Done():
			return
		case <-time.After(20 * time.Millisecond):
		}
	}
}

func (g *Gateway) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	ip := limitKey(g.clientIP(r))
	if !g.guard.connections.Acquire(ip) {
		http.Error(w, "too many connections", http.StatusTooManyRequests)
		return
	}
	defer g.guard.connections.Release(ip)

	conn, err := websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: g.origins})
	if err != nil {
		return
	}
	defer conn.CloseNow()

	conn.SetReadLimit(maxFrameSize)

	s := &session{
		conn:       conn,
		hub:        g.hub,
		guard:      g.guard,
		chat:       g.chat,
		friends:    g.friends,
		account:    g.account,
		relay:      g.relay,
		rooms:      g.rooms,
		musicRooms: g.musicRooms,
		videoRooms: g.videoRooms,
		history:    g.history,
		ip:         ip,
		previews:   g.previews,
		gifs:       g.gifs,
		music:      g.music,
		github:     g.github,
		pages:      g.pages,
		trailerSem: make(chan struct{}, 4),
		send:       make(chan []byte, sendBuffer),
	}
	s.run(r.Context())
}

func (g *Gateway) AnnounceUpdate(version string) {
	g.hub.broadcast(&protocol.ServerFrame{
		Payload: &protocol.ServerFrame_UpdateAvailable{UpdateAvailable: &protocol.UpdateAvailable{Version: version}},
	})
}

func (g *Gateway) clientIP(r *http.Request) string {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		host = r.RemoteAddr
	}
	if !g.trusted(host) {
		return host
	}

	hops := strings.Split(r.Header.Get("X-Forwarded-For"), ",")
	for i := len(hops) - 1; i >= 0; i-- {
		hop := strings.TrimSpace(hops[i])
		addr, err := netip.ParseAddr(hop)
		if err != nil {
			break
		}
		if !g.trusted(hop) {
			return addr.Unmap().String()
		}
	}
	return host
}

func (g *Gateway) trusted(ip string) bool {
	addr, err := netip.ParseAddr(ip)
	if err != nil {
		return false
	}
	addr = addr.Unmap()
	for _, prefix := range g.proxies {
		if prefix.Contains(addr) {
			return true
		}
	}
	return false
}
