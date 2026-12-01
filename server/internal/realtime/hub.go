package realtime

import (
	"log/slog"
	"sync"

	"github.com/coder/websocket"
	"google.golang.org/protobuf/proto"

	"ludra/internal/protocol"
)

type activityEntry struct {
	name string
	seq  uint64
}

type activityDelta struct {
	visible        string
	visibleChanged bool
	own            string
	ownChanged     bool
}

type hub struct {
	mu         sync.RWMutex
	sessions   map[string]map[*session]struct{}
	chosen     map[string]protocol.Presence
	activities map[string]map[*session]activityEntry
	seq        uint64
}

func newHub() *hub {
	return &hub{
		sessions:   make(map[string]map[*session]struct{}),
		chosen:     make(map[string]protocol.Presence),
		activities: make(map[string]map[*session]activityEntry),
	}
}

func (h *hub) register(userID string, s *session, chosen protocol.Presence) (appeared bool) {
	h.mu.Lock()
	defer h.mu.Unlock()

	before := h.visible(userID)
	if h.sessions[userID] == nil {
		h.sessions[userID] = make(map[*session]struct{})
	}
	h.sessions[userID][s] = struct{}{}
	h.chosen[userID] = chosen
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
	}

	afterVisible := h.visibleActivity(userID)
	afterOwn := h.rawActivity(userID)
	delta = activityDelta{
		visible:        afterVisible,
		visibleChanged: beforeVisible != afterVisible,
		own:            afterOwn,
		ownChanged:     beforeOwn != afterOwn,
	}
	return before && !h.visible(userID), delta
}

func (h *hub) setStatus(userID string, chosen protocol.Presence) (changed bool, activity string, activityChanged bool) {
	h.mu.Lock()
	defer h.mu.Unlock()

	before := h.status(userID)
	beforeActivity := h.visibleActivity(userID)
	h.chosen[userID] = chosen
	afterActivity := h.visibleActivity(userID)
	return before != h.status(userID), afterActivity, beforeActivity != afterActivity
}

func (h *hub) setActivity(userID string, s *session, name string) activityDelta {
	h.mu.Lock()
	defer h.mu.Unlock()

	beforeVisible := h.visibleActivity(userID)
	beforeOwn := h.rawActivity(userID)

	if _, ok := h.sessions[userID][s]; !ok {
		return activityDelta{visible: beforeVisible, own: beforeOwn}
	}

	if name == "" {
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
		h.activities[userID][s] = activityEntry{name: name, seq: h.seq}
	}

	afterVisible := h.visibleActivity(userID)
	afterOwn := h.rawActivity(userID)
	return activityDelta{
		visible:        afterVisible,
		visibleChanged: beforeVisible != afterVisible,
		own:            afterOwn,
		ownChanged:     beforeOwn != afterOwn,
	}
}

func (h *hub) rawActivity(userID string) string {
	entries := h.activities[userID]
	if len(entries) == 0 {
		return ""
	}
	var latest activityEntry
	for _, entry := range entries {
		if entry.seq >= latest.seq {
			latest = entry
		}
	}
	return latest.name
}

func (h *hub) visibleActivity(userID string) string {
	if !h.visible(userID) {
		return ""
	}
	return h.rawActivity(userID)
}

func (h *hub) activityOf(userID string) string {
	h.mu.RLock()
	defer h.mu.RUnlock()

	return h.visibleActivity(userID)
}

func (h *hub) ownActivity(userID string) string {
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
