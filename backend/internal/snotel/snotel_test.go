package snotel

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"coldsmokelabs/internal/geo"
)

// Two Colorado stations (Mountain standard, UTC-7) and one in Washington
// (UTC-8), in AWDB's v1 shapes.
const stationsJSON = `[
 {"stationTriplet":"335:CO:SNTL","stationId":"335","stateCode":"CO","networkCode":"SNTL","name":"Berthoud Summit","elevation":11300,"latitude":39.80,"longitude":-105.78,"dataTimeZone":-7.0},
 {"stationTriplet":"602:CO:SNTL","stationId":"602","stateCode":"CO","networkCode":"SNTL","name":"Loveland Basin","elevation":11400,"latitude":39.67,"longitude":-105.90,"dataTimeZone":-7.0},
 {"stationTriplet":"909:WA:SNTL","stationId":"909","stateCode":"WA","networkCode":"SNTL","name":"Wells Creek","elevation":4030,"latitude":48.87,"longitude":-121.79,"dataTimeZone":-8.0}
]`

// Berthoud has 25 hours of depth (rising 1 in an hour, so 24 in over the
// day), SWE, and a temperature with a null last hour. Loveland returns
// nothing.
func dataJSON() string {
	var depth, swe []string
	for h := 0; h <= 24; h++ {
		at := time.Date(2026, 11, 15, 10, 0, 0, 0, time.UTC).Add(time.Duration(h) * time.Hour)
		date := at.Format("2006-01-02 15:04")
		depth = append(depth, fmt.Sprintf(`{"date":%q,"value":%d}`, date, 20+h))
		swe = append(swe, fmt.Sprintf(`{"date":%q,"value":%.1f}`, date, 5+float64(h)*0.1))
	}
	return `[{"stationTriplet":"335:CO:SNTL","data":[
	 {"stationElement":{"elementCode":"SNWD","storedUnitCode":"in"},"values":[` + strings.Join(depth, ",") + `]},
	 {"stationElement":{"elementCode":"WTEQ","storedUnitCode":"in"},"values":[` + strings.Join(swe, ",") + `]},
	 {"stationElement":{"elementCode":"TOBS","storedUnitCode":"degF"},"values":[{"date":"2026-11-16 09:00","value":18.4},{"date":"2026-11-16 10:00","value":null}]}
	]}]`
}

type fakeAWDB struct {
	srv          *httptest.Server
	stationCalls atomic.Int32
	dataCalls    atomic.Int32
	down         atomic.Bool
	lastData     atomic.Value
}

func newFakeAWDB(t *testing.T) *fakeAWDB {
	f := &fakeAWDB{}
	f.srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if f.down.Load() {
			http.Error(w, "<html>502 Bad Gateway</html>", http.StatusBadGateway)
			return
		}
		switch r.URL.Path {
		case "/stations":
			f.stationCalls.Add(1)
			if r.URL.Query().Get("stationTriplets") != "*:*:SNTL" {
				t.Errorf("stations asked for %q", r.URL.Query().Get("stationTriplets"))
			}
			_, _ = w.Write([]byte(stationsJSON))
		case "/data":
			f.dataCalls.Add(1)
			f.lastData.Store(r.URL.Query())
			_, _ = w.Write([]byte(dataJSON()))
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(f.srv.Close)
	return f
}

func newTestClient(f *fakeAWDB) *Client {
	c := NewClient("test")
	c.BaseURL = f.srv.URL
	c.now = func() time.Time { return time.Date(2026, 11, 16, 18, 0, 0, 0, time.UTC) }
	return c
}

var colorado = geo.BBox{West: -106.5, South: 39, East: -105, North: 40.5}

func TestStationsInViewWithReadings(t *testing.T) {
	f := newFakeAWDB(t)
	c := newTestClient(f)

	res, err := c.Stations(context.Background(), colorado)
	if err != nil {
		t.Fatal(err)
	}
	if len(res.Stations) != 2 || res.Partial {
		t.Fatalf("got %d stations, partial %v", len(res.Stations), res.Partial)
	}
	q := f.lastData.Load().(url.Values)
	if q["duration"][0] != "HOURLY" || q["elements"][0] != "WTEQ,SNWD,TOBS" || q["beginDate"][0] != "2026-11-14" || q["endDate"][0] != "2026-11-17" {
		t.Fatalf("data query %v", q)
	}

	var berthoud, loveland *Station
	for i := range res.Stations {
		switch res.Stations[i].Triplet {
		case "335:CO:SNTL":
			berthoud = &res.Stations[i]
		case "602:CO:SNTL":
			loveland = &res.Stations[i]
		}
	}
	if berthoud == nil || loveland == nil {
		t.Fatal("missing a station")
	}
	if *berthoud.SnowDepthIn != 44 || *berthoud.SnowDepthChange24hIn != 24 {
		t.Errorf("depth %v, change %v", *berthoud.SnowDepthIn, *berthoud.SnowDepthChange24hIn)
	}
	if *berthoud.SWEIn != 7.4 || *berthoud.SWEChange24hIn != 2.4 {
		t.Errorf("swe %v, change %v", *berthoud.SWEIn, *berthoud.SWEChange24hIn)
	}
	if *berthoud.AirTempF != 18.4 {
		t.Errorf("temp %v", *berthoud.AirTempF)
	}
	// The last depth is 2026-11-16 10:00 at UTC-7.
	if want := time.Date(2026, 11, 16, 17, 0, 0, 0, time.UTC); !berthoud.ObservedAt.Equal(want) {
		t.Errorf("observed at %v, want %v", berthoud.ObservedAt, want)
	}
	if berthoud.URL != "https://wcc.sc.egov.usda.gov/nwcc/site?sitenum=335" {
		t.Errorf("url %q", berthoud.URL)
	}
	if loveland.ObservedAt != nil || loveland.SnowDepthIn != nil {
		t.Errorf("a station with no data should have an empty reading: %+v", loveland.Reading)
	}

	// Cached: neither list nor readings are asked for again.
	if _, err := c.Stations(context.Background(), colorado); err != nil {
		t.Fatal(err)
	}
	if f.stationCalls.Load() != 1 || f.dataCalls.Load() != 1 {
		t.Fatalf("%d station calls, %d data calls", f.stationCalls.Load(), f.dataCalls.Load())
	}
}

func TestAWDBDown(t *testing.T) {
	f := newFakeAWDB(t)
	f.down.Store(true)
	c := newTestClient(f)
	if _, err := c.Stations(context.Background(), colorado); !errors.Is(err, ErrUpstream) {
		t.Fatalf("want ErrUpstream, got %v", err)
	}
}

func TestReadingsDownServesStationsWithoutValues(t *testing.T) {
	f := newFakeAWDB(t)
	c := newTestClient(f)
	// Load the station list, then expire every reading and take /data down.
	if _, err := c.allStations(context.Background()); err != nil {
		t.Fatal(err)
	}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Error(w, "down", http.StatusBadGateway)
	}))
	defer srv.Close()
	c.BaseURL = srv.URL
	if _, err := c.Stations(context.Background(), colorado); !errors.Is(err, ErrUpstream) {
		t.Fatalf("every batch failing should be an error, got %v", err)
	}
}

func TestChange24hNeedsAReadingNearADayBefore(t *testing.T) {
	at := func(h int) time.Time {
		return time.Date(2026, 11, 16, 0, 0, 0, 0, time.UTC).Add(time.Duration(h) * time.Hour)
	}
	if v := change24h([]sample{{at(0), 10}, {at(18), 12}}); v != nil {
		t.Fatalf("18 hours apart is not a day: %v", *v)
	}
	if v := change24h([]sample{{at(0), 10}, {at(2), 11}, {at(26), 15}}); v == nil || *v != 4 {
		t.Fatalf("want 4, got %v", v)
	}
}
