package roadweather

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"

	"coldsmokelabs/internal/geo"
	"coldsmokelabs/internal/upstream"
)

var now = time.Date(2026, 11, 17, 3, 0, 0, 0, time.UTC)

// record is one station as CWWP2 writes it. sensors is the inside of
// essTemperatureSensorTable, so a test can write District 10's malformed
// version.
func record(index, name string, lat, lon float64, at time.Time, sensors, wind string) string {
	return fmt.Sprintf(`{"rwis":{"index":%q,
	 "recordTimestamp":{"recordDate":"x","recordTime":"x","recordEpoch":"%d"},
	 "location":{"district":"9","locationName":%q,"longitude":"%f","latitude":"%f","elevation":"8146","route":"US-395"},
	 "inService":"true",
	 "rwisData":{
	  "windData":{"essAvgWindDirection":"270","essAvgWindSpeed":%q,"essMaxWindGustSpeed":"82"},
	  "temperatureData":{"essNumTemperatureSensors":"2","essTemperatureSensorTable":[%s]},
	  "humidityPrecipData":{"essRelativeHumidity":"101"},
	  "pavementSensorData":{"essPavementSensorTable":[{"essPavementSensorEntry":{"essSurfaceTemperature":"0","essPavementSensorError":"4"}}]}
	 }}}`, index, at.Unix(), name, lon, lat, wind, sensors)
}

const oneSensor = `{"essTemperatureSensorEntry":{"essTemperatureSensorIndex":"1","essAirTemperature":"-26"}}`

// District 10's shape: two entries in one object with no comma between.
const twoSensorsNoComma = `{
 "essTemperatureSensorEntry":{"essTemperatureSensorIndex":"1","essAirTemperature":"108"}
 "essTemperatureSensorEntry":{"essTemperatureSensorIndex":"2","essAirTemperature":""}
}`

func fakeCWWP2(t *testing.T, calls *atomic.Int32) *httptest.Server {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		switch r.URL.Path {
		case "/d9/rwis/rwisStatusD09.json":
			fmt.Fprintf(w, `{"data":[%s,%s,%s]}`,
				record("1", "US-395 : Conway Summit", 38.09, -119.18, now.Add(-15*time.Minute), oneSensor, "34"),
				record("9", "SR-58 : Cameron Rd", 35.1, -118.3, now.AddDate(-2, 0, 0), oneSensor, "65535"),
				record("3", "US-395 : Windmill", 37.9, -119.1, now.Add(-time.Hour), oneSensor, "65535"),
			)
		case "/d10/rwis/rwisStatusD10.json":
			fmt.Fprintf(w, `{"data":[%s]}`, record("4", "SR-108 : Sonora Pass", 38.3, -119.6, now.Add(-10*time.Minute), twoSensorsNoComma, "50"))
		default:
			http.Error(w, "no RWIS here", http.StatusInternalServerError)
		}
	}))
	t.Cleanup(srv.Close)
	return srv
}

func newTestService(srv *httptest.Server, districts ...int) *Service {
	ct := NewCaltrans("test")
	ct.BaseURL = srv.URL
	ct.Districts = districts
	s := NewService(ct)
	s.now = func() time.Time { return now }
	return s
}

var sierra = geo.BBox{West: -121, South: 34, East: -117, North: 40}

func TestCaltransStations(t *testing.T) {
	var calls atomic.Int32
	s := newTestService(fakeCWWP2(t, &calls), 9, 10, 4)

	res, err := s.Stations(context.Background(), sierra)
	if err != nil {
		t.Fatal(err)
	}
	byID := map[string]Station{}
	for _, st := range res.Stations {
		byID[st.ID] = st
	}
	// The two-year-old reading is dropped; District 4 (no RWIS, 500) is left out.
	if len(res.Stations) != 3 {
		t.Fatalf("got %d stations: %v", len(res.Stations), byID)
	}
	conway := byID["caltrans-d9-1"]
	if *conway.AirTempF != 27.3 || *conway.WindAvgMph != 8 || *conway.WindGustMph != 18 || *conway.WindDirDeg != 270 {
		t.Errorf("conway: temp %v, wind %v gust %v dir %v", *conway.AirTempF, *conway.WindAvgMph, *conway.WindGustMph, *conway.WindDirDeg)
	}
	if conway.RelativeHumidityPct != nil {
		t.Errorf("101 is no humidity reading, got %v", *conway.RelativeHumidityPct)
	}
	if conway.SurfaceTempF != nil {
		t.Errorf("a pavement sensor with a cut cable has no temperature, got %v", *conway.SurfaceTempF)
	}
	if *conway.ElevationFt != 8146 || conway.State != "CA" || conway.Route != "US-395" {
		t.Errorf("conway: %+v", conway)
	}
	if windmill := byID["caltrans-d9-3"]; windmill.WindAvgMph != nil || windmill.WindDirDeg != nil {
		t.Errorf("65535 is no wind reading: %+v", windmill)
	}
	// District 10's malformed file still reads, with its first sensor's temperature.
	if sonora := byID["caltrans-d10-4"]; sonora.AirTempF == nil || *sonora.AirTempF != 51.4 {
		t.Errorf("sonora: %+v", sonora)
	}
	if len(res.Sources) != 1 || !res.Sources[0].OK || res.Sources[0].Count != 3 {
		t.Errorf("sources %+v", res.Sources)
	}

	// Only stations in view.
	res, err = s.Stations(context.Background(), geo.BBox{West: -119.7, South: 38.2, East: -119.5, North: 38.4})
	if err != nil || len(res.Stations) != 1 || res.Stations[0].ID != "caltrans-d10-4" {
		t.Fatalf("small view: %v %+v", err, res)
	}
}

func TestCachedAndStaleFallback(t *testing.T) {
	var calls atomic.Int32
	srv := fakeCWWP2(t, &calls)
	s := newTestService(srv, 9)
	if _, err := s.Stations(context.Background(), sierra); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Stations(context.Background(), sierra); err != nil {
		t.Fatal(err)
	}
	if calls.Load() != 1 {
		t.Fatalf("%d upstream calls for two reads", calls.Load())
	}

	// Expire the cache and take the feed down: the last answer still serves.
	srv.Close()
	s.cache.SetNow(func() time.Time { return time.Now().Add(20 * time.Minute) })
	res, err := s.Stations(context.Background(), sierra)
	if err != nil || len(res.Stations) != 2 {
		t.Fatalf("stale fallback: %v, %+v", err, res)
	}
}

func TestEveryFeedDown(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Error(w, "down", http.StatusBadGateway)
	}))
	defer srv.Close()
	s := newTestService(srv, 9, 10)
	if _, err := s.Stations(context.Background(), sierra); !errors.Is(err, ErrUpstream) {
		t.Fatalf("want ErrUpstream, got %v", err)
	}
}

// A spent request budget is an error, not the last answer: the API answers
// 503 rather than serve old readings.
func TestOverBudgetServesNoStaleCopy(t *testing.T) {
	var calls atomic.Int32
	srv := fakeCWWP2(t, &calls)
	defer srv.Close()
	ct := NewCaltrans("test")
	ct.BaseURL = srv.URL
	ct.Districts = []int{9}
	ct.httpClient = upstream.Client("caltrans", time.Second, upstream.WithBudget(upstream.NewBudget(upstream.Limit{Max: 1, Per: time.Hour})))
	s := NewService(ct)
	s.now = func() time.Time { return now }
	if _, err := s.Stations(context.Background(), sierra); err != nil {
		t.Fatal(err)
	}

	s.cache.SetNow(func() time.Time { return time.Now().Add(20 * time.Minute) })
	_, err := s.Stations(context.Background(), sierra)
	if !errors.Is(err, upstream.ErrOverBudget) || !errors.Is(err, ErrUpstream) {
		t.Fatalf("over budget: %v, want ErrOverBudget", err)
	}
	if calls.Load() != 1 {
		t.Fatalf("%d upstream calls, want 1", calls.Load())
	}
}
