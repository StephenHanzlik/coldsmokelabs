package terrain

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"sort"
	"testing"
)

// The fixtures are a real trip, Red Lady Bowl on Mount Emmons: the track
// recorded on 2/20/2022 (with GPS elevations and times) and a plan drawn over
// it in CalTopo (positions only). Both touch the same two z13 tiles, saved in
// testdata/tiles. The golden files hold what this package computes from them;
// the frontend's tests compare its own results against them, which is how the
// Go and TypeScript copies are kept in agreement. After changing the method,
// regenerate them with: go test ./internal/terrain -update
var update = flag.Bool("update", false, "rewrite the golden files in testdata")

const (
	samples          = "../../../frontend/public/samples/"
	goldenRecorded   = "testdata/red-lady-recorded-terrain.json"
	goldenPlanFilled = "testdata/red-lady-planned-filled.json"
)

// fileTiles reads tiles from testdata/tiles/{z}/{x}/{y}.png and counts reads.
type fileTiles struct{ reads int }

func (f *fileTiles) Tile(_ context.Context, z, x, y int) ([]float64, error) {
	f.reads++
	r, err := os.Open(filepath.Join("testdata", "tiles", fmt.Sprint(z), fmt.Sprint(x), fmt.Sprintf("%d.png", y)))
	if errors.Is(err, os.ErrNotExist) {
		return nil, ErrNoTile
	}
	if err != nil {
		return nil, err
	}
	defer r.Close()
	return Decode(r)
}

func readSample(t *testing.T, name string) (json.RawMessage, [][]float64) {
	t.Helper()
	raw, err := os.ReadFile(samples + name)
	if err != nil {
		t.Fatalf("read sample: %v", err)
	}
	var fc collection
	if err := json.Unmarshal(raw, &fc); err != nil {
		t.Fatal(err)
	}
	for _, f := range fc.Features {
		if f.Geometry.Type == "LineString" {
			var coords [][]float64
			if err := json.Unmarshal(f.Geometry.Coordinates, &coords); err != nil {
				t.Fatal(err)
			}
			return raw, coords
		}
	}
	t.Fatal("sample has no line")
	return nil, nil
}

func golden(t *testing.T, path string, got any) {
	t.Helper()
	if *update {
		b, err := json.Marshal(got)
		if err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, append(b, '\n'), 0o644); err != nil {
			t.Fatal(err)
		}
		return
	}
	want, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read golden file (run with -update to create it): %v", err)
	}
	b, _ := json.Marshal(got)
	if string(b)+"\n" != string(want) {
		t.Errorf("%s no longer matches; if the method changed on purpose, rerun with -update and update the frontend too", path)
	}
}

// Against the recorded track's GPS elevations, at each of its 3,169 points.
func TestElevationMatchesRecordedTrack(t *testing.T) {
	_, coords := readSample(t, "red-lady-bowl-recorded.json")
	tiles := &fileTiles{}
	s := NewSampler(tiles)
	got := make([]float64, len(coords))
	diffs := make([]float64, len(coords))
	for i, c := range coords {
		e, err := s.Elevation(context.Background(), c[0], c[1])
		if err != nil {
			t.Fatal(err)
		}
		got[i] = e
		diffs[i] = math.Abs(e - c[2])
	}
	sort.Float64s(diffs)
	median := diffs[len(diffs)/2]
	p90 := diffs[len(diffs)*9/10]
	t.Logf("terrain vs GPS: median %.1f m, 90th percentile %.1f m, max %.1f m", median, p90, diffs[len(diffs)-1])
	// GPS altitude is noisy, so this is loose; see the note on medianToleranceM.
	if median > medianToleranceM {
		t.Errorf("median difference from the recorded elevations is %.1f m, want at most %.0f m", median, medianToleranceM)
	}
	if tiles.reads != 2 {
		t.Errorf("read %d tiles, want each of the 2 once", tiles.reads)
	}
	golden(t, goldenRecorded, got)
}

// Measured on this track: a median of 3.8 m from the GPS elevations (90th
// percentile 8.0 m). Reading the tiles one pixel off would raise it to
// 7.5 m, and two pixels to 12.4 m, so 6 m leaves room for GPS noise but
// not for that. Smaller changes show up in the golden file instead.
const medianToleranceM = 6.0

func TestFillRouteDrawnPlan(t *testing.T) {
	raw, orig := readSample(t, "red-lady-bowl-planned.json")
	out, filled, err := FillRoute(context.Background(), raw, &fileTiles{})
	if err != nil || !filled {
		t.Fatalf("filled=%v err=%v", filled, err)
	}
	var fc collection
	if err := json.Unmarshal(out, &fc); err != nil {
		t.Fatal(err)
	}
	var coords [][]float64
	if err := json.Unmarshal(fc.Features[0].Geometry.Coordinates, &coords); err != nil {
		t.Fatal(err)
	}
	if src := string(fc.Features[0].Properties["elevation_source"]); src != `"terrain"` {
		t.Errorf("elevation_source = %s, want \"terrain\"", src)
	}
	if string(fc.Features[0].Properties["title"]) == "" {
		t.Error("the line's other properties should be kept")
	}

	// Every original point is still there, in order, and none moved.
	next := 0
	for _, c := range coords {
		if len(c) != 3 {
			t.Fatalf("position %v has no elevation", c)
		}
		if next < len(orig) && c[0] == orig[next][0] && c[1] == orig[next][1] {
			next++
		}
	}
	if next != len(orig) {
		t.Errorf("found %d of the plan's %d points in order", next, len(orig))
	}
	for i := 1; i < len(coords); i++ {
		if d := DistanceM(coords[i-1], coords[i]); d > StepM+0.5 {
			t.Fatalf("points %d and %d are %.1f m apart, want at most %.0f", i-1, i, d, StepM)
		}
	}
	t.Logf("plan: %d points filled to %d", len(orig), len(coords))
	golden(t, goldenPlanFilled, coords)
}

func TestFillRouteLeavesFileElevationsAlone(t *testing.T) {
	route := `{"type":"FeatureCollection","features":[{"type":"Feature","properties":{},"geometry":{"type":"LineString","coordinates":[[-107.02,38.86,2854],[-107.03,38.87]]}}]}`
	tiles := &fileTiles{}
	out, filled, err := FillRoute(context.Background(), json.RawMessage(route), tiles)
	if err != nil || filled || string(out) != route || tiles.reads != 0 {
		t.Errorf("a line with any elevation should be left alone: filled=%v err=%v reads=%d", filled, err, tiles.reads)
	}
	if NeedsElevations(json.RawMessage(route)) {
		t.Error("NeedsElevations: want false for a line with elevations")
	}
}

func TestFillRouteInterpolatesTimes(t *testing.T) {
	// Two points about 89 m apart, a minute apart, with no elevations.
	route := `{"type":"FeatureCollection","features":[{"type":"Feature","properties":{"coordTimes":["2022-02-20T15:00:00.000Z","2022-02-20T15:01:00.000Z"]},"geometry":{"type":"LineString","coordinates":[[-107.0230,38.8690],[-107.0230,38.8698]]}}]}`
	out, filled, err := FillRoute(context.Background(), json.RawMessage(route), &fileTiles{})
	if err != nil || !filled {
		t.Fatalf("filled=%v err=%v", filled, err)
	}
	var fc struct {
		Features []struct {
			Properties struct {
				CoordTimes []*string `json:"coordTimes"`
			} `json:"properties"`
			Geometry struct {
				Coordinates [][]float64 `json:"coordinates"`
			} `json:"geometry"`
		} `json:"features"`
	}
	if err := json.Unmarshal(out, &fc); err != nil {
		t.Fatal(err)
	}
	f := fc.Features[0]
	if len(f.Geometry.Coordinates) != 6 || len(f.Properties.CoordTimes) != 6 {
		t.Fatalf("got %d positions and %d times, want 6 of each", len(f.Geometry.Coordinates), len(f.Properties.CoordTimes))
	}
	if got := *f.Properties.CoordTimes[1]; got != "2022-02-20T15:00:12.000Z" {
		t.Errorf("first added point's time = %s, want 15:00:12", got)
	}
}

func TestFillRouteMissingTile(t *testing.T) {
	// Far from the fixture tiles, so there's no tile to read.
	route := `{"type":"FeatureCollection","features":[{"type":"Feature","properties":{},"geometry":{"type":"LineString","coordinates":[[-121.8,48.77],[-121.81,48.77]]}}]}`
	if !NeedsElevations(json.RawMessage(route)) {
		t.Error("NeedsElevations: want true for a drawn line")
	}
	out, filled, err := FillRoute(context.Background(), json.RawMessage(route), &fileTiles{})
	if !errors.Is(err, ErrNoTile) || filled || string(out) != route {
		t.Errorf("want ErrNoTile and the route unchanged: filled=%v err=%v", filled, err)
	}
}

func TestPixelRoundTrip(t *testing.T) {
	x, y := Pixel(-107.0231, 38.8684)
	lon, lat := LonLat(x, y)
	if math.Abs(lon+107.0231) > 1e-9 || math.Abs(lat-38.8684) > 1e-9 {
		t.Errorf("round trip gave %v, %v", lon, lat)
	}
	if Round(-2.25, 1) != -2.2 || Round(2.25, 1) != 2.3 {
		t.Error("Round should round halves up, as JavaScript does")
	}
}
