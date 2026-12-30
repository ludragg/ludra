package realtime

import (
	"encoding/json"
	"maps"
	"slices"
	"time"

	"ludra/internal/chat"
	"ludra/internal/protocol"
)

type handoff struct {
	Calls []callHandoff  `json:"calls"`
	Music []mediaHandoff `json:"music"`
	Video []mediaHandoff `json:"video"`
}

type callHandoff struct {
	ID             string          `json:"id"`
	ConversationID string          `json:"conversation_id"`
	MessageID      string          `json:"message_id"`
	StartedAt      time.Time       `json:"started_at"`
	MetAt          time.Time       `json:"met_at"`
	Pair           []string        `json:"pair"`
	Declined       bool            `json:"declined"`
	Ringing        []string        `json:"ringing"`
	Members        []memberHandoff `json:"members"`
}

type memberHandoff struct {
	UserID   string   `json:"user_id"`
	Direct   bool     `json:"direct"`
	Muted    bool     `json:"muted"`
	Deafened bool     `json:"deafened"`
	Sharing  bool     `json:"sharing"`
	Camera   bool     `json:"camera"`
	Viewers  []string `json:"viewers"`
}

type mediaHandoff struct {
	ConversationID string                 `json:"conversation_id"`
	Phase          protocol.MusicPhase    `json:"phase"`
	Current        *protocol.MusicTrack   `json:"current"`
	Queue          []*protocol.MusicTrack `json:"queue"`
	StartedAtMs    int64                  `json:"started_at_ms"`
	PausedAtMs     uint32                 `json:"paused_at_ms"`
	Counted        bool                   `json:"counted"`
}

func (g *Gateway) Suspend() ([]byte, error) {
	state := handoff{Calls: g.rooms.suspend()}
	state.Music = g.musicRooms.suspend()
	state.Video = g.videoRooms.suspend()
	if len(state.Calls) == 0 {
		return nil, nil
	}
	return json.Marshal(state)
}

func (g *Gateway) Recover(ongoing []chat.OngoingCall, data []byte) error {
	var state handoff
	var err error
	if len(data) > 0 {
		err = json.Unmarshal(data, &state)
		if err != nil {
			state = handoff{}
		}
	}
	kept := g.rooms.recover(ongoing, state.Calls, recoveryGrace)
	g.musicRooms.recover(state.Music, kept)
	g.videoRooms.recover(state.Video, kept)
	return err
}

func (r *rooms) suspend() []callHandoff {
	r.mu.Lock()
	defer r.mu.Unlock()

	r.closed = true
	calls := make([]callHandoff, 0, len(r.byID))
	for _, current := range r.byID {
		call := callHandoff{
			ID:             current.id,
			ConversationID: current.conversationID,
			MessageID:      current.messageID,
			StartedAt:      current.startedAt,
			MetAt:          current.metAt,
			Pair:           current.pair,
			Declined:       current.declined,
			Ringing:        slices.Sorted(maps.Keys(current.ringing)),
		}
		for _, userID := range current.members() {
			voice := current.voice[userID]
			call.Members = append(call.Members, memberHandoff{
				UserID: userID, Direct: current.direct[userID],
				Muted: voice.muted, Deafened: voice.deafened, Sharing: voice.sharing, Camera: voice.camera, Viewers: voice.viewers,
			})
		}
		calls = append(calls, call)
		current.stopTimers()
	}
	clear(r.byID)
	clear(r.byConversation)
	clear(r.byUser)
	return calls
}

func (r *rooms) recover(ongoing []chat.OngoingCall, calls []callHandoff, grace time.Duration) map[string]bool {
	r.mu.Lock()
	for _, call := range ongoing {
		r.recovering[call.ConversationID] = recoveredCall{messageID: call.MessageID, startedAt: call.StartedAt, group: call.Group}
	}
	kept := make(map[string]bool, len(calls))
	for _, call := range calls {
		if known, ok := r.recovering[call.ConversationID]; !ok || known.messageID != call.MessageID || len(call.Members) == 0 {
			continue
		}
		delete(r.recovering, call.ConversationID)
		kept[call.ConversationID] = true
		current := newRoom(call.ID, call.ConversationID)
		current.messageID = call.MessageID
		current.startedAt = call.StartedAt
		current.metAt = call.MetAt
		current.declined = call.Declined
		current.recovered = true
		if len(call.Pair) > 0 {
			current.pair = call.Pair
			current.limit = directAloneTimeout
		}
		for _, member := range call.Members {
			current.absent[member.UserID] = true
			current.voice[member.UserID] = voiceState{
				muted: member.Muted, deafened: member.Deafened, sharing: member.Sharing, camera: member.Camera, viewers: member.Viewers,
			}
			if member.Direct {
				current.direct[member.UserID] = true
			}
		}
		r.byID[current.id] = current
		r.byConversation[current.conversationID] = current
		r.ringLocked(current, call.Ringing, func() { r.announce(current.conversationID) })
	}
	r.mu.Unlock()
	time.AfterFunc(grace, r.expireRecovery)
	return kept
}

func (r *rooms) expireRecovery() {
	r.mu.Lock()
	expired := r.recovering
	r.recovering = make(map[string]recoveredCall)
	r.mu.Unlock()

	for conversationID, call := range expired {
		elapsed := time.Since(call.startedAt)
		if call.group || elapsed > ringTimeout {
			r.finish(conversationID, call.messageID, "completed", elapsed)
		} else {
			r.finish(conversationID, call.messageID, "missed", 0)
		}
		r.announce(conversationID)
	}
	r.dropAbsent(func(string, string) bool { return true })
}

func (r *rooms) dropAbsent(gone func(conversationID, userID string) bool) {
	var changed, ended []*room
	r.mu.Lock()
	for _, current := range r.byID {
		before := len(current.absent)
		for userID := range current.absent {
			if gone(current.conversationID, userID) {
				delete(current.absent, userID)
				current.forget(userID)
			}
		}
		if len(current.absent) == before {
			continue
		}
		changed = append(changed, current)
		if current.empty() {
			r.removeLocked(current)
			ended = append(ended, current)
		}
		r.watchAlone(current)
	}
	r.mu.Unlock()

	for _, current := range ended {
		if r.onLeave != nil {
			r.onLeave(current.conversationID, nil, true)
		}
		r.finishIfEmpty(current, true)
	}
	for _, current := range changed {
		r.announce(current.conversationID)
	}
}

func (m *musicRooms) suspend() []mediaHandoff {
	m.mu.Lock()
	defer m.mu.Unlock()

	var saved []mediaHandoff
	for conversationID, room := range m.rooms {
		m.stopTimersLocked(room)
		if room.current == nil {
			continue
		}
		saved = append(saved, mediaHandoff{
			ConversationID: conversationID,
			Phase:          room.phase,
			Current:        room.current,
			Queue:          room.queue,
			StartedAtMs:    room.startedAtMs,
			PausedAtMs:     room.pausedAtMs,
			Counted:        room.counted,
		})
	}
	clear(m.rooms)
	return saved
}

func (m *musicRooms) recover(saved []mediaHandoff, kept map[string]bool) {
	m.mu.Lock()
	defer m.mu.Unlock()

	for _, media := range saved {
		if media.Current == nil || !kept[media.ConversationID] {
			continue
		}
		room := m.ensureLocked(media.ConversationID)
		room.phase = media.Phase
		room.current = media.Current
		room.queue = media.Queue
		room.startedAtMs = media.StartedAtMs
		room.pausedAtMs = media.PausedAtMs
		room.counted = media.Counted
		if room.phase == protocol.MusicPhase_MUSIC_PHASE_PLAYING {
			m.scheduleEndLocked(room)
		}
	}
}
