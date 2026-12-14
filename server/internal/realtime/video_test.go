package realtime

import (
	"slices"
	"testing"
	"time"

	"ludra/internal/music"
	"ludra/internal/protocol"
)

func TestVideoRoomsHoldUntilSomeoneWatches(t *testing.T) {
	now := time.UnixMilli(1_700_000_000_000)
	mgr := newVideoRooms(nil)
	mgr.now = func() time.Time { return now }
	defer mgr.clearAll()

	viewer := &session{}
	conv := "group-video"

	state, ok := mgr.add(conv, music.TrackInfo{VideoID: "aaaaaaaaaaa", Title: "Clip", DurationSeconds: 100}, "u1")
	if !ok || state.Phase != protocol.MusicPhase_MUSIC_PHASE_BUFFERING || state.StartedAtMs != 0 {
		t.Fatalf("expected the video to wait for a viewer, got %+v", state)
	}

	state = mgr.setListening(conv, viewer, false)
	if state.Phase != protocol.MusicPhase_MUSIC_PHASE_BUFFERING {
		t.Fatalf("expected the video to keep waiting, got %+v", state)
	}

	mgr.setListening(conv, viewer, true)
	state, changed := mgr.markReady(conv, viewer, state.Current.ItemId)
	if !changed || state.Phase != protocol.MusicPhase_MUSIC_PHASE_PLAYING {
		t.Fatalf("expected playing once the viewer is ready, got %+v", state)
	}

	now = time.UnixMilli(state.StartedAtMs + 5_000)
	state, changed = mgr.seek(conv, state.Current.ItemId, 60_000)
	if !changed || now.UnixMilli()-state.StartedAtMs != 60_000 {
		t.Fatalf("expected seek to 60s, got %+v (changed=%v)", state, changed)
	}

	state, changed = mgr.seek(conv, state.Current.ItemId, 500_000)
	if !changed || now.UnixMilli()-state.StartedAtMs != 100_000 {
		t.Fatalf("expected seek clamped to the duration, got %+v", state)
	}

	mgr.control(conv, protocol.MusicAction_MUSIC_ACTION_PAUSE, "")
	state, changed = mgr.seek(conv, state.Current.ItemId, 30_000)
	if !changed || state.PausedAtMs != 30_000 || state.Phase != protocol.MusicPhase_MUSIC_PHASE_PAUSED {
		t.Fatalf("expected paused seek, got %+v", state)
	}
}

func TestVideoRoomsLiveCannotSeek(t *testing.T) {
	mgr := newVideoRooms(nil)
	defer mgr.clearAll()

	viewer := &session{}
	conv := "group-live"
	mgr.setListening(conv, viewer, true)

	state, _ := mgr.add(conv, music.TrackInfo{VideoID: "bbbbbbbbbbb", Title: "Live", Live: true}, "u1")
	if !state.Current.Live {
		t.Fatalf("expected a live track, got %+v", state)
	}
	mgr.markReady(conv, viewer, state.Current.ItemId)

	if _, changed := mgr.seek(conv, state.Current.ItemId, 10_000); changed {
		t.Fatalf("expected seek on a live to be refused")
	}
	if _, changed := mgr.control(conv, protocol.MusicAction_MUSIC_ACTION_PAUSE, ""); changed {
		t.Fatalf("expected pause on a live to be refused")
	}
}

func TestVideoRoomsReportTheVideoBeingShown(t *testing.T) {
	mgr := newVideoRooms(nil)
	defer mgr.clearAll()

	var reported []string
	conv := "group-outside"
	mgr.onTrack = func(conversationID string) {
		reported = append(reported, mgr.playing(conversationID).GetVideoId())
	}

	mgr.add(conv, music.TrackInfo{VideoID: "ccccccccccc", DurationSeconds: 100}, "u1")
	mgr.add(conv, music.TrackInfo{VideoID: "ddddddddddd", DurationSeconds: 100}, "u1")
	mgr.control(conv, protocol.MusicAction_MUSIC_ACTION_PAUSE, "")
	if len(mgr.showingIn("ccccccccccc")) == 0 || len(mgr.showingIn("ddddddddddd")) != 0 {
		t.Fatalf("expected only the current video to be showing")
	}

	mgr.control(conv, protocol.MusicAction_MUSIC_ACTION_SKIP, "")
	mgr.control(conv, protocol.MusicAction_MUSIC_ACTION_SKIP, "")

	want := []string{"ccccccccccc", "ddddddddddd", ""}
	if !slices.Equal(reported, want) {
		t.Fatalf("expected %v, got %v", want, reported)
	}
}

func TestVideoRoomsListViewers(t *testing.T) {
	mgr := newVideoRooms(nil)
	defer mgr.clearAll()

	conv := "group-viewers"
	first := &session{user: &protocol.User{Id: "u2"}}
	second := &session{user: &protocol.User{Id: "u1"}}

	mgr.setListening(conv, first, true)
	state := mgr.setListening(conv, second, true)
	if !slices.Equal(state.ListenerIds, []string{"u1", "u2"}) || !slices.Equal(mgr.viewers(conv), []string{"u1", "u2"}) {
		t.Fatalf("expected both viewers, got %v", state.ListenerIds)
	}

	state = mgr.setListening(conv, first, false)
	if !slices.Equal(state.ListenerIds, []string{"u1"}) {
		t.Fatalf("expected one viewer, got %v", state.ListenerIds)
	}

	songs := newMusicRooms(nil)
	defer songs.clearAll()
	if state := songs.setListening(conv, first, true); len(state.ListenerIds) != 0 {
		t.Fatalf("expected music to keep listeners private, got %v", state.ListenerIds)
	}
}
