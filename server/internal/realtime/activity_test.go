package realtime

import (
	"strings"
	"testing"

	"ludra/internal/protocol"
)

func TestHubActivityVisibility(t *testing.T) {
	h := newHub()
	s := &session{}

	h.register("u1", s, protocol.Presence_PRESENCE_ONLINE)

	delta := h.setActivity("u1", s, "Counter-Strike 2")
	if !delta.visibleChanged || delta.visible != "Counter-Strike 2" || !delta.ownChanged || delta.own != "Counter-Strike 2" {
		t.Fatalf("got %+v, want Counter-Strike 2 changed", delta)
	}
	if got := h.activityOf("u1"); got != "Counter-Strike 2" {
		t.Fatalf("activityOf = %q, want %q", got, "Counter-Strike 2")
	}

	_, act, actChanged := h.setStatus("u1", protocol.Presence_PRESENCE_AWAY)
	if actChanged || act != "Counter-Strike 2" {
		t.Fatalf("away transition got (%q, %v), want (%q, false)", act, actChanged, "Counter-Strike 2")
	}

	_, act, actChanged = h.setStatus("u1", protocol.Presence_PRESENCE_INVISIBLE)
	if !actChanged || act != "" {
		t.Fatalf("invisible transition got (%q, %v), want (%q, true)", act, actChanged, "")
	}
	if got := h.activityOf("u1"); got != "" {
		t.Fatalf("invisible activityOf = %q, want empty", got)
	}

	delta = h.setActivity("u1", s, "Valorant")
	if delta.visibleChanged || delta.visible != "" || !delta.ownChanged || delta.own != "Valorant" {
		t.Fatalf("setActivity while invisible got %+v", delta)
	}

	_, act, actChanged = h.setStatus("u1", protocol.Presence_PRESENCE_ONLINE)
	if !actChanged || act != "Valorant" {
		t.Fatalf("visible transition got (%q, %v), want (%q, true)", act, actChanged, "Valorant")
	}

	vanished, delta := h.unregister("u1", s)
	if !vanished || !delta.visibleChanged || delta.visible != "" {
		t.Fatalf("unregister got vanished=%v delta=%+v", vanished, delta)
	}
	if got := h.activityOf("u1"); got != "" {
		t.Fatalf("post-unregister activityOf = %q, want empty", got)
	}
}

func TestHubActivityPerSession(t *testing.T) {
	h := newHub()
	desktop := &session{}
	laptop := &session{}

	h.register("u1", desktop, protocol.Presence_PRESENCE_ONLINE)
	h.register("u1", laptop, protocol.Presence_PRESENCE_ONLINE)

	h.setActivity("u1", desktop, "Counter-Strike 2")

	delta := h.setActivity("u1", laptop, "")
	if delta.visibleChanged || delta.visible != "Counter-Strike 2" {
		t.Fatalf("idle session clear disturbed publisher: %+v", delta)
	}

	vanished, delta := h.unregister("u1", desktop)
	if vanished {
		t.Fatalf("expected user to stay online on laptop")
	}
	if !delta.visibleChanged || delta.visible != "" || !delta.ownChanged || delta.own != "" {
		t.Fatalf("closing publishing session should clear activity, got %+v", delta)
	}
	if got := h.activityOf("u1"); got != "" {
		t.Fatalf("activityOf after publishing session closed = %q, want empty", got)
	}

	h.register("u1", desktop, protocol.Presence_PRESENCE_ONLINE)
	h.setActivity("u1", desktop, "Counter-Strike 2")
	h.setActivity("u1", laptop, "Hollow Knight")
	if got := h.activityOf("u1"); got != "Hollow Knight" {
		t.Fatalf("activityOf = %q, want latest %q", got, "Hollow Knight")
	}

	vanished, delta = h.unregister("u1", laptop)
	if vanished || !delta.visibleChanged || delta.visible != "Counter-Strike 2" {
		t.Fatalf("fallback to remaining session failed: vanished=%v delta=%+v", vanished, delta)
	}

	h.setStatus("u1", protocol.Presence_PRESENCE_INVISIBLE)
	h.register("u1", laptop, protocol.Presence_PRESENCE_INVISIBLE)
	vanished, delta = h.unregister("u1", desktop)
	if vanished || delta.visibleChanged || delta.visible != "" || !delta.ownChanged || delta.own != "" {
		t.Fatalf("invisible session disconnect leaked or failed to clear own: vanished=%v delta=%+v", vanished, delta)
	}
}

func TestSanitizeActivity(t *testing.T) {
	if got := sanitizeActivity("  Counter-Strike\n\t2  "); got != "Counter-Strike 2" {
		t.Fatalf("sanitizeActivity = %q, want %q", got, "Counter-Strike 2")
	}

	long := strings.Repeat("a", maxActivityLength+20)
	if got := sanitizeActivity(long); len([]rune(got)) != maxActivityLength {
		t.Fatalf("len = %d, want %d", len([]rune(got)), maxActivityLength)
	}
}
