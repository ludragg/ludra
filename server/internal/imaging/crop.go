package imaging

import (
	"bytes"
	"context"
	"errors"
	"image"
	"image/color"
	"image/gif"
)

var errInvalidCrop = errors.New("invalid animation crop")

var decoding = make(chan struct{}, 1)

func CropAnimation(ctx context.Context, data []byte, area image.Rectangle) ([]byte, error) {
	if !validAnimation(data) {
		return nil, errInvalidCrop
	}
	config, err := gif.DecodeConfig(bytes.NewReader(data))
	if err != nil {
		return nil, err
	}
	whole := image.Rect(0, 0, config.Width, config.Height)
	if area.Empty() || !area.In(whole) {
		return nil, errInvalidCrop
	}
	if area == whole {
		return data, nil
	}
	if !decodableAnimation(data) {
		return nil, errInvalidCrop
	}

	select {
	case decoding <- struct{}{}:
	case <-ctx.Done():
		return nil, ctx.Err()
	}
	defer func() { <-decoding }()

	animation, err := gif.DecodeAll(bytes.NewReader(data))
	if err != nil {
		return nil, err
	}
	for i, frame := range animation.Image {
		visible := frame.Rect.Intersect(area)
		if visible.Empty() {
			animation.Image[i] = blankFrame()
			animation.Disposal[i] = gif.DisposalNone
			continue
		}
		part := frame.SubImage(visible).(*image.Paletted)
		part.Rect = visible.Sub(area.Min)
		animation.Image[i] = part
	}
	animation.Config.Width, animation.Config.Height = area.Dx(), area.Dy()

	var result bytes.Buffer
	if err := gif.EncodeAll(&result, animation); err != nil {
		return nil, err
	}
	if result.Len() > MaxAnimationBytes {
		return nil, errInvalidCrop
	}
	return result.Bytes(), nil
}

func blankFrame() *image.Paletted {
	return image.NewPaletted(image.Rect(0, 0, 1, 1), color.Palette{color.RGBA{}, color.RGBA{A: 0xff}})
}
