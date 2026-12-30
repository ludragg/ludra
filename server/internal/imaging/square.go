package imaging

import (
	"bytes"
	"image"
	"image/color"
	"image/jpeg"

	"golang.org/x/image/draw"
)

const (
	maxSquarePixels = 16_000_000
	posterShade     = 55
)

func Square(data []byte, side int) ([]byte, bool) {
	source, ok := decodeBounded(data)
	if !ok {
		return nil, false
	}
	return encodeSquare(fillSquare(source, side))
}

func Poster(background, logo []byte, side int) ([]byte, bool) {
	scene, ok := decodeBounded(background)
	if !ok {
		return nil, false
	}
	mark, ok := decodeBounded(logo)
	if !ok {
		return nil, false
	}
	visible := opaqueBounds(mark)
	if visible.Empty() {
		return nil, false
	}

	result := fillSquare(scene, side)
	draw.Draw(result, result.Bounds(), image.NewUniform(color.RGBA{A: posterShade}), image.Point{}, draw.Over)

	width := side * 82 / 100
	height := width * visible.Dy() / visible.Dx()
	if limit := side * 60 / 100; height > limit {
		width, height = limit*visible.Dx()/visible.Dy(), limit
	}
	left, top := (side-width)/2, (side-height)/2
	draw.CatmullRom.Scale(result, image.Rect(left, top, left+max(width, 1), top+max(height, 1)), mark, visible, draw.Over, nil)
	return encodeSquare(result)
}

func decodeBounded(data []byte) (image.Image, bool) {
	config, _, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil || config.Width <= 0 || config.Height <= 0 || config.Width > maxSquarePixels/config.Height {
		return nil, false
	}
	source, _, err := image.Decode(bytes.NewReader(data))
	return source, err == nil
}

func fillSquare(source image.Image, side int) *image.RGBA {
	bounds := source.Bounds()
	edge := min(bounds.Dx(), bounds.Dy())
	left := bounds.Min.X + (bounds.Dx()-edge)/2
	top := bounds.Min.Y + (bounds.Dy()-edge)/2
	result := image.NewRGBA(image.Rect(0, 0, side, side))
	draw.CatmullRom.Scale(result, result.Bounds(), source, image.Rect(left, top, left+edge, top+edge), draw.Over, nil)
	return result
}

func opaqueBounds(source image.Image) image.Rectangle {
	const visible = 0x1000
	bounds := source.Bounds()
	result := image.Rectangle{Min: bounds.Max, Max: bounds.Min}
	for y := bounds.Min.Y; y < bounds.Max.Y; y++ {
		for x := bounds.Min.X; x < bounds.Max.X; x++ {
			if _, _, _, alpha := source.At(x, y).RGBA(); alpha >= visible {
				result.Min.X, result.Min.Y = min(result.Min.X, x), min(result.Min.Y, y)
				result.Max.X, result.Max.Y = max(result.Max.X, x+1), max(result.Max.Y, y+1)
			}
		}
	}
	return result
}

func encodeSquare(result image.Image) ([]byte, bool) {
	var encoded bytes.Buffer
	if err := jpeg.Encode(&encoded, result, &jpeg.Options{Quality: 88}); err != nil {
		return nil, false
	}
	return encoded.Bytes(), true
}
