package imaging

import "encoding/binary"

const (
	maxAnimationFrames = 1500
	maxAnimationPixels = 100_000_000

	gifHeaderSize     = 13
	gifDescriptorSize = 9
	gifExtension      = 0x21
	gifImage          = 0x2c
	gifTrailer        = 0x3b
)

type gifReader struct {
	data []byte
	at   int
}

func decodableAnimation(data []byte) bool {
	if len(data) < gifHeaderSize {
		return false
	}
	reader := gifReader{data: data, at: gifHeaderSize}
	reader.skipColorTable(data[10])

	frames, pixels := 0, 0
	for reader.at < len(data) {
		kind := data[reader.at]
		reader.at++
		switch kind {
		case gifTrailer:
			return frames > 0
		case gifExtension:
			reader.at++
			reader.skipBlocks()
		case gifImage:
			if reader.at+gifDescriptorSize > len(data) {
				return false
			}
			descriptor := data[reader.at : reader.at+gifDescriptorSize]
			width := int(binary.LittleEndian.Uint16(descriptor[4:]))
			height := int(binary.LittleEndian.Uint16(descriptor[6:]))
			reader.at += gifDescriptorSize
			reader.skipColorTable(descriptor[8])
			reader.at++
			reader.skipBlocks()

			frames++
			pixels += width * height
			if frames > maxAnimationFrames || pixels > maxAnimationPixels {
				return false
			}
		default:
			return false
		}
	}
	return false
}

func (r *gifReader) skipColorTable(flags byte) {
	if flags&0x80 != 0 {
		r.at += 3 << (flags&0x07 + 1)
	}
}

func (r *gifReader) skipBlocks() {
	for r.at < len(r.data) {
		size := int(r.data[r.at])
		r.at += size + 1
		if size == 0 {
			return
		}
	}
}
