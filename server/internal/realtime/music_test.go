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
	}, "u1")
	if !ok {
		t.Fatalf("expected add to succeed")
	}
	if state.Phase != protocol.MusicPhase_MUSIC_PHASE_BUFFERING || state.ListenerCount != 2 || state.ReadyCount != 0 {
		t.Fatalf("unexpected buffering state: %+v", state)
	}

	itemID := state.Current.ItemId
	state, changed := mgr.markReady(conv, a, itemID)
	if changed || state.Phase != protocol.MusicPhase_MUSIC_PHASE_BUFFERING || state.ReadyCount != 1 {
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

	first, _ := mgr.add(conv, music.TrackInfo{VideoID: "aaaaaaaaaaa", Title: "Blocked", DurationSeconds: 180}, "u1")
	mgr.add(conv, music.TrackInfo{VideoID: "bbbbbbbbbbb", Title: "Next Track", DurationSeconds: 200}, "u2")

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

	first, _ := mgr.add(conv, music.TrackInfo{VideoID: "aaaaaaaaaaa", Title: "First", DurationSeconds: 120}, "u1")
	second, _ := mgr.add(conv, music.TrackInfo{VideoID: "bbbbbbbbbbb", Title: "Second", DurationSeconds: 180}, "u2")
	if len(second.Queue) != 1 {
		t.Fatalf("expected 1 queued item, got %d", len(second.Queue))
	}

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
		rooms:      roomMgr,
		music:      music.New("", nil),
		videoRooms: newVideoRooms(nil),
		guard:      newGuard(),
		user:       &protocol.User{Id: "u1", Username: "Felipe"},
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

	roomMgr.join("group-rl", s, false)
	blocked := s.musicSearch(context.Background(), &protocol.MusicSearch{Query: "new uncached query"})
	if errPayload := blocked.GetError(); errPayload == nil || errPayload.Code != protocol.ErrorCode_ERROR_CODE_TOO_MANY_REQUESTS {
		t.Fatalf("uncached keyword search after rate-limit got %+v, want TOO_MANY_REQUESTS", blocked)
	}
	direct := s.musicSearch(context.Background(), &protocol.MusicSearch{Query: "https://youtu.be/a5uQMwRMHcs"})
	if errPayload := direct.GetError(); errPayload != nil && errPayload.Code == protocol.ErrorCode_ERROR_CODE_TOO_MANY_REQUESTS {
		t.Fatalf("direct YouTube link must use resolve limiter instead of keyword limiter, got %+v", direct)
	}

	for i := 1; i < 10; i++ {
		if !s.guard.allowMusicResolve("u1") {
			t.Fatalf("expected resolve %d within per-minute limit to be allowed", i+1)
		}
	}
	blockedLink := s.musicSearch(context.Background(), &protocol.MusicSearch{Query: "https://youtu.be/bbbbbbbbbbb"})
	if errPayload := blockedLink.GetError(); errPayload == nil || errPayload.Code != protocol.ErrorCode_ERROR_CODE_TOO_MANY_REQUESTS {
		t.Fatalf("uncached link search after resolve rate-limit got %+v, want TOO_MANY_REQUESTS", blockedLink)
	}
	blockedAdd := s.musicAdd(context.Background(), &protocol.MusicAdd{ConversationId: "group-rl", VideoId: "ccccccccccc"})
	if errPayload := blockedAdd.GetError(); errPayload == nil || errPayload.Code != protocol.ErrorCode_ERROR_CODE_TOO_MANY_REQUESTS {
		t.Fatalf("uncached musicAdd after resolve rate-limit got %+v, want TOO_MANY_REQUESTS", blockedAdd)
	}

	pingReply := s.handle(context.Background(), &protocol.ClientFrame{
		Payload: &protocol.ClientFrame_Ping{Ping: &protocol.Ping{ClientTimeMs: 1_700_000_000_000}},
	})
	if ack := pingReply.GetAck(); ack == nil || ack.ServerTimeMs <= 0 {
		t.Fatalf("expected Ping with ClientTimeMs to return ServerTimeMs in Ack, got %+v", pingReply)
	}
}

func TestMusicRoomsEndedActionDedupeAndDurationGuard(t *testing.T) {
	now := time.UnixMilli(1_700_000_000_000)
	mgr := newMusicRooms(nil)
	mgr.now = func() time.Time { return now }
	defer mgr.clearAll()

	conv := "group-end"
	first, _ := mgr.add(conv, music.TrackInfo{VideoID: "aaaaaaaaaaa", Title: "OEmbed Track", DurationSeconds: 0}, "u1")
	mgr.add(conv, music.TrackInfo{VideoID: "bbbbbbbbbbb", Title: "Known Duration", DurationSeconds: 180}, "u2")
	mgr.add(conv, music.TrackInfo{VideoID: "ccccccccccc", Title: "Third Track", DurationSeconds: 120}, "u3")

	afterEnd, changed := mgr.control(conv, protocol.MusicAction_MUSIC_ACTION_ENDED, first.Current.ItemId)
	if !changed || afterEnd.Current == nil || afterEnd.Current.VideoId != "bbbbbbbbbbb" || afterEnd.Notice != "" {
		t.Fatalf("expected ENDED on unknown-duration track to advance cleanly, got %+v", afterEnd)
	}
	if _, dupChanged := mgr.control(conv, protocol.MusicAction_MUSIC_ACTION_ENDED, first.Current.ItemId); dupChanged {
		t.Fatalf("duplicate ENDED for previous track must be ignored")
	}

	secondItem := afterEnd.Current.ItemId
	now = time.UnixMilli(afterEnd.StartedAtMs + 60_000)
	if early, earlyChanged := mgr.control(conv, protocol.MusicAction_MUSIC_ACTION_ENDED, secondItem); earlyChanged || early.Current.VideoId != "bbbbbbbbbbb" {
		t.Fatalf("early ENDED at 60s/180s must be ignored, got changed=%v state=%+v", earlyChanged, early)
	}

	now = time.UnixMilli(afterEnd.StartedAtMs + 176_999)
	if early, earlyChanged := mgr.control(conv, protocol.MusicAction_MUSIC_ACTION_ENDED, secondItem); earlyChanged || early.Current.VideoId != "bbbbbbbbbbb" {
		t.Fatalf("ENDED before duration-3s must be ignored, got changed=%v state=%+v", earlyChanged, early)
	}

	now = time.UnixMilli(afterEnd.StartedAtMs + 177_000)
	afterNearEnd, nearEndChanged := mgr.control(conv, protocol.MusicAction_MUSIC_ACTION_ENDED, secondItem)
	if !nearEndChanged || afterNearEnd.Current == nil || afterNearEnd.Current.VideoId != "ccccccccccc" {
		t.Fatalf("ENDED within last 3s must advance to third track, got changed=%v state=%+v", nearEndChanged, afterNearEnd)
	}
}

func TestMusicRoomsReclaimRemovesGhostListener(t *testing.T) {
	now := time.UnixMilli(1_700_000_000_000)
	var broadcasts []*protocol.MusicRoomState
	musicMgr := newMusicRooms(nil)
	musicMgr.now = func() time.Time { return now }
	defer musicMgr.clearAll()

	roomMgr := newRooms(nil, func(conversationID string, s *session, empty bool) {
		if state, changed := musicMgr.leave(conversationID, s, empty); changed {
			broadcasts = append(broadcasts, state)
		}
	})

	conv := "group-reclaim"
	oldA := &session{user: &protocol.User{Id: "u1", Username: "A"}, send: make(chan []byte, 4)}
	newA := &session{user: &protocol.User{Id: "u1", Username: "A"}, send: make(chan []byte, 4)}
	b := &session{user: &protocol.User{Id: "u2", Username: "B"}, send: make(chan []byte, 4)}

	roomMgr.join(conv, oldA, false)
	roomMgr.join(conv, b, false)
	musicMgr.setListening(conv, oldA, true)
	musicMgr.setListening(conv, b, true)

	first, _ := musicMgr.add(conv, music.TrackInfo{VideoID: "aaaaaaaaaaa", Title: "Track 1", DurationSeconds: 180}, "u1")
	if first.Phase != protocol.MusicPhase_MUSIC_PHASE_BUFFERING || first.ListenerCount != 2 {
		t.Fatalf("expected buffering with 2 listeners, got %+v", first)
	}

	prev := roomMgr.reclaim(conv, newA, false)
	if prev != oldA {
		t.Fatalf("expected reclaim to return oldA, got %v", prev)
	}
	if len(broadcasts) != 1 || broadcasts[0].ListenerCount != 1 {
		t.Fatalf("expected reclaim to remove ghost listener and broadcast count=1, got %+v", broadcasts)
	}

	roomMgr.leave(oldA)

	state, changed := musicMgr.markReady(conv, b, first.Current.ItemId)
	if !changed || state.Phase != protocol.MusicPhase_MUSIC_PHASE_PLAYING || state.ListenerCount != 1 {
		t.Fatalf("expected ready from remaining listener to immediately start playback, got changed=%v state=%+v", changed, state)
	}

	afterRelisten := musicMgr.setListening(conv, newA, true)
	if afterRelisten.ListenerCount != 2 {
		t.Fatalf("expected reconnected session to re-enter listeners with count=2, got %+v", afterRelisten)
	}
}

func TestMusicRoomsMoveReordersQueue(t *testing.T) {
	mgr := newMusicRooms(nil)
	defer mgr.clearAll()
	for _, id := range []string{"aaaaaaaaaaa", "bbbbbbbbbbb", "ccccccccccc", "ddddddddddd"} {
		mgr.add("conv", music.TrackInfo{VideoID: id}, "user")
	}
	order := func(state *protocol.MusicRoomState) string {
		ids := ""
		for _, track := range state.Queue {
			ids += track.VideoId[:1]
		}
		return ids
	}
	queue := mgr.state("conv").Queue

	state, changed := mgr.move("conv", queue[2].ItemId, 0)
	if !changed || order(state) != "dbc" {
		t.Fatalf("move to the top: changed=%v order=%q", changed, order(state))
	}
	state, changed = mgr.move("conv", queue[2].ItemId, 99)
	if !changed || order(state) != "bcd" {
		t.Fatalf("move past the end: changed=%v order=%q", changed, order(state))
	}
	if _, changed = mgr.move("conv", queue[0].ItemId, 0); changed {
		t.Fatalf("moving to the same position should change nothing")
	}
	if _, changed = mgr.move("conv", "missing", 1); changed {
		t.Fatalf("moving an unknown item should change nothing")
	}
	if state = mgr.state("conv"); state.Current.VideoId != "aaaaaaaaaaa" {
		t.Fatalf("the playing track must stay, got %q", state.Current.VideoId)
	}
}

func TestMusicAddAllStopsAtQueueLimit(t *testing.T) {
	mgr := newMusicRooms(func(string, *protocol.MusicRoomState) {})
	tracks := make([]music.TrackInfo, maxMusicQueue+10)
	for i := range tracks {
		tracks[i] = music.TrackInfo{VideoID: "aaaaaaaaaaa", DurationSeconds: 100}
	}

	state, ok := mgr.addAll("conv", tracks, "u1")
	if !ok || state.Current == nil || len(state.Queue) != maxMusicQueue {
		t.Fatalf("added: ok=%v queue=%d", ok, len(state.GetQueue()))
	}
	if _, ok := mgr.addAll("conv", tracks, "u1"); ok {
		t.Fatal("full queue accepted more tracks")
	}
}

func TestMusicRoomsCountsAPlayOnlyAfterItPlayed(t *testing.T) {
	counted := make(chan string, 4)
	mgr := newMusicRooms(nil)
	mgr.onPlayed = func(_ string, track *protocol.MusicTrack) { counted <- track.VideoId }
	defer mgr.clearAll()

	mgr.add("skipped", music.TrackInfo{VideoID: "aaaaaaaaaaa", DurationSeconds: 1}, "u1")
	mgr.control("skipped", protocol.MusicAction_MUSIC_ACTION_SKIP, "")
	mgr.add("paused", music.TrackInfo{VideoID: "bbbbbbbbbbb", DurationSeconds: 1}, "u1")
	mgr.control("paused", protocol.MusicAction_MUSIC_ACTION_PAUSE, "")
	mgr.add("played", music.TrackInfo{VideoID: "ccccccccccc", DurationSeconds: 1}, "u1")

	select {
	case videoID := <-counted:
		if videoID != "ccccccccccc" {
			t.Fatalf("counted %s", videoID)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("the played track was not counted")
	}
	select {
	case videoID := <-counted:
		t.Fatalf("counted %s too", videoID)
	case <-time.After(300 * time.Millisecond):
	}
}

func (m *musicRooms) clearAll() {
	m.mu.Lock()
	defer m.mu.Unlock()

	for _, room := range m.rooms {
		m.stopTimersLocked(room)
	}
	clear(m.rooms)
}
