package realtime

import (
	"context"
	"testing"
	"time"

	"ludra/internal/music"
	"ludra/internal/protocol"
)

func TestMusicRoomsSyncAndBarriers(t *testing.T) {
	now := time.UnixMilli(1_700_000_000_000)
	mgr := newMusicRooms(nil)
	mgr.now = func() time.Time { return now }
	defer mgr.clearAll()

	a := &session{}
	b := &session{}
	conv := "group-1"

	mgr.setListening(conv, a, true)
	mgr.setListening(conv, b, true)

	state, ok := mgr.add(conv, music.TrackInfo{
		VideoID:         "a5uQMwRMHcs",
		Title:           "Instant Crush",
		Author:          "Daft Punk",
		DurationSeconds: 337,
	}, "u1", "Felipe")
	if !ok {
		t.Fatalf("expected add to succeed")
	}
	if state.Phase != protocol.MusicPhase_MUSIC_PHASE_BUFFERING || state.ListenerCount != 2 || state.ReadyCount != 0 {
		t.Fatalf("unexpected buffering state: %+v", state)
	}

	itemID := state.Current.ItemId
	state, changed := mgr.markReady(conv, a, itemID)
	if !changed || state.Phase != protocol.MusicPhase_MUSIC_PHASE_BUFFERING || state.ReadyCount != 1 {
		t.Fatalf("expected still buffering after 1/2 ready, got %+v", state)
	}

	state, changed = mgr.markReady(conv, b, itemID)
	if !changed || state.Phase != protocol.MusicPhase_MUSIC_PHASE_PLAYING || state.StartedAtMs <= now.UnixMilli() {
		t.Fatalf("expected playing once all listeners ready, got %+v", state)
	}

	now = time.UnixMilli(state.StartedAtMs + 42_000)
	state, changed = mgr.control(conv, protocol.MusicAction_MUSIC_ACTION_PAUSE, "")
	if !changed || state.Phase != protocol.MusicPhase_MUSIC_PHASE_PAUSED || state.PausedAtMs != 42_000 {
		t.Fatalf("pause got %+v (changed=%v)", state, changed)
	}

	now = now.Add(10 * time.Second)
	state, changed = mgr.control(conv, protocol.MusicAction_MUSIC_ACTION_PLAY, "")
	if !changed || state.Phase != protocol.MusicPhase_MUSIC_PHASE_PLAYING || now.UnixMilli()-state.StartedAtMs != 42_000 {
		t.Fatalf("resume got %+v (changed=%v)", state, changed)
	}
}

func TestMusicRoomsUnplayableDedupeAndCleanup(t *testing.T) {
	mgr := newMusicRooms(nil)
	defer mgr.clearAll()

	a := &session{}
	b := &session{}
	conv := "group-2"
	mgr.setListening(conv, a, true)

	first, _ := mgr.add(conv, music.TrackInfo{VideoID: "aaaaaaaaaaa", Title: "Blocked", DurationSeconds: 180}, "u1", "A")
	mgr.add(conv, music.TrackInfo{VideoID: "bbbbbbbbbbb", Title: "Next Track", DurationSeconds: 200}, "u2", "B")

	afterSkip, changed := mgr.control(conv, protocol.MusicAction_MUSIC_ACTION_UNPLAYABLE, first.Current.ItemId)
	if !changed || afterSkip.Current == nil || afterSkip.Current.VideoId != "bbbbbbbbbbb" || afterSkip.Notice != "unplayable" {
		t.Fatalf("expected skip to second track with unplayable notice, got %+v", afterSkip)
	}

	dup, changed := mgr.control(conv, protocol.MusicAction_MUSIC_ACTION_UNPLAYABLE, first.Current.ItemId)
	if changed || dup.Current == nil || dup.Current.VideoId != "bbbbbbbbbbb" {
		t.Fatalf("duplicate unplayable for stale item must not skip second track, got %+v", dup)
	}

	mgr.setListening(conv, b, true)
	mgr.markReady(conv, a, afterSkip.Current.ItemId)
	state, changed := mgr.leave(conv, b, false)
	if !changed || state.Phase != protocol.MusicPhase_MUSIC_PHASE_PLAYING || state.ListenerCount != 1 {
		t.Fatalf("leaving unready listener should unblock buffering, got %+v", state)
	}

	mgr.leave(conv, a, true)
	if mgr.state(conv) != nil {
		t.Fatalf("room music state must be cleared when call ends")
	}
}

func TestMusicRoomsReadyBarrierTimeoutAndRemove(t *testing.T) {
	now := time.UnixMilli(1_700_000_000_000)
	var pushed *protocol.MusicRoomState
	mgr := newMusicRooms(func(_ string, state *protocol.MusicRoomState) {
		pushed = state
	})
	mgr.now = func() time.Time { return now }
	defer mgr.clearAll()

	a := &session{}
	b := &session{}
	conv := "group-3"
	mgr.setListening(conv, a, true)
	mgr.setListening(conv, b, true)

	first, _ := mgr.add(conv, music.TrackInfo{VideoID: "aaaaaaaaaaa", Title: "First", DurationSeconds: 120}, "u1", "A")
	second, _ := mgr.add(conv, music.TrackInfo{VideoID: "bbbbbbbbbbb", Title: "Second", DurationSeconds: 180}, "u2", "B")
	if len(second.Queue) != 1 {
		t.Fatalf("expected 1 queued item, got %d", len(second.Queue))
	}

	// Simulate slow listener failing to report ready within the 3s barrier.
	mgr.markReady(conv, a, first.Current.ItemId)
	mgr.mu.Lock()
	room := mgr.rooms[conv]
	timer := room.readyTimer
	mgr.mu.Unlock()
	mgr.readyExpired(conv, room, first.Current.ItemId, timer)

	if pushed == nil || pushed.Phase != protocol.MusicPhase_MUSIC_PHASE_PLAYING {
		t.Fatalf("expected barrier expiry to start playback, got %+v", pushed)
	}

	if _, changed := mgr.remove(conv, "missing-id"); changed {
		t.Fatalf("removing missing item must report changed=false")
	}
	afterRemove, changed := mgr.remove(conv, second.Queue[0].ItemId)
	if !changed || len(afterRemove.Queue) != 0 {
		t.Fatalf("expected queued track removal to succeed, got changed=%v queue=%d", changed, len(afterRemove.Queue))
	}
}

func TestMusicSearchRequiresActiveCallAndRateLimit(t *testing.T) {
	roomMgr := newRooms(nil, nil)
	s := &session{
		rooms: roomMgr,
		music: music.New("", nil),
		guard: newGuard(),
		user:  &protocol.User{Id: "u1", Username: "Felipe"},
	}

	reply := s.musicSearch(context.Background(), &protocol.MusicSearch{Query: "daft punk"})
	errPayload := reply.GetError()
	if errPayload == nil || errPayload.Code != protocol.ErrorCode_ERROR_CODE_FORBIDDEN {
		t.Fatalf("musicSearch outside group call got %+v, want FORBIDDEN", reply)
	}

	thumbReply := s.musicThumb(context.Background(), &protocol.MusicThumb{VideoId: "a5uQMwRMHcs"})
	if thumbErr := thumbReply.GetError(); thumbErr == nil || thumbErr.Code != protocol.ErrorCode_ERROR_CODE_FORBIDDEN {
		t.Fatalf("musicThumb outside group call got %+v, want FORBIDDEN", thumbReply)
	}

	for i := 0; i < 10; i++ {
		if !s.guard.allowMusicSearch("u1") {
			t.Fatalf("expected search %d within per-minute limit to be allowed", i+1)
		}
	}
	if s.guard.allowMusicSearch("u1") {
		t.Fatalf("11th search within a minute must be rate-limited")
	}

	// Put the session into an active room and verify keyword search is blocked
	// while a direct YouTube link bypasses the keyword search rate limit.
	roomMgr.join("group-rl", s, false)
	blocked := s.musicSearch(context.Background(), &protocol.MusicSearch{Query: "new uncached query"})
	if errPayload := blocked.GetError(); errPayload == nil || errPayload.Code != protocol.ErrorCode_ERROR_CODE_TOO_MANY_REQUESTS {
		t.Fatalf("uncached keyword search after rate-limit got %+v, want TOO_MANY_REQUESTS", blocked)
	}
	direct := s.musicSearch(context.Background(), &protocol.MusicSearch{Query: "https://youtu.be/a5uQMwRMHcs"})
	if errPayload := direct.GetError(); errPayload != nil && errPayload.Code == protocol.ErrorCode_ERROR_CODE_TOO_MANY_REQUESTS {
		t.Fatalf("direct YouTube link must not be blocked by keyword search rate limit, got %+v", direct)
	}

	pingReply := s.handle(context.Background(), &protocol.ClientFrame{
		Payload: &protocol.ClientFrame_Ping{Ping: &protocol.Ping{ClientTimeMs: 1_700_000_000_000}},
	})
	if ack := pingReply.GetAck(); ack == nil || ack.ServerTimeMs <= 0 {
		t.Fatalf("expected Ping with ClientTimeMs to return ServerTimeMs in Ack, got %+v", pingReply)
	}
}

func TestMusicRoomsEndedActionDedupe(t *testing.T) {
	mgr := newMusicRooms(nil)
	defer mgr.clearAll()

	conv := "group-end"
	first, _ := mgr.add(conv, music.TrackInfo{VideoID: "aaaaaaaaaaa", Title: "OEmbed Track", DurationSeconds: 0}, "u1", "A")
	mgr.add(conv, music.TrackInfo{VideoID: "bbbbbbbbbbb", Title: "Next Track", DurationSeconds: 180}, "u2", "B")

	afterEnd, changed := mgr.control(conv, protocol.MusicAction_MUSIC_ACTION_ENDED, first.Current.ItemId)
	if !changed || afterEnd.Current == nil || afterEnd.Current.VideoId != "bbbbbbbbbbb" || afterEnd.Notice != "" {
		t.Fatalf("expected ENDED to advance to next track cleanly, got %+v", afterEnd)
	}
	if _, dupChanged := mgr.control(conv, protocol.MusicAction_MUSIC_ACTION_ENDED, first.Current.ItemId); dupChanged {
		t.Fatalf("duplicate ENDED for previous track must be ignored")
	}
}
