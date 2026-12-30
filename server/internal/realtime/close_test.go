package realtime

import (
	"encoding/json"
	"slices"
	"sync"
	"testing"
	"time"

	"ludra/internal/chat"
	"ludra/internal/music"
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

func TestSuspendKeepsCallsOngoing(t *testing.T) {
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

	saved := registry.suspend()
	if len(saved) != 1 || saved[0].ID != "room" || saved[0].Members[0].UserID != "user" {
		t.Fatalf("suspend saved %+v", saved)
	}

	if finished != 0 {
		t.Fatalf("suspend finished %d calls", finished)
	}
	if len(registry.byID) != 0 || len(registry.byUser) != 0 || len(registry.byConversation) != 0 {
		t.Fatal("rooms left after suspend")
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
	}, nil, time.Hour)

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

func TestHandoffKeepsEveryoneInTheCall(t *testing.T) {
	before := newRooms(func(_, _, _ string, _ time.Duration) {}, nil)
	ana := &session{user: &protocol.User{Id: "ana"}}
	bia := &session{user: &protocol.User{Id: "bia"}}
	first, _, _ := before.join("c1", ana, true)
	before.join("c1", bia, false)
	before.attachMessage(first.id, "m1")
	before.setVoice(first.id, ana, voiceState{muted: true, sharing: true, viewers: []string{"bia"}}, nil)
	media := newMusicRooms(nil)
	media.addAll("c1", []music.TrackInfo{{VideoID: "aaaaaaaaaaa", DurationSeconds: 200}, {VideoID: "bbbbbbbbbbb"}}, "ana")
	playing := media.state("c1")

	data, err := json.Marshal(handoff{Calls: before.suspend(), Music: media.suspend()})
	if err != nil {
		t.Fatal(err)
	}
	if _, _, ok := before.join("c1", ana, false); ok {
		t.Fatal("joined a suspended server")
	}
	var state handoff
	if err := json.Unmarshal(data, &state); err != nil {
		t.Fatal(err)
	}

	finished := map[string]string{}
	announced := 0
	after := newRooms(func(_, messageID, outcome string, _ time.Duration) { finished[messageID] = outcome }, nil)
	after.announce = func(string) { announced++ }
	kept := after.recover([]chat.OngoingCall{{MessageID: "m1", ConversationID: "c1", StartedAt: first.startedAt, Group: true}}, state.Calls, time.Hour)
	restored := newMusicRooms(nil)
	restored.recover(state.Music, kept)
	defer restored.clearAll()

	call := after.state("c1")
	if call.Id != first.id || !slices.Equal(call.ParticipantIds, []string{"ana", "bia"}) || !slices.Equal(call.MutedIds, []string{"ana"}) ||
		!slices.Equal(call.SharingIds, []string{"ana"}) || !slices.Equal(call.DirectIds, []string{"ana"}) {
		t.Fatalf("restored call %+v", call)
	}
	back := restored.state("c1")
	if back.StartedAtMs != playing.StartedAtMs || back.Phase != playing.Phase || len(back.Queue) != 1 || back.Current.ItemId != playing.Current.ItemId {
		t.Fatalf("restored music %+v", back)
	}
	if len(after.usersOf("c1")) != 0 {
		t.Fatal("absent members count as connected")
	}

	returned := &session{user: &protocol.User{Id: "ana"}}
	if _, created, ok := after.join("c1", returned, true); !ok || created {
		t.Fatal("returning member started another call")
	}
	if !after.state("c1").StartedAt.AsTime().Equal(first.startedAt) || after.byConversation["c1"].alone != nil {
		t.Fatal("returning member changed the call")
	}

	after.expireRecovery()
	if got := after.state("c1").ParticipantIds; !slices.Equal(got, []string{"ana"}) || announced == 0 || len(finished) != 0 {
		t.Fatalf("after the grace: %v announced=%d finished=%v", got, announced, finished)
	}
	after.leave(returned)
	if finished["m1"] != "completed" {
		t.Fatalf("call finished as %q", finished["m1"])
	}
}

func TestAbandonedHandoffEndsTheCall(t *testing.T) {
	finished := map[string]string{}
	emptied := 0
	registry := newRooms(func(_, messageID, outcome string, _ time.Duration) { finished[messageID] = outcome }, func(_ string, s *session, empty bool) {
		if s == nil && empty {
			emptied++
		}
	})
	started := time.Now().Add(-time.Minute)
	registry.recover([]chat.OngoingCall{{MessageID: "m1", ConversationID: "c1", StartedAt: started}}, []callHandoff{{
		ID: "room", ConversationID: "c1", MessageID: "m1", StartedAt: started, MetAt: started, Pair: []string{"ana", "bia"},
		Members: []memberHandoff{{UserID: "ana"}, {UserID: "bia"}},
	}}, time.Hour)
	registry.expireRecovery()
	if registry.exists("c1") || finished["m1"] != "completed" || emptied != 1 {
		t.Fatalf("exists=%v finished=%v emptied=%d", registry.exists("c1"), finished, emptied)
	}
}
