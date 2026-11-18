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

// fakeOpenMeteo answers /forecast at one point, and /elevation with 3,000 m.
// The series runs past_hours before now to forecast_hours after, from
// 2026-11-15T00:00 local. It's 10 °C at sea level, cooling 6.5 °C per km,
// with 1 mm of precipitation an hour from 24 hours before now to 12 hours
// after: snow (1 cm) where it's below freezing, rain where it isn't. Wind
// blows from the west at 20 mph, gusting to 40 mph ten hours from now and
// 50 mph five hours ago.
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
			q := r.URL.Query()
			f.last.Store(q)
			ele, _ := strconv.ParseFloat(q.Get("elevation"), 64)
			past, _ := strconv.Atoi(q.Get("past_hours"))
			next, _ := strconv.Atoi(q.Get("forecast_hours"))
			_ = json.NewEncoder(w).Encode(place(ele, past, next))
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(f.srv.Close)
	return f
}

func place(ele float64, past, next int) map[string]any {
	temp := 10 - 6.5*ele/1000
	start := time.Date(2026, 11, 15, 0, 0, 0, 0, time.UTC)
	series := func(v func(h int) any) []any {
		out := make([]any, past+next)
		for i := range out {
			out[i] = v(i - past) // hours from now
		}
		return out
	}
	wet := func(h int) bool { return h >= -24 && h < 12 }
	frozen := temp < 0
	return map[string]any{
		"elevation": ele, "timezone": "America/Denver",
		"hourly": map[string]any{
			"time":           series(func(h int) any { return start.Add(time.Duration(h+past) * time.Hour).Format("2006-01-02T15:04") }),
			"temperature_2m": series(func(h int) any { return temp + float64((h+past)%24)/10 }),
			"snowfall": series(func(h int) any {
				if wet(h) && frozen {
					return 1.0
				}
				return 0.0
			}),
			"rain": series(func(h int) any {
				if wet(h) && !frozen {
					return 1.0
				}
				return 0.0
			}),
			"showers": series(func(int) any { return 0.0 }),
			"weather_code": series(func(h int) any {
				if !wet(h) {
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
				switch h {
				case 10:
					return 40.0
				case -5:
					return 50.0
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

func TestPastAndNextAtThePoint(t *testing.T) {
	c, f := newTest(t)
	ele := 3250.0 // 10,663 ft: below freezing all day
	p, err := c.Point(context.Background(), 39.8, -105.78, &ele)
	if err != nil {
		t.Fatal(err)
	}
	q := f.last.Load().(url.Values)
	if q.Get("latitude") != "39.8000" || q.Get("elevation") != "3250" || q.Get("past_hours") != "72" ||
		q.Get("forecast_hours") != "72" || q.Has("precipitation_unit") || q.Get("models") != Model {
		t.Fatalf("query %v", q)
	}
	if p.ElevationFt != 10663 || p.ElevationSource != "point" {
		t.Fatalf("%v ft from %q", p.ElevationFt, p.ElevationSource)
	}
	// Six 24-hour periods split at now: snow the 24 hours before it and the
	// 12 after, the gusts in the periods they fall in.
	var spans, snow, gusts, skies []string
	for _, pd := range p.Periods {
		spans = append(spans, fmt.Sprintf("%d..%d", pd.FromHour, pd.ToHour))
		snow = append(snow, fmt.Sprint(pd.SnowIn))
		gusts = append(gusts, fmt.Sprint(*pd.GustMaxMph))
		skies = append(skies, string(pd.Sky))
	}
	if strings.Join(spans, " ") != "-72..-48 -48..-24 -24..0 0..24 24..48 48..72" {
		t.Fatalf("periods %v", spans)
	}
	if strings.Join(snow, " ") != "0 0 9.4 4.7 0 0" || strings.Join(skies, " ") != "cloudy cloudy snow snow cloudy cloudy" {
		t.Fatalf("snow %v, skies %v", snow, skies)
	}
	if strings.Join(gusts, " ") != "25 25 50 40 25 25" {
		t.Fatalf("gusts %v", gusts)
	}
	// Now is midnight in the fake: the coldest hour of the 24 ahead.
	if *p.TempNowF != *p.Periods[3].LowF {
		t.Fatalf("now %v, next 24 h low %v", *p.TempNowF, *p.Periods[3].LowF)
	}
	// The fake warms 0.1 °C an hour through each day, so each 24 hours runs 2.3 °C (4 °F) from low to high.
	for _, pd := range p.Periods {
		if *pd.HighF-*pd.LowF != 4 || *pd.WindFromDeg != 270 || *pd.FreezingLevelFt != 5046 {
			t.Fatalf("period %+v", pd)
		}
	}
	// Now is 72 hours into the series.
	if p.ValidFrom != "2026-11-18T00:00" || p.Timezone != "America/Denver" {
		t.Fatalf("valid from %q in %q", p.ValidFrom, p.Timezone)
	}
	// The same 144 hours one by one: 1 cm of snow is 0.39 in, gusts where they fall.
	hr := p.Hourly
	if len(hr.Time) != 144 || len(hr.SnowIn) != 144 || len(hr.GustMph) != 144 || hr.Time[0] != "2026-11-15T00:00" || hr.Time[72] != p.ValidFrom {
		t.Fatalf("hourly: %d hours from %q", len(hr.Time), hr.Time[0])
	}
	if hr.SnowIn[71] != 0.39 || hr.SnowIn[84] != 0 || *hr.GustMph[82] != 40 || *hr.GustMph[67] != 50 || *hr.WindFromDeg[0] != 270 || *hr.TempF[72] != *p.TempNowF {
		t.Fatalf("hourly values: snow %v %v, gusts %v %v", hr.SnowIn[71], hr.SnowIn[84], *hr.GustMph[82], *hr.GustMph[67])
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
	ele := 600.0 // a valley floor, above freezing
	p, err := c.Point(context.Background(), 39.8, -105.78, &ele)
	if err != nil {
		t.Fatal(err)
	}
	if p.Periods[3].Sky != SkyRain || p.Periods[2].RainIn != 0.94 || p.Periods[3].RainIn != 0.47 || p.Periods[2].SnowIn != 0 || p.Hourly.RainIn[71] != 0.039 {
		t.Fatalf("valley: periods %+v", p.Periods)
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
