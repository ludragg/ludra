package unfurl

import (
	"bytes"
	"errors"
	"image"
	_ "image/gif"
	"image/jpeg"
	_ "image/png"

	"golang.org/x/image/draw"
	_ "golang.org/x/image/webp"
)

const (
	thumbnailSide   = 640
	maxSourcePixels = 8_000_000
	maxPlanarPixels = 4_000_000
)

var (
	errBadImage = errors.New("bad image")
	decoding    = make(chan struct{}, 1)
)

func thumbnail(data []byte) ([]byte, int, int, error) {
	config, format, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil || config.Width <= 0 || config.Height <= 0 {
		return nil, 0, 0, errBadImage
	}
	limit := maxSourcePixels
	if format == "jpeg" && heavyJPEG(data) {
		limit = maxPlanarPixels
	}
	if config.Width*config.Height > limit {
		return nil, 0, 0, errBadImage
	}
	decoding <- struct{}{}
	defer func() { <-decoding }()
	source, _, err := image.Decode(bytes.NewReader(data))
	if err != nil {
		return nil, 0, 0, errBadImage
	}

	width, height := fit(config.Width, config.Height)
	target := image.NewRGBA(image.Rect(0, 0, width, height))
	draw.ApproxBiLinear.Scale(target, target.Bounds(), source, source.Bounds(), draw.Src, nil)

	var out bytes.Buffer
	if err := jpeg.Encode(&out, target, &jpeg.Options{Quality: 82}); err != nil {
		return nil, 0, 0, err
	}
	return out.Bytes(), width, height, nil
}

func fit(width, height int) (int, int) {
	scale := min(1, float64(thumbnailSide)/float64(width), float64(thumbnailSide)/float64(height))
	return max(1, int(float64(width)*scale)), max(1, int(float64(height)*scale))
}

func heavyJPEG(data []byte) bool {
	for i := 2; i+3 < len(data); {
		if data[i] != 0xFF {
			return false
		}
		marker := data[i+1]
		if marker == 0xC2 || marker == 0xC6 || marker == 0xCA || marker == 0xCE {
			return true
		}
		if marker == 0xDA {
			return false
		}
		if marker >= 0xC0 && marker <= 0xCF && marker != 0xC4 && marker != 0xC8 && marker != 0xCC {
			return i+9 < len(data) && data[i+9] == 4
		}
		i += 2 + (int(data[i+2])<<8 | int(data[i+3]))
	}
	return false
}
