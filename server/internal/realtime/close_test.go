package realtime

import (
	"sync"
	"testing"
	"time"

	"ludra/internal/chat"
	"ludra/internal/protocol"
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

func TestStopAllKeepsCallsOngoing(t *testing.T) {
	var mu sync.Mutex
	finished := 0
	registry := newRooms(func(_, _, _ string, _ time.Duration) {
		mu.Lock()
		defer mu.Unlock()
		finished++
	}, nil)
	member := &session{}
	registry.byID["room"] = &room{
		id: "room", conversationID: "conversation", messageID: "g1",
		sessions: map[*session]string{member: "user"}, startedAt: time.Now().Add(-12 * time.Minute),
		voice: map[string]voiceState{}, direct: map[string]bool{}, previews: map[string]string{},
	}
	registry.byConversation["conversation"] = registry.byID["room"]
	registry.byUser["user"] = registry.byID["room"]

	registry.stopAll()

	if finished != 0 {
		t.Fatalf("stopAll finished %d calls", finished)
	}
	if len(registry.byID) != 0 || len(registry.byUser) != 0 || len(registry.byConversation) != 0 {
		t.Fatal("rooms left after stopAll")
	}
}

func TestRecoveredCallKeepsItsMessage(t *testing.T) {
	var mu sync.Mutex
	outcomes := map[string]string{}
	registry := newRooms(func(_, messageID, outcome string, _ time.Duration) {
		mu.Lock()
		defer mu.Unlock()
		outcomes[messageID] = outcome
	}, nil)
	started := time.Now().Add(-10 * time.Minute)
	registry.recover([]chat.OngoingCall{
		{MessageID: "m1", ConversationID: "c1", StartedAt: started, Group: true},
		{MessageID: "m2", ConversationID: "c2", StartedAt: started, Group: false},
	}, time.Hour)

	member := &session{user: &protocol.User{Id: "user"}}
	current, created, ok := registry.join("c1", member, false)
	if !ok || !created || !current.recovered || current.messageID != "m1" || !current.startedAt.Equal(started) {
		t.Fatalf("recovered room %+v created=%v ok=%v", current, created, ok)
	}

	registry.expireRecovery()
	mu.Lock()
	defer mu.Unlock()
	if _, found := outcomes["m1"]; found {
		t.Fatal("reclaimed call was finished")
	}
	if outcomes["m2"] != "completed" {
		t.Fatalf("unclaimed direct call finished as %q", outcomes["m2"])
	}
}
