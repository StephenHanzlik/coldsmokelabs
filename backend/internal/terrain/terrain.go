// Package terrain reads ground elevations from the AWS Terrain Tiles, the
// same elevation tiles the frontend uses for slope shading, 3D terrain, and
// the Winter map's contours.
//
// Routes drawn in a mapping tool (CalTopo, for example) are often exported
// with positions but no elevations, which leaves them with no climb, high
// point, or profile. The browser fills those lines in from the tiles when the
// file is parsed and sends the result with the save; this package does the
// same on the server for a line that arrives without elevations anyway (the
// browser was offline, a tile failed, or another client used the API).
//
// Both sides follow one method, so what the user saw is what gets stored. The
// TypeScript copy is frontend/src/map/terrainElevation.ts; keep them in step.
//
//   - Tiles are read at z13 only. Deeper tiles are upsampled from the ~10 m
//     source data and stair-stepped (CLAUDE.md, gotcha 5).
//   - Each pixel is Terrarium-encoded: elevation_m = R*256 + G + B/256 - 32768.
//     A point's elevation is interpolated bilinearly between the four pixel
//     centers around it, in Web Mercator pixel coordinates at z13.
//   - Each segment longer than StepM gets points added along it, evenly
//     spaced no more than StepM apart, so a sparse plan picks up the terrain
//     between its points. The added points lie on the segment as the map
//     draws it (straight in Web Mercator), and the original points stay put.
//   - Longitudes and latitudes are rounded to 6 places and elevations to
//     0.1 m, as the frontend's file parser rounds them.
package terrain

import (
	"context"
	"errors"
	"fmt"
	"image/color"
	"image/png"
	"io"
	"math"
	"net/http"
	"strconv"
	"strings"
	"time"

	"coldsmokelabs/internal/upstream"
)

const (
	// Zoom is the only zoom tiles are read at.
	Zoom = 13
	// TileSize is a tile's width and height in pixels.
	TileSize = 256
	// StepM is the most distance left between neighboring points of a
	// filled line, in meters.
	StepM = 20.0
	// MaxPoints caps a filled route's points, counting the added ones.
	MaxPoints = 100_000

	// URLTemplate is where the tiles live (DEM_TILES in the frontend).
	URLTemplate = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"
)

// ErrNoTile means there is no tile at that address (open ocean, the poles).
var ErrNoTile = errors.New("no elevation tile here")

// TileSource returns a tile's elevations in meters, TileSize*TileSize of
// them, row by row from the top left.
type TileSource interface {
	Tile(ctx context.Context, z, x, y int) ([]float64, error)
}

// Decode reads a Terrarium PNG into elevations in meters.
func Decode(r io.Reader) ([]float64, error) {
	img, err := png.Decode(r)
	if err != nil {
		return nil, err
	}
	b := img.Bounds()
	if b.Dx() != TileSize || b.Dy() != TileSize {
		return nil, fmt.Errorf("elevation tile is %dx%d, want %dx%d", b.Dx(), b.Dy(), TileSize, TileSize)
	}
	out := make([]float64, TileSize*TileSize)
	for row := 0; row < TileSize; row++ {
		for col := 0; col < TileSize; col++ {
			out[row*TileSize+col] = terrarium(img.At(b.Min.X+col, b.Min.Y+row))
		}
	}
	return out, nil
}

func terrarium(c color.Color) float64 {
	r, g, b, _ := c.RGBA()
	return float64(r>>8)*256 + float64(g>>8) + float64(b>>8)/256 - 32768
}

// HTTPSource fetches tiles from URLTemplate.
type HTTPSource struct {
	Client *http.Client
	URL    string
}

// NewHTTPSource returns a source for the AWS Terrain Tiles.
func NewHTTPSource() *HTTPSource {
	// One endpoint for every tile, rather than one per tile address.
	client := upstream.Client("aws-terrain", 15*time.Second, upstream.FixedEndpoint("/terrarium/{z}/{x}/{y}.png"))
	return &HTTPSource{Client: client, URL: URLTemplate}
}

func (s *HTTPSource) Tile(ctx context.Context, z, x, y int) ([]float64, error) {
	url := strings.NewReplacer("{z}", strconv.Itoa(z), "{x}", strconv.Itoa(x), "{y}", strconv.Itoa(y)).Replace(s.URL)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, err
	}
	res, err := s.Client.Do(req)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	switch {
	case res.StatusCode == http.StatusNotFound || res.StatusCode == http.StatusForbidden:
		return nil, ErrNoTile
	case res.StatusCode != http.StatusOK:
		return nil, fmt.Errorf("elevation tile %d/%d/%d: %s", z, x, y, res.Status)
	}
	return Decode(res.Body)
}

// Sampler looks up elevations, fetching each tile once. Use one per route.
type Sampler struct {
	src   TileSource
	tiles map[[2]int]tileResult
}

type tileResult struct {
	ele []float64
	err error
}

func NewSampler(src TileSource) *Sampler {
	return &Sampler{src: src, tiles: map[[2]int]tileResult{}}
}

const worldPx = TileSize << Zoom

// Pixel returns a position's Web Mercator pixel coordinates at Zoom.
func Pixel(lon, lat float64) (x, y float64) {
	x = (lon + 180) / 360 * worldPx
	s := math.Sin(lat * math.Pi / 180)
	y = (0.5 - math.Log((1+s)/(1-s))/(4*math.Pi)) * worldPx
	return x, y
}

// LonLat is the inverse of Pixel.
func LonLat(x, y float64) (lon, lat float64) {
	lon = x/worldPx*360 - 180
	lat = math.Atan(math.Sinh(math.Pi*(1-2*y/worldPx))) * 180 / math.Pi
	return lon, lat
}

// Round rounds half up to the given number of decimal places, as JavaScript's
// Math.round does, so both sides agree on ties.
func Round(v float64, places int) float64 {
	f := math.Pow(10, float64(places))
	return math.Floor(v*f+0.5) / f
}

func (s *Sampler) pixel(ctx context.Context, px, py int) (float64, error) {
	px = ((px % worldPx) + worldPx) % worldPx
	py = min(max(py, 0), worldPx-1)
	key := [2]int{px / TileSize, py / TileSize}
	t, ok := s.tiles[key]
	if !ok {
		t.ele, t.err = s.src.Tile(ctx, Zoom, key[0], key[1])
		if t.err == nil && len(t.ele) != TileSize*TileSize {
			t.err = fmt.Errorf("elevation tile %d/%d/%d has %d values", Zoom, key[0], key[1], len(t.ele))
		}
		s.tiles[key] = t
	}
	if t.err != nil {
		return 0, t.err
	}
	return t.ele[(py%TileSize)*TileSize+px%TileSize], nil
}

// Elevation returns the ground elevation at a position, in meters, rounded
// to 0.1 m.
func (s *Sampler) Elevation(ctx context.Context, lon, lat float64) (float64, error) {
	x, y := Pixel(lon, lat)
	// Pixel values sit at pixel centers.
	fx, fy := x-0.5, y-0.5
	x0, y0 := math.Floor(fx), math.Floor(fy)
	tx, ty := fx-x0, fy-y0
	var e [4]float64
	for i, d := range [4][2]int{{0, 0}, {1, 0}, {0, 1}, {1, 1}} {
		v, err := s.pixel(ctx, int(x0)+d[0], int(y0)+d[1])
		if err != nil {
			return 0, err
		}
		e[i] = v
	}
	ele := (e[0]*(1-tx)+e[1]*tx)*(1-ty) + (e[2]*(1-tx)+e[3]*tx)*ty
	return Round(ele, 1), nil
}

const earthRadiusM = 6371008.8

// DistanceM is the great-circle distance between two [lon, lat] positions.
func DistanceM(a, b []float64) float64 {
	rad := math.Pi / 180
	dLat := (b[1] - a[1]) * rad
	dLon := (b[0] - a[0]) * rad
	sLat, sLon := math.Sin(dLat/2), math.Sin(dLon/2)
	h := sLat*sLat + math.Cos(a[1]*rad)*math.Cos(b[1]*rad)*sLon*sLon
	return 2 * earthRadiusM * math.Asin(math.Min(1, math.Sqrt(h)))
}

// Densify returns a line's positions with points added along each segment
// longer than StepM, and for each output position the index of the original
// segment start and how far along that segment it lies (0 for originals).
func Densify(coords [][]float64) (out [][]float64, seg []int, frac []float64) {
	for i, c := range coords {
		if i > 0 {
			a := coords[i-1]
			n := int(math.Ceil(DistanceM(a, c) / StepM))
			if n > 1 {
				ax, ay := Pixel(a[0], a[1])
				bx, by := Pixel(c[0], c[1])
				for k := 1; k < n; k++ {
					f := float64(k) / float64(n)
					lon, lat := LonLat(ax+(bx-ax)*f, ay+(by-ay)*f)
					out = append(out, []float64{Round(lon, 6), Round(lat, 6)})
					seg = append(seg, i-1)
					frac = append(frac, f)
				}
			}
		}
		out = append(out, []float64{c[0], c[1]})
		seg = append(seg, max(i-1, 0))
		if i == 0 {
			frac = append(frac, 0)
		} else {
			frac = append(frac, 1)
		}
	}
	return out, seg, frac
}

// The frontend writes times as Date.prototype.toISOString does.
const isoMillis = "2006-01-02T15:04:05.000Z"

// interpolateTimes lines a line's coordTimes up with its densified positions.
// An added point gets a time between its segment's ends, when both have one.
func interpolateTimes(times []*string, seg []int, frac []float64) []*string {
	parse := func(s *string) (int64, bool) {
		if s == nil {
			return 0, false
		}
		t, err := time.Parse(time.RFC3339Nano, *s)
		return t.UnixMilli(), err == nil
	}
	out := make([]*string, len(seg))
	for i := range seg {
		switch frac[i] {
		case 0:
			out[i] = times[seg[i]]
		case 1:
			out[i] = times[seg[i]+1]
		default:
			a, okA := parse(times[seg[i]])
			b, okB := parse(times[seg[i]+1])
			if okA && okB {
				ms := int64(math.Floor(float64(a) + float64(b-a)*frac[i] + 0.5))
				s := time.UnixMilli(ms).UTC().Format(isoMillis)
				out[i] = &s
			}
		}
	}
	return out
}
