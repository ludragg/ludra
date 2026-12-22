package realtime

import (
	"log/slog"
	"sync"

	"github.com/coder/websocket"
	"google.golang.org/protobuf/proto"

	"ludra/internal/account"
	"ludra/internal/protocol"
)

type activityEntry struct {
	state activityState
	seq   uint64
}

type activityDelta struct {
	visible        activityState
	visibleChanged bool
	own            activityState
	ownChanged     bool
}

type hub struct {
	mu         sync.RWMutex
	sessions   map[string]map[*session]struct{}
	chosen     map[string]protocol.Presence
	activities map[string]map[*session]activityEntry
	audiences  map[string]string
	seq        uint64
}

func newHub() *hub {
	return &hub{
		sessions:   make(map[string]map[*session]struct{}),
		chosen:     make(map[string]protocol.Presence),
		activities: make(map[string]map[*session]activityEntry),
		audiences:  make(map[string]string),
	}
}

func (h *hub) register(userID string, s *session, chosen protocol.Presence) (appeared bool) {
	h.mu.Lock()
	defer h.mu.Unlock()

	before := h.visible(userID)
	if h.sessions[userID] == nil {
		h.sessions[userID] = make(map[*session]struct{})
	}
	if len(h.sessions[userID]) == 0 {
		h.chosen[userID] = chosen
	}
	h.sessions[userID][s] = struct{}{}
	return !before && h.visible(userID)
}

func (h *hub) unregister(userID string, s *session) (vanished bool, delta activityDelta) {
	h.mu.Lock()
	defer h.mu.Unlock()

	before := h.visible(userID)
	beforeVisible := h.visibleActivity(userID)
	beforeOwn := h.rawActivity(userID)

	delete(h.sessions[userID], s)
	if entries := h.activities[userID]; entries != nil {
		delete(entries, s)
		if len(entries) == 0 {
			delete(h.activities, userID)
		}
	}
	if len(h.sessions[userID]) == 0 {
		delete(h.sessions, userID)
		delete(h.chosen, userID)
		delete(h.activities, userID)
		delete(h.audiences, userID)
	}

	afterVisible := h.visibleActivity(userID)
	afterOwn := h.rawActivity(userID)
	delta = activityDelta{
		visible:        afterVisible,
		visibleChanged: !beforeVisible.equal(afterVisible),
		own:            afterOwn,
		ownChanged:     !beforeOwn.equal(afterOwn),
	}
	return before && !h.visible(userID), delta
}

func (h *hub) setStatus(userID string, chosen protocol.Presence) (changed bool, activity activityState, activityChanged bool) {
	h.mu.Lock()
	defer h.mu.Unlock()

	before := h.status(userID)
	beforeActivity := h.visibleActivity(userID)
	h.chosen[userID] = chosen
	afterActivity := h.visibleActivity(userID)
	return before != h.status(userID), afterActivity, !beforeActivity.equal(afterActivity)
}

func (h *hub) setActivity(userID string, s *session, next activityState) activityDelta {
	h.mu.Lock()
	defer h.mu.Unlock()

	beforeVisible := h.visibleActivity(userID)
	beforeOwn := h.rawActivity(userID)

	if _, ok := h.sessions[userID][s]; !ok {
		return activityDelta{visible: beforeVisible, own: beforeOwn}
	}

	if next.name == "" {
		if entries := h.activities[userID]; entries != nil {
			delete(entries, s)
			if len(entries) == 0 {
				delete(h.activities, userID)
			}
		}
	} else {
		if h.activities[userID] == nil {
			h.activities[userID] = make(map[*session]activityEntry)
		}
		h.seq++
		h.activities[userID][s] = activityEntry{state: next, seq: h.seq}
	}

	afterVisible := h.visibleActivity(userID)
	afterOwn := h.rawActivity(userID)
	return activityDelta{
		visible:        afterVisible,
		visibleChanged: !beforeVisible.equal(afterVisible),
		own:            afterOwn,
		ownChanged:     !beforeOwn.equal(afterOwn),
	}
}

func (h *hub) rawActivity(userID string) activityState {
	entries := h.activities[userID]
	if len(entries) == 0 {
		return activityState{}
	}
	var latest activityEntry
	for _, entry := range entries {
		if entry.seq >= latest.seq {
			latest = entry
		}
	}
	return latest.state
}

func (h *hub) visibleActivity(userID string) activityState {
	if !h.visible(userID) || h.audiences[userID] == account.VisibilityPrivate {
		return activityState{}
	}
	return h.rawActivity(userID)
}

func (h *hub) activityOf(userID string) activityState {
	h.mu.RLock()
	defer h.mu.RUnlock()

	return h.visibleActivity(userID)
}

func (h *hub) publicActivityOf(userID string) activityState {
	h.mu.RLock()
	defer h.mu.RUnlock()

	if h.audiences[userID] != account.VisibilityPublic {
		return activityState{}
	}
	return h.visibleActivity(userID)
}

func (h *hub) setAudience(userID, visibility string) {
	h.mu.Lock()
	defer h.mu.Unlock()

	h.audiences[userID] = visibility
}

func (h *hub) audience(userID string) string {
	h.mu.RLock()
	defer h.mu.RUnlock()

	if visibility, ok := h.audiences[userID]; ok {
		return visibility
	}
	return account.VisibilityFriends
}

func (h *hub) ownActivity(userID string) activityState {
	h.mu.RLock()
	defer h.mu.RUnlock()

	return h.rawActivity(userID)
}

func (h *hub) status(userID string) protocol.Presence {
	if !h.visible(userID) {
		return protocol.Presence_PRESENCE_OFFLINE
	}
	return h.chosen[userID]
}

func (h *hub) connected(userID string) bool {
	h.mu.RLock()
	defer h.mu.RUnlock()
	return len(h.sessions[userID]) > 0
}

func (h *hub) visible(userID string) bool {
	return len(h.sessions[userID]) > 0 && h.chosen[userID] != protocol.Presence_PRESENCE_INVISIBLE
}

func (h *hub) disconnect(userID string, keep *session) {
	h.mu.RLock()
	targets := make([]*session, 0, len(h.sessions[userID]))
	for s := range h.sessions[userID] {
		if s != keep {
			targets = append(targets, s)
		}
	}
	h.mu.RUnlock()

	for _, s := range targets {
		go s.conn.Close(websocket.StatusPolicyViolation, "session revoked")
	}
}

func (h *hub) presence(userID string) protocol.Presence {
	h.mu.RLock()
	defer h.mu.RUnlock()

	return h.status(userID)
}

func (h *hub) publish(userIDs []string, frame *protocol.ServerFrame, skip *session) {
	data, err := proto.Marshal(frame)
	if err != nil {
		slog.Error("marshal frame", "error", err)
		return
	}

	h.mu.RLock()
	defer h.mu.RUnlock()

	for _, userID := range userIDs {
		for s := range h.sessions[userID] {
			if s != skip {
				s.push(data)
			}
		}
	}
}

func (h *hub) offer(userIDs []string, frame *protocol.ServerFrame) {
	data, err := proto.Marshal(frame)
	if err != nil {
		slog.Error("marshal frame", "error", err)
		return
	}

	h.mu.RLock()
	defer h.mu.RUnlock()

	for _, userID := range userIDs {
		for s := range h.sessions[userID] {
			s.deliver(data)
		}
	}
}

func (h *hub) broadcast(frame *protocol.ServerFrame) {
	data, err := proto.Marshal(frame)
	if err != nil {
		slog.Error("marshal frame", "error", err)
		return
	}

	h.mu.RLock()
	defer h.mu.RUnlock()

	for _, sessions := range h.sessions {
		for s := range sessions {
			s.push(data)
		}
	}
}
