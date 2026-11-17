package openmeteo

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

// fakeOpenMeteo answers /forecast for any number of bands at one point, and
// /elevation with 3,000 m. Each band is 10 °C at sea level, cooling 6.5 °C
// per km, with 1 mm of precipitation an hour for the first 24 hours: snow
// (1 cm) where it's below freezing, rain where it isn't. Wind blows from the
// west, gusting to 40 mph at hour 10.
type fakeOpenMeteo struct {
	srv       *httptest.Server
	forecasts atomic.Int32
	lookups   atomic.Int32
	// Hang this many forecast requests before answering, as Open-Meteo sometimes does.
	hang atomic.Int32
	last atomic.Value
}

func newFake(t *testing.T) *fakeOpenMeteo {
	f := &fakeOpenMeteo{}
	f.srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/elevation":
			f.lookups.Add(1)
			_, _ = w.Write([]byte(`{"elevation":[3000.0]}`))
		case "/forecast":
			if f.hang.Load() > 0 {
				f.hang.Add(-1)
				time.Sleep(300 * time.Millisecond)
				return
			}
			f.forecasts.Add(1)
			f.last.Store(r.URL.Query())
			var locs []map[string]any
			for _, s := range strings.Split(r.URL.Query().Get("elevation"), ",") {
				ele, _ := strconv.ParseFloat(s, 64)
				locs = append(locs, band(ele))
			}
			if len(locs) == 1 {
				_ = json.NewEncoder(w).Encode(locs[0])
				return
			}
			_ = json.NewEncoder(w).Encode(locs)
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(f.srv.Close)
	return f
}

func band(ele float64) map[string]any {
	temp := 10 - 6.5*ele/1000
	series := func(v func(h int) any) []any {
		out := make([]any, hours)
		for h := range out {
			out[h] = v(h)
		}
		return out
	}
	frozen := temp < 0
	return map[string]any{
		"elevation": ele, "timezone": "America/Denver",
		"hourly": map[string]any{
			"time":           series(func(h int) any { return fmt.Sprintf("2026-11-17T%02d:00", h%24) }),
			"temperature_2m": series(func(h int) any { return temp + float64(h%24)/10 }),
			"snowfall": series(func(h int) any {
				if h < 24 && frozen {
					return 1.0
				}
				return 0.0
			}),
			"rain": series(func(h int) any {
				if h < 24 && !frozen {
					return 1.0
				}
				return 0.0
			}),
			"showers": series(func(int) any { return 0.0 }),
			"weather_code": series(func(h int) any {
				if h >= 24 {
					return 0
				}
				if frozen {
					return 73
				}
				return 61
			}),
			"cloud_cover":    series(func(int) any { return 90.0 }),
			"wind_speed_10m": series(func(int) any { return 20.0 }),
			"wind_gusts_10m": series(func(h int) any {
				if h == 10 {
					return 40.0
				}
				return 25.0
			}),
			"wind_direction_10m":    series(func(int) any { return 270.0 }),
			"freezing_level_height": series(func(int) any { return 1538.0 }),
		},
	}
}

func newTest(t *testing.T) (*Client, *fakeOpenMeteo) {
	f := newFake(t)
	c := NewClient("test")
	c.BaseURL = f.srv.URL
	return c, f
}

func TestBandsAroundThePoint(t *testing.T) {
	c, f := newTest(t)
	ele := 3250.0 // 10,663 ft
	p, err := c.Point(context.Background(), 39.8, -105.78, &ele)
	if err != nil {
		t.Fatal(err)
	}
	q := f.last.Load().(url.Values)
	if q.Get("latitude") != "39.8000,39.8000,39.8000,39.8000,39.8000" || q.Has("precipitation_unit") || q.Get("models") != Model {
		t.Fatalf("query %v", q)
	}
	var feet []float64
	for _, b := range p.Bands {
		feet = append(feet, b.ElevationFt)
	}
	// Round numbers 1,500 and 3,000 ft either side, highest first, and the point itself.
	if fmt.Sprint(feet) != "[13500 12000 10663 9000 7500]" {
		t.Fatalf("bands %v", feet)
	}
	if !p.Bands[2].IsPoint || p.Bands[0].IsPoint || p.ElevationFt != 10663 || p.ElevationSource != "point" {
		t.Fatalf("point band: %+v, %v ft from %q", p.Bands[2], p.ElevationFt, p.ElevationSource)
	}

	// Colder higher up: snow above freezing (5,046 ft here), rain below.
	top, pt, bottom := p.Bands[0], p.Bands[2], p.Bands[4]
	if *top.High24hF >= *bottom.High24hF || *top.TempNowF >= *pt.TempNowF {
		t.Fatalf("temperatures don't fall with height: %+v / %+v / %+v", top, pt, bottom)
	}
	if top.Sky != SkySnow || top.Snow24hIn != 9.4 || top.Snow72hIn != 9.4 || top.Rain24hIn != 0 {
		t.Fatalf("top band: %+v", top)
	}
	if *pt.GustMax24hMph != 40 || *pt.Low24hF != *pt.TempNowF {
		t.Fatalf("point band: %+v", pt)
	}
	if *p.Wind.FromDeg != 270 || *p.Wind.GustMax24hMph != 40 || *p.Wind.NowMph != 20 || *p.FreezingLevelFt != 5046 {
		t.Fatalf("wind %+v, freezing level %v", p.Wind, *p.FreezingLevelFt)
	}
	if p.ValidFrom != "2026-11-17T00:00" || p.Timezone != "America/Denver" {
		t.Fatalf("valid from %q in %q", p.ValidFrom, p.Timezone)
	}

	// Cached for the same point within ten metres.
	near := 3253.0
	if _, err := c.Point(context.Background(), 39.8, -105.78, &near); err != nil {
		t.Fatal(err)
	}
	if f.forecasts.Load() != 1 {
		t.Fatalf("%d forecast requests; the second should be cached", f.forecasts.Load())
	}
}

func TestRainBelowTheFreezingLevel(t *testing.T) {
	c, _ := newTest(t)
	ele := 600.0 // a valley floor: every band but the top is above freezing
	p, err := c.Point(context.Background(), 39.8, -105.78, &ele)
	if err != nil {
		t.Fatal(err)
	}
	low := p.Bands[len(p.Bands)-1]
	if low.Sky != SkyRain || low.Rain24hIn != 0.94 || low.Snow24hIn != 0 {
		t.Fatalf("valley band: %+v", low)
	}
	// Nothing below sea level: 1,968 ft less 3,000 is dropped.
	for _, b := range p.Bands {
		if b.ElevationFt < 0 {
			t.Fatalf("band below sea level: %v", b.ElevationFt)
		}
	}
}

func TestElevationLookupWithoutOne(t *testing.T) {
	c, f := newTest(t)
	p, err := c.Point(context.Background(), 39.8, -105.78, nil)
	if err != nil {
		t.Fatal(err)
	}
	if f.lookups.Load() != 1 || p.ElevationFt != 9843 || p.ElevationSource != "model" {
		t.Fatalf("%d lookups, %v ft from %q", f.lookups.Load(), p.ElevationFt, p.ElevationSource)
	}
}

func TestRetriesAHangingRequest(t *testing.T) {
	c, f := newTest(t)
	c.httpClient.Timeout = 100 * time.Millisecond
	f.hang.Store(1)
	ele := 3245.0
	if _, err := c.Point(context.Background(), 39.8, -105.78, &ele); err != nil {
		t.Fatalf("one hang should be retried: %v", err)
	}
	f.hang.Store(2)
	other := 2000.0
	if _, err := c.Point(context.Background(), 39.8, -105.78, &other); !errors.Is(err, ErrUpstream) {
		t.Fatalf("two hangs should fail: %v", err)
	}
}

func TestRefusesUnlikelyElevations(t *testing.T) {
	c, f := newTest(t)
	for _, bad := range []float64{-1000, 11300} { // 11,300 is feet passed as metres
		if _, err := c.Point(context.Background(), 39.8, -105.78, &bad); !errors.Is(err, ErrBadElevation) {
			t.Errorf("%v m: got %v", bad, err)
		}
	}
	if f.forecasts.Load() != 0 {
		t.Fatal("a refused elevation reached Open-Meteo")
	}
}

func TestUpstreamErrorsAreNotRetried(t *testing.T) {
	var calls atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		w.WriteHeader(http.StatusTooManyRequests)
		_, _ = w.Write([]byte(`{"error":true,"reason":"Daily API request limit exceeded"}`))
	}))
	defer srv.Close()
	c := NewClient("test")
	c.BaseURL = srv.URL
	ele := 3000.0
	_, err := c.Point(context.Background(), 39.8, -105.78, &ele)
	if !errors.Is(err, ErrUpstream) || !strings.Contains(err.Error(), "limit exceeded") || calls.Load() != 1 {
		t.Fatalf("got %v after %d calls", err, calls.Load())
	}
}

func TestSky(t *testing.T) {
	f := func(v float64) *float64 { return &v }
	codes := func(c ...float64) []*float64 {
		out := []*float64{}
		for _, v := range c {
			out = append(out, f(v))
		}
		return out
	}
	cloud := func(pct float64) []*float64 { return []*float64{f(pct), f(pct)} }
	cases := []struct {
		name       string
		codes      []*float64
		cloud      []*float64
		snow, rain float64
		want       Sky
	}{
		{"thunder wins", codes(3, 95), cloud(90), 2, 0.5, SkyThunder},
		{"snow and rain", codes(73), cloud(90), 0.4, 0.1, SkyMixed},
		{"snow", codes(73), cloud(90), 0.4, 0, SkySnow},
		{"a trace of snow doesn't count", codes(3), cloud(90), 0.05, 0, SkyCloudy},
		{"rain", codes(61), cloud(90), 0, 0.2, SkyRain},
		{"lingering fog", codes(45, 45, 45, 48, 48, 45, 3), cloud(90), 0, 0, SkyFog},
		{"clear", codes(0), cloud(10), 0, 0, SkyClear},
		{"partly", codes(2), cloud(40), 0, 0, SkyPartly},
	}
	for _, c := range cases {
		if got := skyOf(c.codes, c.cloud, c.snow, c.rain); got != c.want {
			t.Errorf("%s: got %s, want %s", c.name, got, c.want)
		}
	}
}

func TestMeanDirectionAcrossNorth(t *testing.T) {
	f := func(v float64) *float64 { return &v }
	// 350° and 10° at equal strength average to north, not south.
	d := meanDirection([]*float64{f(350), f(10)}, []*float64{f(10), f(10)}, 24)
	if d == nil || (*d != 0 && *d != 360) {
		t.Fatalf("got %v", d)
	}
}
