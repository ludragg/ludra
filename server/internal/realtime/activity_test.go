package realtime

import (
	"bytes"
	"image"
	"image/color"
	"image/png"
	"strings"
	"testing"

	"ludra/internal/protocol"
)

func makeTestPNG(t *testing.T, width, height int) []byte {
	t.Helper()
	img := image.NewNRGBA(image.Rect(0, 0, width, height))
	img.SetNRGBA(0, 0, color.NRGBA{R: 199, G: 125, B: 255, A: 255})
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatalf("encode png: %v", err)
	}
	return buf.Bytes()
}

func TestHubActivityVisibility(t *testing.T) {
	h := newHub()
	s := &session{}
	icon := makeTestPNG(t, 32, 32)

	h.register("u1", s, protocol.Presence_PRESENCE_ONLINE)

	delta := h.setActivity("u1", s, activityState{name: "Counter-Strike 2", icon: icon})
	if !delta.visibleChanged || delta.visible.name != "Counter-Strike 2" || !bytes.Equal(delta.visible.icon, icon) {
		t.Fatalf("got %+v, want Counter-Strike 2 with icon changed", delta)
	}
	if got := h.activityOf("u1"); got.name != "Counter-Strike 2" || !bytes.Equal(got.icon, icon) {
		t.Fatalf("activityOf = %+v, want Counter-Strike 2 with icon", got)
	}

	_, act, actChanged := h.setStatus("u1", protocol.Presence_PRESENCE_AWAY)
	if actChanged || act.name != "Counter-Strike 2" {
		t.Fatalf("away transition got (%+v, %v), want Counter-Strike 2 unchanged", act, actChanged)
	}

	_, act, actChanged = h.setStatus("u1", protocol.Presence_PRESENCE_INVISIBLE)
	if !actChanged || act.name != "" || len(act.icon) != 0 {
		t.Fatalf("invisible transition got (%+v, %v), want empty changed", act, actChanged)
	}
	if got := h.activityOf("u1"); got.name != "" || len(got.icon) != 0 {
		t.Fatalf("invisible activityOf = %+v, want empty", got)
	}

	delta = h.setActivity("u1", s, activityState{name: "Valorant", icon: icon})
	if delta.visibleChanged || delta.visible.name != "" || !delta.ownChanged || delta.own.name != "Valorant" {
		t.Fatalf("setActivity while invisible got %+v", delta)
	}

	_, act, actChanged = h.setStatus("u1", protocol.Presence_PRESENCE_ONLINE)
	if !actChanged || act.name != "Valorant" || !bytes.Equal(act.icon, icon) {
		t.Fatalf("visible transition got (%+v, %v), want Valorant with icon", act, actChanged)
	}

	vanished, delta := h.unregister("u1", s)
	if !vanished || !delta.visibleChanged || delta.visible.name != "" || len(delta.visible.icon) != 0 {
		t.Fatalf("unregister got vanished=%v delta=%+v", vanished, delta)
	}
	if got := h.activityOf("u1"); got.name != "" || len(got.icon) != 0 {
		t.Fatalf("post-unregister activityOf = %+v, want empty", got)
	}
}

func TestHubActivityPerSession(t *testing.T) {
	h := newHub()
	desktop := &session{}
	laptop := &session{}
	csIcon := makeTestPNG(t, 32, 32)
	hkIcon := makeTestPNG(t, 16, 16)

	h.register("u1", desktop, protocol.Presence_PRESENCE_ONLINE)
	h.register("u1", laptop, protocol.Presence_PRESENCE_ONLINE)

	h.setActivity("u1", desktop, activityState{name: "Counter-Strike 2", icon: csIcon})

	delta := h.setActivity("u1", laptop, activityState{})
	if delta.visibleChanged || delta.visible.name != "Counter-Strike 2" {
		t.Fatalf("idle session clear disturbed publisher: %+v", delta)
	}

	vanished, delta := h.unregister("u1", desktop)
	if vanished {
		t.Fatalf("expected user to stay online on laptop")
	}
	if !delta.visibleChanged || delta.visible.name != "" || len(delta.visible.icon) != 0 || !delta.ownChanged {
		t.Fatalf("closing publishing session should clear activity and icon, got %+v", delta)
	}

	h.register("u1", desktop, protocol.Presence_PRESENCE_ONLINE)
	h.setActivity("u1", desktop, activityState{name: "Counter-Strike 2", icon: csIcon})
	h.setActivity("u1", laptop, activityState{name: "Hollow Knight", icon: hkIcon})
	if got := h.activityOf("u1"); got.name != "Hollow Knight" || !bytes.Equal(got.icon, hkIcon) {
		t.Fatalf("activityOf = %+v, want Hollow Knight with hkIcon", got)
	}

	vanished, delta = h.unregister("u1", laptop)
	if vanished || !delta.visibleChanged || delta.visible.name != "Counter-Strike 2" || !bytes.Equal(delta.visible.icon, csIcon) {
		t.Fatalf("fallback to remaining session failed: vanished=%v delta=%+v", vanished, delta)
	}

	h.setStatus("u1", protocol.Presence_PRESENCE_INVISIBLE)
	h.register("u1", laptop, protocol.Presence_PRESENCE_INVISIBLE)
	vanished, delta = h.unregister("u1", desktop)
	if vanished || delta.visibleChanged || delta.visible.name != "" || !delta.ownChanged || delta.own.name != "" {
		t.Fatalf("invisible session disconnect leaked or failed to clear own: vanished=%v delta=%+v", vanished, delta)
	}
}

func TestSanitizeActivity(t *testing.T) {
	if got := sanitizeActivity("  Counter-Strike\n\t2  "); got != "Counter-Strike 2" {
		t.Fatalf("sanitizeActivity = %q, want %q", got, "Counter-Strike 2")
	}

	if got := sanitizeActivity("‮Hades​"); got != "Hades" {
		t.Fatalf("sanitizeActivity = %q, want %q", got, "Hades")
	}

	long := strings.Repeat("a", maxActivityLength+20)
	if got := sanitizeActivity(long); len([]rune(got)) != maxActivityLength {
		t.Fatalf("len = %d, want %d", len([]rune(got)), maxActivityLength)
	}
}

func TestSanitizeActivityIcon(t *testing.T) {
	valid := makeTestPNG(t, 32, 32)
	got := sanitizeActivityIcon(valid)
	if len(got) == 0 {
		t.Fatalf("expected valid 32x32 PNG to pass sanitization")
	}
	cfg, err := png.DecodeConfig(bytes.NewReader(got))
	if err != nil || cfg.Width != 32 || cfg.Height != 32 {
		t.Fatalf("re-encoded icon config = (%+v, %v), want 32x32 PNG", cfg, err)
	}

	if got := sanitizeActivityIcon([]byte("<svg></svg>")); got != nil {
		t.Fatalf("non-PNG input must be rejected")
	}

	oversized := makeTestPNG(t, 128, 128)
	if got := sanitizeActivityIcon(oversized); got != nil {
		t.Fatalf("oversized 128x128 PNG must be rejected")
	}

	if got := sanitizeActivityIcon(make([]byte, maxActivityIconInput+1)); got != nil {
		t.Fatalf("input exceeding max byte size must be rejected")
	}
}
