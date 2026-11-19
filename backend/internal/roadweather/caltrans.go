package roadweather

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"coldsmokelabs/internal/geo"
	"coldsmokelabs/internal/upstream"
)

// Caltrans publishes each district's RWIS stations as one JSON file on
// CWWP2 (cwwp2.dot.ca.gov), refreshed every few minutes, with no key. Values
// are NTCIP 1204 encodings, as strings: temperatures in tenths of a degree
// C, wind in tenths of a metre per second, with sentinels (1001 for a
// temperature, 65535 for a wind speed, 361 for a direction, 101 for
// humidity) for "no reading". Times are the record's Unix epoch; its date
// and time fields are Pacific local time.
//
// Districts without RWIS answer 500. Those listed here have stations; 2
// (Shasta and Lassen), 3 (Tahoe and I-80), 9 (Eastern Sierra), and 10
// (Sonora and Ebbetts passes) cover the snow.
var CaltransDistricts = []int{1, 2, 3, 6, 8, 9, 10}

const caltransDocs = "https://cwwp2.dot.ca.gov/documentation/rwis/rwis.htm"

type Caltrans struct {
	// BaseURL is the CWWP2 data root; tests point it at a fake.
	BaseURL    string
	Districts  []int
	httpClient *http.Client
	userAgent  string
}

func NewCaltrans(userAgent string) *Caltrans {
	return &Caltrans{
		BaseURL:   "https://cwwp2.dot.ca.gov/data",
		Districts: CaltransDistricts,
		// One request per district on each refresh; CWWP2 publishes no limit.
		httpClient: upstream.Client("caltrans", 20*time.Second, upstream.WithBudget(upstream.NewBudget(
			upstream.Limit{Max: 120, Per: time.Minute},
			upstream.Limit{Max: 1_000, Per: time.Hour},
		))),
		userAgent: userAgent,
	}
}

func (c *Caltrans) Name() string  { return "Caltrans" }
func (c *Caltrans) State() string { return "CA" }
func (c *Caltrans) URL() string   { return caltransDocs }

// Stations reads every district at once. A district that fails is left out;
// only if all of them fail is it an error.
func (c *Caltrans) Stations(ctx context.Context) ([]Station, error) {
	var (
		mu        sync.Mutex
		wg        sync.WaitGroup
		out       []Station
		failures  int
		lastErr   error
		budgetErr error
	)
	for _, d := range c.Districts {
		wg.Add(1)
		go func() {
			defer wg.Done()
			st, err := c.district(ctx, d)
			mu.Lock()
			defer mu.Unlock()
			if err != nil {
				failures++
				lastErr = err
				if errors.Is(err, upstream.ErrOverBudget) {
					budgetErr = err
				}
				return
			}
			out = append(out, st...)
		}()
	}
	wg.Wait()
	// Over budget fails the whole feed, so a part of it isn't cached.
	if budgetErr != nil {
		return nil, budgetErr
	}
	if failures == len(c.Districts) {
		return nil, fmt.Errorf("caltrans: every district failed: %w", lastErr)
	}
	return out, nil
}

type caltransFile struct {
	Data []struct {
		RWIS caltransRecord `json:"rwis"`
	} `json:"data"`
}

type caltransRecord struct {
	Index           string `json:"index"`
	RecordTimestamp struct {
		RecordEpoch string `json:"recordEpoch"`
	} `json:"recordTimestamp"`
	Location struct {
		District     string `json:"district"`
		LocationName string `json:"locationName"`
		NearbyPlace  string `json:"nearbyPlace"`
		Longitude    string `json:"longitude"`
		Latitude     string `json:"latitude"`
		Elevation    string `json:"elevation"`
		Route        string `json:"route"`
	} `json:"location"`
	InService string `json:"inService"`
	RWISData  struct {
		WindData struct {
			AvgWindDirection string `json:"essAvgWindDirection"`
			AvgWindSpeed     string `json:"essAvgWindSpeed"`
			MaxWindGustSpeed string `json:"essMaxWindGustSpeed"`
		} `json:"windData"`
		TemperatureData struct {
			SensorTable []struct {
				Entry struct {
					AirTemperature string `json:"essAirTemperature"`
				} `json:"essTemperatureSensorEntry"`
			} `json:"essTemperatureSensorTable"`
		} `json:"temperatureData"`
		HumidityPrecipData struct {
			RelativeHumidity string `json:"essRelativeHumidity"`
		} `json:"humidityPrecipData"`
		PavementSensorData struct {
			SensorTable []struct {
				Entry struct {
					SurfaceTemperature string `json:"essSurfaceTemperature"`
					SensorError        string `json:"essPavementSensorError"`
				} `json:"essPavementSensorEntry"`
			} `json:"essPavementSensorTable"`
		} `json:"pavementSensorData"`
	} `json:"rwisData"`
}

// Some district files list a station's second temperature sensor in the
// same object as its first, with no comma between them (seen in District
// 10). Splitting the two into separate array entries makes it valid JSON
// and keeps both.
var splitSensorEntries = regexp.MustCompile(`\}(\s*)"(essTemperatureSensorEntry|essPavementSensorEntry|essSubSurfaceSensorEntry)"`)

func repairCaltransJSON(b []byte) []byte {
	return splitSensorEntries.ReplaceAll(b, []byte(`}},{$1"$2"`))
}

func (c *Caltrans) district(ctx context.Context, d int) ([]Station, error) {
	u := fmt.Sprintf("%s/d%d/rwis/rwisStatusD%02d.json", strings.TrimRight(c.BaseURL, "/"), d, d)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", c.userAgent)
	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("caltrans d%d: status %d", d, resp.StatusCode)
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, 16<<20))
	if err != nil {
		return nil, err
	}
	var file caltransFile
	if err := json.Unmarshal(body, &file); err != nil {
		if err2 := json.Unmarshal(repairCaltransJSON(body), &file); err2 != nil {
			return nil, fmt.Errorf("caltrans d%d: %w", d, err)
		}
	}
	out := make([]Station, 0, len(file.Data))
	for _, item := range file.Data {
		if st, ok := caltransStation(d, item.RWIS); ok {
			out = append(out, st)
		}
	}
	return out, nil
}

func caltransStation(district int, r caltransRecord) (Station, bool) {
	if r.InService != "true" {
		return Station{}, false
	}
	lat, err1 := strconv.ParseFloat(r.Location.Latitude, 64)
	lon, err2 := strconv.ParseFloat(r.Location.Longitude, 64)
	epoch, err3 := strconv.ParseInt(r.RecordTimestamp.RecordEpoch, 10, 64)
	if err1 != nil || err2 != nil || err3 != nil || lat == 0 || lon == 0 {
		return Station{}, false
	}
	st := Station{
		ID:         fmt.Sprintf("caltrans-d%d-%s", district, r.Index),
		Source:     "Caltrans",
		State:      "CA",
		Name:       r.Location.LocationName,
		Route:      r.Location.Route,
		Lat:        lat,
		Lon:        lon,
		ObservedAt: time.Unix(epoch, 0).UTC(),
	}
	if ft, err := strconv.ParseFloat(r.Location.Elevation, 64); err == nil {
		st.ElevationFt = &ft
	}
	if t := r.RWISData.TemperatureData.SensorTable; len(t) > 0 {
		st.AirTempF = tenthsCToF(t[0].Entry.AirTemperature)
	}
	// A pavement sensor reporting an error (anything but 2, "none": 4 is a
	// cut cable) reads 0 °C rather than nothing, so its temperature is only
	// taken without one.
	if p := r.RWISData.PavementSensorData.SensorTable; len(p) > 0 && p[0].Entry.SensorError == "2" {
		st.SurfaceTempF = tenthsCToF(p[0].Entry.SurfaceTemperature)
	}
	w := r.RWISData.WindData
	st.WindAvgMph = tenthsMsToMph(w.AvgWindSpeed)
	st.WindGustMph = tenthsMsToMph(w.MaxWindGustSpeed)
	if st.WindAvgMph != nil {
		if v, ok := ntcipInt(w.AvgWindDirection); ok && v >= 0 && v <= 360 {
			deg := float64(v)
			st.WindDirDeg = &deg
		}
	}
	if v, ok := ntcipInt(r.RWISData.HumidityPrecipData.RelativeHumidity); ok && v >= 0 && v <= 100 {
		pct := float64(v)
		st.RelativeHumidityPct = &pct
	}
	return st, true
}

func ntcipInt(s string) (int, bool) {
	v, err := strconv.Atoi(strings.TrimSpace(s))
	return v, err == nil
}

// Temperatures in tenths of °C; 1001 and up is "no reading". Anything
// outside -60 to 60 °C is a sensor fault.
func tenthsCToF(s string) *float64 {
	v, ok := ntcipInt(s)
	if !ok || v >= 1001 || v < -600 || v > 600 {
		return nil
	}
	f := geo.Round1(geo.CToF(float64(v) / 10))
	return &f
}

// Wind speeds in tenths of m/s; 65535 is "no reading".
func tenthsMsToMph(s string) *float64 {
	v, ok := ntcipInt(s)
	if !ok || v < 0 || v >= 65535 {
		return nil
	}
	mph := math.Round(float64(v) / 10 * 2.236936)
	return &mph
}
