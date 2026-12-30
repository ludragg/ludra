package realtime

import (
	"crypto/rand"
	"encoding/hex"
	"slices"
	"sync"
	"time"

	"ludra/internal/music"
	"ludra/internal/protocol"
)

const (
	maxMusicQueue         = 100
	musicReadyWindow      = 3 * time.Second
	musicStartLead        = 250 * time.Millisecond
	musicEndGrace         = 1500 * time.Millisecond
	musicEndedEarlyWindow = 3 * time.Second
	musicCountAfter       = 30 * time.Second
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
	countTimer     *time.Timer
	counted        bool
	skipped        string
	notice         string
}

type musicRooms struct {
	mu       sync.Mutex
	video    bool
	rooms    map[string]*musicRoom
	onChange func(conversationID string, state *protocol.MusicRoomState)
	onTrack  func(conversationID string)
	onPlayed func(conversationID string, track *protocol.MusicTrack)
	alive    func(conversationID string, s *session) bool
	now      func() time.Time
}

func (m *musicRooms) living(conversationID string, s *session) bool {
	return m.alive == nil || m.alive(conversationID, s)
}

func newMusicRooms(onChange func(conversationID string, state *protocol.MusicRoomState)) *musicRooms {
	return &musicRooms{
		rooms:    make(map[string]*musicRoom),
		onChange: onChange,
		now:      time.Now,
	}
}

func newVideoRooms(onChange func(conversationID string, state *protocol.MusicRoomState)) *musicRooms {
	rooms := newMusicRooms(onChange)
	rooms.video = true
	return rooms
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

func (m *musicRooms) playing(conversationID string) *protocol.MusicTrack {
	m.mu.Lock()
	defer m.mu.Unlock()

	room := m.rooms[conversationID]
	if room == nil {
		return nil
	}
	return cloneTrack(room.current)
}

func (m *musicRooms) viewers(conversationID string) []string {
	m.mu.Lock()
	defer m.mu.Unlock()

	room := m.rooms[conversationID]
	if room == nil {
		return nil
	}
	return listenerIDs(room)
}

func listenerIDs(room *musicRoom) []string {
	ids := make([]string, 0, len(room.listeners))
	for listener := range room.listeners {
		ids = append(ids, listener.user.GetId())
	}
	slices.Sort(ids)
	return slices.Compact(ids)
}

func (m *musicRooms) showingIn(videoID string) []string {
	m.mu.Lock()
	defer m.mu.Unlock()

	var conversations []string
	for conversationID, room := range m.rooms {
		if room.current != nil && room.current.VideoId == videoID {
			conversations = append(conversations, conversationID)
		}
	}
	return conversations
}

type trackMark struct {
	itemID      string
	phase       protocol.MusicPhase
	startedAtMs int64
	pausedAtMs  uint32
}

func (m *musicRooms) summary(conversationID string) *protocol.MusicRoomState {
	m.mu.Lock()
	defer m.mu.Unlock()

	room := m.rooms[conversationID]
	if room == nil || room.current == nil {
		return nil
	}
	return &protocol.MusicRoomState{
		Phase:       room.phase,
		Current:     cloneTrack(room.current),
		StartedAtMs: room.startedAtMs,
		PausedAtMs:  room.pausedAtMs,
	}
}

func (m *musicRooms) mark(conversationID string) trackMark {
	summary := m.summary(conversationID)
	if m.video {
		return trackMark{itemID: summary.GetCurrent().GetItemId()}
	}
	return trackMark{
		itemID:      summary.GetCurrent().GetItemId(),
		phase:       summary.GetPhase(),
		startedAtMs: summary.GetStartedAtMs(),
		pausedAtMs:  summary.GetPausedAtMs(),
	}
}

func (m *musicRooms) watchTrack(conversationID string) func() {
	before := m.mark(conversationID)
	return func() {
		if m.onTrack != nil && m.mark(conversationID) != before {
			m.onTrack(conversationID)
		}
	}
}

func (m *musicRooms) currentTrack(conversationID, itemID string) (music.TrackInfo, bool) {
	m.mu.Lock()
	defer m.mu.Unlock()

	room := m.rooms[conversationID]
	if room == nil || room.current == nil || room.current.ItemId != itemID {
		return music.TrackInfo{}, false
	}
	return music.TrackInfo{
		VideoID:         room.current.VideoId,
		Title:           room.current.Title,
		Author:          room.current.Author,
		DurationSeconds: room.current.DurationSeconds,
	}, true
}

func (m *musicRooms) add(conversationID string, info music.TrackInfo, addedByID string) (*protocol.MusicRoomState, bool) {
	return m.addAll(conversationID, []music.TrackInfo{info}, addedByID)
}

func (m *musicRooms) addAll(conversationID string, tracks []music.TrackInfo, addedByID string) (*protocol.MusicRoomState, bool) {
	defer m.watchTrack(conversationID)()
	m.mu.Lock()
	defer m.mu.Unlock()

	if len(tracks) == 0 || !m.living(conversationID, nil) {
		return nil, false
	}
	room := m.ensureLocked(conversationID)
	if len(room.queue) >= maxMusicQueue {
		return nil, false
	}

	room.notice = ""
	for _, info := range tracks {
		if len(room.queue) >= maxMusicQueue {
			break
		}
		track := &protocol.MusicTrack{
			ItemId:          newMusicItemID(),
			VideoId:         info.VideoID,
			Title:           info.Title,
			Author:          info.Author,
			DurationSeconds: info.DurationSeconds,
			AddedById:       addedByID,
			Live:            info.Live,
		}
		if room.current == nil {
			m.startTrackLocked(room, track)
		} else {
			room.queue = append(room.queue, track)
		}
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

func (m *musicRooms) clear(conversationID string) (*protocol.MusicRoomState, bool) {
	m.mu.Lock()
	defer m.mu.Unlock()

	room := m.rooms[conversationID]
	if room == nil {
		return emptyMusicState(conversationID, m.nowMs()), false
	}
	if len(room.queue) == 0 {
		return m.snapshotLocked(room), false
	}
	room.queue = nil
	return m.snapshotLocked(room), true
}

func (m *musicRooms) move(conversationID, itemID string, position int) (*protocol.MusicRoomState, bool) {
	m.mu.Lock()
	defer m.mu.Unlock()

	room := m.rooms[conversationID]
	if room == nil {
		return emptyMusicState(conversationID, m.nowMs()), false
	}
	from := slices.IndexFunc(room.queue, func(item *protocol.MusicTrack) bool { return item.ItemId == itemID })
	if from < 0 {
		return m.snapshotLocked(room), false
	}
	to := min(max(position, 0), len(room.queue)-1)
	if from == to {
		return m.snapshotLocked(room), false
	}
	item := room.queue[from]
	room.queue = slices.Insert(slices.Delete(room.queue, from, from+1), to, item)
	return m.snapshotLocked(room), true
}

func (m *musicRooms) seek(conversationID, itemID string, positionMs uint32) (*protocol.MusicRoomState, bool) {
	defer m.watchTrack(conversationID)()
	m.mu.Lock()
	defer m.mu.Unlock()

	room := m.rooms[conversationID]
	if room == nil || room.current == nil {
		return emptyMusicState(conversationID, m.nowMs()), false
	}
	if room.current.ItemId != itemID || room.current.Live {
		return m.snapshotLocked(room), false
	}
	if duration := room.current.DurationSeconds; duration > 0 {
		positionMs = uint32(min(uint64(positionMs), uint64(duration)*1000))
	}

	switch room.phase {
	case protocol.MusicPhase_MUSIC_PHASE_PLAYING:
		room.startedAtMs = m.nowMs() - int64(positionMs)
		m.scheduleEndLocked(room)
	case protocol.MusicPhase_MUSIC_PHASE_PAUSED:
		room.pausedAtMs = positionMs
	default:
		return m.snapshotLocked(room), false
	}
	return m.snapshotLocked(room), true
}

func (m *musicRooms) control(conversationID string, action protocol.MusicAction, itemID string) (*protocol.MusicRoomState, bool) {
	defer m.watchTrack(conversationID)()
	m.mu.Lock()
	defer m.mu.Unlock()

	room := m.rooms[conversationID]
	if room == nil || room.current == nil {
		return emptyMusicState(conversationID, m.nowMs()), false
	}

	now := m.nowMs()
	switch action {
	case protocol.MusicAction_MUSIC_ACTION_PAUSE:
		if room.phase != protocol.MusicPhase_MUSIC_PHASE_PLAYING || (m.video && room.current.Live) {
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
		if itemID != "" && (room.current == nil || room.current.ItemId != itemID) {
			return m.snapshotLocked(room), false
		}
		room.notice = ""
		m.advanceLocked(room)
		return m.snapshotLocked(room), true

	case protocol.MusicAction_MUSIC_ACTION_UNPLAYABLE:
		if music.IsStreamID(room.current.VideoId) {
			return m.snapshotLocked(room), false
		}
		if itemID != "" && room.current.ItemId != itemID {
			return m.snapshotLocked(room), false
		}
		if room.skipped == room.current.ItemId {
			return m.snapshotLocked(room), false
		}
		room.skipped = room.current.ItemId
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
		if room.skipped == room.current.ItemId {
			return m.snapshotLocked(room), false
		}
		room.skipped = room.current.ItemId
		room.notice = ""
		m.advanceLocked(room)
		return m.snapshotLocked(room), true
	default:
		return m.snapshotLocked(room), false
	}
}

func (m *musicRooms) setListening(conversationID string, s *session, listening bool) *protocol.MusicRoomState {
	defer m.watchTrack(conversationID)()
	m.mu.Lock()
	defer m.mu.Unlock()

	if listening && !m.living(conversationID, s) {
		return nil
	}
	room := m.rooms[conversationID]
	if room == nil {
		if !listening {
			return nil
		}
		room = m.ensureLocked(conversationID)
	}
	if listening {
		room.listeners[s] = struct{}{}
		if room.phase == protocol.MusicPhase_MUSIC_PHASE_BUFFERING && room.readyTimer == nil {
			m.awaitReadyLocked(room)
		}
	} else {
		delete(room.listeners, s)
		delete(room.ready, s)
		m.settleLocked(room)
	}
	return m.snapshotLocked(room)
}

func (m *musicRooms) markReady(conversationID string, s *session, itemID string) (*protocol.MusicRoomState, bool) {
	defer m.watchTrack(conversationID)()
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
	if !m.allReadyLocked(room) {
		return m.snapshotLocked(room), false
	}
	m.beginPlayingLocked(room)
	return m.snapshotLocked(room), true
}

func (m *musicRooms) leave(conversationID string, s *session, roomEmpty bool) (*protocol.MusicRoomState, bool) {
	defer m.watchTrack(conversationID)()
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
	m.settleLocked(room)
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
	}
	m.rooms[conversationID] = created
	return created
}

func (m *musicRooms) startTrackLocked(room *musicRoom, track *protocol.MusicTrack) {
	m.stopTimersLocked(room)
	room.current = track
	room.counted = false
	room.pausedAtMs = 0
	clear(room.ready)

	if len(room.listeners) == 0 && !m.video {
		room.phase = protocol.MusicPhase_MUSIC_PHASE_PLAYING
		room.startedAtMs = m.nowMs()
		m.scheduleEndLocked(room)
		return
	}

	room.phase = protocol.MusicPhase_MUSIC_PHASE_BUFFERING
	room.startedAtMs = 0
	if len(room.listeners) > 0 {
		m.awaitReadyLocked(room)
	}
}

func (m *musicRooms) awaitReadyLocked(room *musicRoom) {
	if room.current == nil {
		return
	}
	itemID := room.current.ItemId
	var timer *time.Timer
	timer = time.AfterFunc(musicReadyWindow, func() {
		m.readyExpired(room.conversationID, room, itemID, timer)
	})
	room.readyTimer = timer
}

func (m *musicRooms) settleLocked(room *musicRoom) {
	if room.phase != protocol.MusicPhase_MUSIC_PHASE_BUFFERING || !m.allReadyLocked(room) {
		return
	}
	if m.video && len(room.listeners) == 0 {
		m.stopReadyTimerLocked(room)
		return
	}
	m.beginPlayingLocked(room)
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

func (m *musicRooms) scheduleCountLocked(room *musicRoom) {
	if m.onPlayed == nil || room.counted || room.current == nil {
		return
	}
	after := musicCountAfter
	if duration := time.Duration(room.current.DurationSeconds) * time.Second; duration > 0 {
		after = min(after, duration)
	}
	wait := after - time.Duration(m.nowMs()-room.startedAtMs)*time.Millisecond
	itemID := room.current.ItemId
	var timer *time.Timer
	timer = time.AfterFunc(max(wait, 50*time.Millisecond), func() {
		m.countReached(room.conversationID, room, itemID, timer)
	})
	room.countTimer = timer
}

func (m *musicRooms) countReached(conversationID string, target *musicRoom, itemID string, timer *time.Timer) {
	m.mu.Lock()
	if m.rooms[conversationID] != target || target.countTimer != timer || target.current == nil || target.current.ItemId != itemID || target.phase != protocol.MusicPhase_MUSIC_PHASE_PLAYING {
		m.mu.Unlock()
		return
	}
	target.countTimer = nil
	target.counted = true
	track := cloneTrack(target.current)
	m.mu.Unlock()

	m.onPlayed(conversationID, track)
}

func (m *musicRooms) scheduleEndLocked(room *musicRoom) {
	m.stopEndTimerLocked(room)
	m.scheduleCountLocked(room)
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
	defer m.watchTrack(conversationID)()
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
	defer m.watchTrack(conversationID)()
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
	if room.countTimer != nil {
		room.countTimer.Stop()
		room.countTimer = nil
	}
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
	var watching []string
	if m.video {
		watching = listenerIDs(room)
	}
	return &protocol.MusicRoomState{
		ListenerIds:    watching,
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
		Live:            track.Live,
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
