package httpapi

import (
	"bytes"
	"errors"
	"image"
	"image/jpeg"
	"image/png"

	"golang.org/x/image/draw"
)

// avatarSize is the stored image's side in pixels: sharp at the sizes the app
// shows (up to 96 CSS px at 2x and beyond), and tens of KB as a JPEG.
const avatarSize = 512

// Uploads larger than this are refused before decoding, since decoding
// allocates width × height × 4 bytes. It stops a small file that claims huge
// dimensions (a "decompression bomb") from exhausting memory.
const maxAvatarPixels = 40_000_000

var errNotAnImage = errors.New("image must be a JPEG or PNG")

// processAvatar turns an upload into the stored avatar: it center-crops to a
// square, scales down to avatarSize, and re-encodes. Re-encoding means only
// pixels are kept, never the upload's own bytes, so anything else in the
// file (EXIF data with the GPS position a phone photo was taken at, or
// content smuggled past the image check) is dropped.
func processAvatar(data []byte) ([]byte, string, error) {
	cfg, format, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil || (format != "jpeg" && format != "png") {
		return nil, "", errNotAnImage
	}
	if cfg.Width <= 0 || cfg.Height <= 0 || cfg.Width*cfg.Height > maxAvatarPixels {
		return nil, "", errors.New("image is too large; use one under 40 megapixels")
	}
	src, _, err := image.Decode(bytes.NewReader(data))
	if err != nil {
		return nil, "", errNotAnImage
	}

	b := src.Bounds()
	side := min(b.Dx(), b.Dy())
	crop := image.Rect(0, 0, side, side).Add(image.Pt(b.Min.X+(b.Dx()-side)/2, b.Min.Y+(b.Dy()-side)/2))
	out := min(side, avatarSize)
	dst := image.NewRGBA(image.Rect(0, 0, out, out))
	draw.CatmullRom.Scale(dst, dst.Bounds(), src, crop, draw.Src, nil)

	var buf bytes.Buffer
	// Keep PNG only where it's needed for transparency.
	if format == "png" && !dst.Opaque() {
		if err := png.Encode(&buf, dst); err != nil {
			return nil, "", err
		}
		return buf.Bytes(), "image/png", nil
	}
	if err := jpeg.Encode(&buf, dst, &jpeg.Options{Quality: 85}); err != nil {
		return nil, "", err
	}
	return buf.Bytes(), "image/jpeg", nil
}
