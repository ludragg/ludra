package imaging

import (
	"bytes"
	"image/gif"

	"golang.org/x/image/webp"
)

const (
	bannerWidth    = 560
	bannerHeight   = 340
	maxBannerBytes = 256 << 10

	MaxAnimationBytes = 5 << 20
	maxAnimationSide  = 2048
)

func ValidPhotoAnimation(data []byte) bool {
	return validAnimation(data)
}

func ValidBanner(data []byte) bool {
	if validAnimation(data) {
		return true
	}
	if len(data) == 0 || len(data) > maxBannerBytes {
		return false
	}
	config, err := webp.DecodeConfig(bytes.NewReader(data))
	return err == nil && config.Width == bannerWidth && config.Height == bannerHeight
}

func validAnimation(data []byte) bool {
	if len(data) == 0 || len(data) > MaxAnimationBytes {
		return false
	}
	config, err := gif.DecodeConfig(bytes.NewReader(data))
	return err == nil && config.Width > 0 && config.Height > 0 &&
		config.Width <= maxAnimationSide && config.Height <= maxAnimationSide && decodableAnimation(data)
}
