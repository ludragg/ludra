package realtime

import (
	"bytes"
	"image"
	"image/draw"
	"image/png"
	"strings"
	"unicode"

	"ludra/internal/protocol"
)

const (
	maxActivityLength    = 80
	maxActivityIconInput = 16 << 10
	maxActivityIconBytes = 8 << 10
	maxActivityIconDim   = 64
)

type activityState struct {
	name string
	icon []byte
}

func (a activityState) equal(other activityState) bool {
	return a.name == other.name && bytes.Equal(a.icon, other.icon)
}

func applyActivity(user *protocol.User, state activityState) {
	user.Activity = state.name
	user.ActivityIcon = state.icon
}

func sanitizeActivity(raw string) string {
	var b strings.Builder
	b.Grow(len(raw))
	space := false
	for _, r := range raw {
		if unicode.Is(unicode.Cf, r) {
			continue
		}
		if unicode.IsControl(r) || unicode.IsSpace(r) {
			if b.Len() > 0 {
				space = true
			}
			continue
		}
		if space {
			b.WriteByte(' ')
			space = false
		}
		b.WriteRune(r)
	}
	runes := []rune(b.String())
	if len(runes) > maxActivityLength {
		return strings.TrimSpace(string(runes[:maxActivityLength]))
	}
	return string(runes)
}

func sanitizeActivityIcon(raw []byte) []byte {
	if len(raw) == 0 || len(raw) > maxActivityIconInput {
		return nil
	}
	cfg, err := png.DecodeConfig(bytes.NewReader(raw))
	if err != nil || cfg.Width <= 0 || cfg.Height <= 0 || cfg.Width > maxActivityIconDim || cfg.Height > maxActivityIconDim {
		return nil
	}
	src, err := png.Decode(bytes.NewReader(raw))
	if err != nil {
		return nil
	}
	bounds := image.Rect(0, 0, cfg.Width, cfg.Height)
	dst := image.NewNRGBA(bounds)
	draw.Draw(dst, bounds, src, src.Bounds().Min, draw.Src)

	var out bytes.Buffer
	encoder := png.Encoder{CompressionLevel: png.BestCompression}
	if err := encoder.Encode(&out, dst); err != nil {
		return nil
	}
	if out.Len() == 0 || out.Len() > maxActivityIconBytes {
		return nil
	}
	return out.Bytes()
}
