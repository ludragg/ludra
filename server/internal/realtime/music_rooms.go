package realtime

import (
	"crypto/rand"
	"encoding/hex"
	"sync"
	"time"

	"ludra/internal/music"
	"ludra/internal/protocol"
)

const (
	maxMusicQueue         = 50
	musicReadyWindow      = 3 * time.Second
	musicStartLead        = 250 * time.Millisecond
	musicEndGrace         = 1500 * time.Millisecond
	musicEndedEarlyWindow = 3 * time.Second
)

type musicRoom struct {
	conversationID string
	phase          protocol.MusicPhase
	current        *protocol.MusicTrack
	queue          []*protocol.MusicTrack
	startedAtMs    int64
	pausedAtMs     uint32
	listeners      map[*session]struct{}
	ready          map[*session]struct{}
	readyTimer     *time.Timer
	endTimer       *time.Timer
	skipped        map[string]bool
	notice         string
}

type musicRooms struct {
	mu       sync.Mutex
	rooms    map[string]*musicRoom
	onChange func(conversationID string, state *protocol.MusicRoomState)
	now      func() time.Time
}

func newMusicRooms(onChange func(conversationID string, state *protocol.MusicRoomState)) *musicRooms {
	return &musicRooms{
		rooms:    make(map[string]*musicRoom),
		onChange: onChange,
		now:      time.Now,
	}
}

func (m *musicRooms) state(conversationID string) *protocol.MusicRoomState {
	m.mu.Lock()
	defer m.mu.Unlock()

	room := m.rooms[conversationID]
	if room == nil {
		return nil
	}
	return m.snapshotLocked(room)
}

func (m *musicRooms) add(conversationID string, info music.TrackInfo, addedByID, addedByName string) (*protocol.MusicRoomState, bool) {
	m.mu.Lock()
	defer m.mu.Unlock()

	room := m.ensureLocked(conversationID)
	if len(room.queue) >= maxMusicQueue {
		return nil, false
	}

	track := &protocol.MusicTrack{
		ItemId:          newMusicItemID(),
		VideoId:         info.VideoID,
		Title:           info.Title,
		Author:          info.Author,
		DurationSeconds: info.DurationSeconds,
		AddedById:       addedByID,
		AddedByName:     addedByName,
	}
	room.notice = ""
	if room.current == nil {
		m.startTrackLocked(room, track)
	} else {
		room.queue = append(room.queue, track)
	}
	return m.snapshotLocked(room), true
}

func (m *musicRooms) remove(conversationID, itemID string) (*protocol.MusicRoomState, bool) {
	m.mu.Lock()
	defer m.mu.Unlock()

	room := m.rooms[conversationID]
	if room == nil {
		return emptyMusicState(conversationID, m.nowMs()), false
	}
	for i, item := range room.queue {
		if item.ItemId == itemID {
			room.queue = append(room.queue[:i], room.queue[i+1:]...)
			return m.snapshotLocked(room), true
		}
	}
	return m.snapshotLocked(room), false
}

func (m *musicRooms) control(conversationID string, action protocol.MusicAction, itemID string) (*protocol.MusicRoomState, bool) {
	m.mu.Lock()
	defer m.mu.Unlock()

	room := m.rooms[conversationID]
	if room == nil || room.current == nil {
		return emptyMusicState(conversationID, m.nowMs()), false
	}

	now := m.nowMs()
	switch action {
	case protocol.MusicAction_MUSIC_ACTION_PAUSE:
		if room.phase != protocol.MusicPhase_MUSIC_PHASE_PLAYING {
			return m.snapshotLocked(room), false
		}
		elapsed := now - room.startedAtMs
		if elapsed < 0 {
			elapsed = 0
		}
		room.pausedAtMs = uint32(elapsed)
		room.phase = protocol.MusicPhase_MUSIC_PHASE_PAUSED
		m.stopEndTimerLocked(room)
		return m.snapshotLocked(room), true

	case protocol.MusicAction_MUSIC_ACTION_PLAY:
		if room.phase == protocol.MusicPhase_MUSIC_PHASE_BUFFERING {
			m.beginPlayingLocked(room)
			return m.snapshotLocked(room), true
		}
		if room.phase != protocol.MusicPhase_MUSIC_PHASE_PAUSED {
			return m.snapshotLocked(room), false
		}
		room.startedAtMs = now - int64(room.pausedAtMs)
		room.phase = protocol.MusicPhase_MUSIC_PHASE_PLAYING
		m.scheduleEndLocked(room)
		return m.snapshotLocked(room), true

	case protocol.MusicAction_MUSIC_ACTION_SKIP:
		room.notice = ""
		m.advanceLocked(room)
		return m.snapshotLocked(room), true

	case protocol.MusicAction_MUSIC_ACTION_UNPLAYABLE:
		if itemID != "" && room.current.ItemId != itemID {
			return m.snapshotLocked(room), false
		}
		if room.skipped[room.current.ItemId] {
			return m.snapshotLocked(room), false
		}
		room.skipped[room.current.ItemId] = true
		room.notice = "unplayable"
		m.advanceLocked(room)
		return m.snapshotLocked(room), true

	case protocol.MusicAction_MUSIC_ACTION_ENDED:
		if room.phase != protocol.MusicPhase_MUSIC_PHASE_PLAYING {
			return m.snapshotLocked(room), false
		}
		if itemID == "" || room.current.ItemId != itemID {
			return m.snapshotLocked(room), false
		}
		if room.current.DurationSeconds > 0 {
			minEndMs := room.startedAtMs + int64(room.current.DurationSeconds)*1000 - musicEndedEarlyWindow.Milliseconds()
			if now < minEndMs {
				return m.snapshotLocked(room), false
			}
		}
		if room.skipped[room.current.ItemId] {
			return m.snapshotLocked(room), false
		}
		room.skipped[room.current.ItemId] = true
		room.notice = ""
		m.advanceLocked(room)
		return m.snapshotLocked(room), true
	default:
		return m.snapshotLocked(room), false
	}
}

func (m *musicRooms) setListening(conversationID string, s *session, listening bool) *protocol.MusicRoomState {
	m.mu.Lock()
	defer m.mu.Unlock()

	room := m.ensureLocked(conversationID)
	if listening {
		room.listeners[s] = struct{}{}
	} else {
		delete(room.listeners, s)
		delete(room.ready, s)
		if room.phase == protocol.MusicPhase_MUSIC_PHASE_BUFFERING && m.allReadyLocked(room) {
			m.beginPlayingLocked(room)
		}
	}
	return m.snapshotLocked(room)
}

func (m *musicRooms) markReady(conversationID string, s *session, itemID string) (*protocol.MusicRoomState, bool) {
	m.mu.Lock()
	defer m.mu.Unlock()

	room := m.rooms[conversationID]
	if room == nil || room.current == nil || room.current.ItemId != itemID {
		return nil, false
	}
	if _, ok := room.listeners[s]; !ok {
		return nil, false
	}
	if room.phase != protocol.MusicPhase_MUSIC_PHASE_BUFFERING {
		return m.snapshotLocked(room), false
	}
	room.ready[s] = struct{}{}
	if m.allReadyLocked(room) {
		m.beginPlayingLocked(room)
	}
	return m.snapshotLocked(room), true
}

func (m *musicRooms) leave(conversationID string, s *session, roomEmpty bool) (*protocol.MusicRoomState, bool) {
	m.mu.Lock()
	defer m.mu.Unlock()

	room := m.rooms[conversationID]
	if room == nil {
		return nil, false
	}
	if roomEmpty {
		m.stopTimersLocked(room)
		delete(m.rooms, conversationID)
		return nil, false
	}

	_, wasListener := room.listeners[s]
	delete(room.listeners, s)
	delete(room.ready, s)
	if !wasListener {
		return nil, false
	}
	if room.phase == protocol.MusicPhase_MUSIC_PHASE_BUFFERING && m.allReadyLocked(room) {
		m.beginPlayingLocked(room)
	}
	return m.snapshotLocked(room), true
}

func (m *musicRooms) clearAll() {
	m.mu.Lock()
	defer m.mu.Unlock()

	for _, room := range m.rooms {
		m.stopTimersLocked(room)
	}
	clear(m.rooms)
}

func (m *musicRooms) ensureLocked(conversationID string) *musicRoom {
	if existing := m.rooms[conversationID]; existing != nil {
		return existing
	}
	created := &musicRoom{
		conversationID: conversationID,
		phase:          protocol.MusicPhase_MUSIC_PHASE_IDLE,
		listeners:      make(map[*session]struct{}),
		ready:          make(map[*session]struct{}),
		skipped:        make(map[string]bool),
	}
	m.rooms[conversationID] = created
	return created
}

func (m *musicRooms) startTrackLocked(room *musicRoom, track *protocol.MusicTrack) {
	m.stopTimersLocked(room)
	room.current = track
	room.pausedAtMs = 0
	clear(room.ready)

	if len(room.listeners) == 0 {
		room.phase = protocol.MusicPhase_MUSIC_PHASE_PLAYING
		room.startedAtMs = m.nowMs()
		m.scheduleEndLocked(room)
		return
	}

	room.phase = protocol.MusicPhase_MUSIC_PHASE_BUFFERING
	room.startedAtMs = 0
	itemID := track.ItemId
	var timer *time.Timer
	timer = time.AfterFunc(musicReadyWindow, func() {
		m.readyExpired(room.conversationID, room, itemID, timer)
	})
	room.readyTimer = timer
}

func (m *musicRooms) beginPlayingLocked(room *musicRoom) {
	m.stopReadyTimerLocked(room)
	room.phase = protocol.MusicPhase_MUSIC_PHASE_PLAYING
	room.pausedAtMs = 0
	room.startedAtMs = m.nowMs() + musicStartLead.Milliseconds()
	m.scheduleEndLocked(room)
}

func (m *musicRooms) advanceLocked(room *musicRoom) {
	m.stopTimersLocked(room)
	if len(room.queue) == 0 {
		room.current = nil
		room.phase = protocol.MusicPhase_MUSIC_PHASE_IDLE
		room.startedAtMs = 0
		room.pausedAtMs = 0
		clear(room.ready)
		return
	}
	next := room.queue[0]
	room.queue = room.queue[1:]
	m.startTrackLocked(room, next)
}

func (m *musicRooms) scheduleEndLocked(room *musicRoom) {
	m.stopEndTimerLocked(room)
	if room.current == nil || room.current.DurationSeconds == 0 {
		return
	}
	endAtMs := room.startedAtMs + int64(room.current.DurationSeconds)*1000 + musicEndGrace.Milliseconds()
	wait := time.Duration(endAtMs-m.nowMs()) * time.Millisecond
	if wait < 50*time.Millisecond {
		wait = 50 * time.Millisecond
	}
	itemID := room.current.ItemId
	var timer *time.Timer
	timer = time.AfterFunc(wait, func() {
		m.trackEnded(room.conversationID, room, itemID, timer)
	})
	room.endTimer = timer
}

func (m *musicRooms) readyExpired(conversationID string, target *musicRoom, itemID string, timer *time.Timer) {
	m.mu.Lock()
	if m.rooms[conversationID] != target || target.readyTimer != timer || target.current == nil || target.current.ItemId != itemID || target.phase != protocol.MusicPhase_MUSIC_PHASE_BUFFERING {
		m.mu.Unlock()
		return
	}
	target.readyTimer = nil
	m.beginPlayingLocked(target)
	state := m.snapshotLocked(target)
	m.mu.Unlock()

	if m.onChange != nil {
		m.onChange(conversationID, state)
	}
}

func (m *musicRooms) trackEnded(conversationID string, target *musicRoom, itemID string, timer *time.Timer) {
	m.mu.Lock()
	if m.rooms[conversationID] != target || target.endTimer != timer || target.current == nil || target.current.ItemId != itemID || target.phase != protocol.MusicPhase_MUSIC_PHASE_PLAYING {
		m.mu.Unlock()
		return
	}
	target.endTimer = nil
	target.notice = ""
	m.advanceLocked(target)
	state := m.snapshotLocked(target)
	m.mu.Unlock()

	if m.onChange != nil {
		m.onChange(conversationID, state)
	}
}

func (m *musicRooms) allReadyLocked(room *musicRoom) bool {
	for listener := range room.listeners {
		if _, ok := room.ready[listener]; !ok {
			return false
		}
	}
	return true
}

func (m *musicRooms) stopReadyTimerLocked(room *musicRoom) {
	if room.readyTimer != nil {
		room.readyTimer.Stop()
		room.readyTimer = nil
	}
}

func (m *musicRooms) stopEndTimerLocked(room *musicRoom) {
	if room.endTimer != nil {
		room.endTimer.Stop()
		room.endTimer = nil
	}
}

func (m *musicRooms) stopTimersLocked(room *musicRoom) {
	m.stopReadyTimerLocked(room)
	m.stopEndTimerLocked(room)
}

func (m *musicRooms) snapshotLocked(room *musicRoom) *protocol.MusicRoomState {
	queue := make([]*protocol.MusicTrack, len(room.queue))
	for i, track := range room.queue {
		queue[i] = cloneTrack(track)
	}
	return &protocol.MusicRoomState{
		ConversationId: room.conversationID,
		Phase:          room.phase,
		Current:        cloneTrack(room.current),
		Queue:          queue,
		StartedAtMs:    room.startedAtMs,
		PausedAtMs:     room.pausedAtMs,
		ServerNowMs:    m.nowMs(),
		ListenerCount:  uint32(len(room.listeners)),
		ReadyCount:     uint32(len(room.ready)),
		Notice:         room.notice,
	}
}

func (m *musicRooms) nowMs() int64 {
	return m.now().UnixMilli()
}

func cloneTrack(track *protocol.MusicTrack) *protocol.MusicTrack {
	if track == nil {
		return nil
	}
	return &protocol.MusicTrack{
		ItemId:          track.ItemId,
		VideoId:         track.VideoId,
		Title:           track.Title,
		Author:          track.Author,
		DurationSeconds: track.DurationSeconds,
		AddedById:       track.AddedById,
		AddedByName:     track.AddedByName,
	}
}

func emptyMusicState(conversationID string, nowMs int64) *protocol.MusicRoomState {
	return &protocol.MusicRoomState{
		ConversationId: conversationID,
		Phase:          protocol.MusicPhase_MUSIC_PHASE_IDLE,
		ServerNowMs:    nowMs,
	}
}

func newMusicItemID() string {
	buf := make([]byte, 8)
	_, _ = rand.Read(buf)
	return hex.EncodeToString(buf)
}
