package realtime

import (
	"sync"
	"testing"
	"time"
)

func TestDirectRoomOutcomes(t *testing.T) {
	answered := &room{pair: []string{"a", "b"}, metAt: time.Now().Add(-7 * time.Minute)}
	if outcome, duration := answered.result(); outcome != "completed" || duration < 7*time.Minute {
		t.Fatalf("answered call finished as %s %v", outcome, duration)
	}
	declined := &room{pair: []string{"a", "b"}, declined: true}
	if outcome, duration := declined.result(); outcome != "declined" || duration != 0 {
		t.Fatalf("declined call finished as %s %v", outcome, duration)
	}
	alone := &room{pair: []string{"a", "b"}, startedAt: time.Now().Add(-time.Minute)}
	if outcome, duration := alone.result(); outcome != "missed" || duration != 0 {
		t.Fatalf("unanswered call finished as %s %v", outcome, duration)
	}
}

func TestCloseAllFinishesGroupRoomsOnce(t *testing.T) {
	var mu sync.Mutex
	var done []time.Duration
	registry := newRooms(func(_, messageID, _ string, duration time.Duration) {
		mu.Lock()
		defer mu.Unlock()
		if messageID == "g1" {
			done = append(done, duration)
		}
	}, nil)
	member := &session{}
	registry.byID["room"] = &room{
		id: "room", conversationID: "conversation", messageID: "g1",
		sessions: map[*session]string{member: "user"}, startedAt: time.Now().Add(-12 * time.Minute),
		voice: map[string]voiceState{}, direct: map[string]bool{}, previews: map[string]string{},
	}
	registry.byConversation["conversation"] = registry.byID["room"]
	registry.byUser["user"] = registry.byID["room"]

	registry.closeAll()
	registry.closeAll()

	if len(done) != 1 || done[0] < 12*time.Minute {
		t.Fatalf("group call finished as %v", done)
	}
	if len(registry.byID) != 0 || len(registry.byUser) != 0 || len(registry.byConversation) != 0 {
		t.Fatal("rooms left after closeAll")
	}
}
