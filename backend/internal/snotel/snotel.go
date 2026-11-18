// Package snotel reads SNOTEL stations straight from the USDA NRCS Air and
// Water Database (AWDB) REST API (wcc.sc.egov.usda.gov/awdbRestApi: public,
// no key). SNOTEL sites are automated snow stations, most of them high in
// the western mountains, reporting snow water equivalent, snow depth, and
// air temperature every hour.
//
// Two ways to serve the Conditions page's SNOTEL layer, both a Source:
// Client proxies AWDB live (the station list cached for a day, readings for
// the stations in a map's view fetched in batches and cached for 20
// minutes), and Stored reads our own copy, which Syncer keeps from AWDB on
// an interval (sync.go, store.go). SNOTEL_SYNC_ENABLED picks Stored.
//
// Field names follow the AWDB v1 JSON: stations are objects with
// stationTriplet ("335:CO:SNTL"), stationId, stateCode, networkCode, name,
// elevation (ft), latitude, longitude, and dataTimeZone (hours from UTC,
// standard time all year). /data answers an array of {stationTriplet, data:
// [{stationElement: {elementCode, storedUnitCode, ...}, values: [{date,
// value}]}]}, with hourly dates as "2006-01-02 15:04" in the station's time.
package snotel

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"net/url"
	"sort"
	"strings"
	"sync"
	"time"

	"coldsmokelabs/internal/cache"
	"coldsmokelabs/internal/geo"
)

const (
	DefaultBaseURL = "https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1"
	Attribution    = "SNOTEL data: USDA NRCS National Water and Climate Center"

	// The most stations one view returns, nearest its centre first.
	MaxStations = 300
	// Stations per /data request, and requests at once.
	batchSize   = 40
	concurrency = 4
)

var ErrUpstream = errors.New("nrcs awdb request failed")

// Source answers the SNOTEL stations in a map's view, with their latest
// readings.
type Source interface {
	Stations(ctx context.Context, b geo.BBox) (*Result, error)
}

// Elements read: snow water equivalent (in), snow depth (in), observed air
// temperature (°F), and precipitation accumulated over the water year (in).
// The live proxy asks for the first three; the sync stores all four.
const (
	elemSWE    = "WTEQ"
	elemDepth  = "SNWD"
	elemTemp   = "TOBS"
	elemPrecip = "PREC"
)

var (
	proxyElements = []string{elemSWE, elemDepth, elemTemp}
	syncElements  = []string{elemSWE, elemDepth, elemTemp, elemPrecip}
)

type Client struct {
	BaseURL    string
	httpClient *http.Client
	userAgent  string
	stations   *cache.TTL[string, []stationMeta]
	readings   *cache.TTL[string, Reading]
	now        func() time.Time
}

func NewClient(userAgent string) *Client {
	return &Client{
		BaseURL:    DefaultBaseURL,
		httpClient: &http.Client{Timeout: 30 * time.Second},
		userAgent:  userAgent,
		stations:   cache.NewTTL[string, []stationMeta](24*time.Hour, 4),
		readings:   cache.NewTTL[string, Reading](20*time.Minute, 5_000),
		now:        time.Now,
	}
}

type stationMeta struct {
	StationTriplet string   `json:"stationTriplet"`
	StationID      string   `json:"stationId"`
	StateCode      string   `json:"stateCode"`
	NetworkCode    string   `json:"networkCode"`
	Name           *string  `json:"name"`
	Elevation      *float64 `json:"elevation"`
	Latitude       float64  `json:"latitude"`
	Longitude      float64  `json:"longitude"`
	DataTimeZone   *float64 `json:"dataTimeZone"`
}

type elementData struct {
	StationElement struct {
		ElementCode    string `json:"elementCode"`
		StoredUnitCode string `json:"storedUnitCode"`
	} `json:"stationElement"`
	Values []struct {
		Date  *string  `json:"date"`
		Value *float64 `json:"value"`
	} `json:"values"`
}

type stationData struct {
	StationTriplet string        `json:"stationTriplet"`
	Data           []elementData `json:"data"`
}

// Reading is a station's latest hourly values. Any of them can be missing:
// sensors fail, and some sites don't measure depth.
type Reading struct {
	ObservedAt           *time.Time `json:"observed_at"`
	SWEIn                *float64   `json:"swe_in"`
	SWEChange24hIn       *float64   `json:"swe_change_24h_in"`
	SnowDepthIn          *float64   `json:"snow_depth_in"`
	SnowDepthChange24hIn *float64   `json:"snow_depth_change_24h_in"`
	AirTempF             *float64   `json:"air_temp_f"`
}

type Station struct {
	Triplet     string   `json:"triplet"`
	Name        string   `json:"name"`
	State       string   `json:"state"`
	ElevationFt *float64 `json:"elevation_ft"`
	Lat         float64  `json:"lat"`
	Lon         float64  `json:"lon"`
	// The station's page on the NRCS site.
	URL string `json:"url"`
	Reading
}

type Result struct {
	Attribution string    `json:"attribution"`
	Stations    []Station `json:"stations"`
	// True when some readings couldn't be fetched; those stations show
	// without values.
	Partial bool `json:"partial"`
}

func (c *Client) get(ctx context.Context, path string, q url.Values, out any) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.BaseURL+path+"?"+q.Encode(), nil)
	if err != nil {
		return err
	}
	req.Header.Set("User-Agent", c.userAgent)
	req.Header.Set("Accept", "application/json")
	resp, err := c.httpClient.Do(req)
	if err != nil {
		return fmt.Errorf("%w: %v", ErrUpstream, err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 1<<16))
		return fmt.Errorf("%w: %s status %d", ErrUpstream, path, resp.StatusCode)
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 32<<20)).Decode(out); err != nil {
		return fmt.Errorf("%w: %s: %v", ErrUpstream, path, err)
	}
	return nil
}

// allStations is every active SNOTEL station, from cache when it can be.
// While AWDB is down, yesterday's list still serves.
func (c *Client) allStations(ctx context.Context) ([]stationMeta, error) {
	const key = "SNTL"
	if s, ok := c.stations.Get(key); ok {
		return s, nil
	}
	stations, err := c.fetchStations(ctx)
	if err != nil {
		if s, ok := c.stations.Stale(key); ok {
			return s, nil
		}
		return nil, err
	}
	c.stations.Set(key, stations)
	return stations, nil
}

// fetchStations asks AWDB for every active SNOTEL station, uncached.
func (c *Client) fetchStations(ctx context.Context) ([]stationMeta, error) {
	q := url.Values{}
	q.Set("stationTriplets", "*:*:SNTL")
	q.Set("activeOnly", "true")
	q.Set("returnForecastPointMetadata", "false")
	q.Set("returnReservoirMetadata", "false")
	q.Set("returnStationElements", "false")
	var stations []stationMeta
	if err := c.get(ctx, "/stations", q, &stations); err != nil {
		return nil, err
	}
	return stations, nil
}

// inView is the stations inside b, nearest its centre first, at most
// MaxStations of them.
func inView(all []stationMeta, b geo.BBox) []stationMeta {
	var in []stationMeta
	for _, s := range all {
		if b.Contains(s.Latitude, s.Longitude) {
			in = append(in, s)
		}
	}
	clat, clon := b.Center()
	sort.Slice(in, func(i, j int) bool {
		return geo.HaversineMiles(clat, clon, in[i].Latitude, in[i].Longitude) <
			geo.HaversineMiles(clat, clon, in[j].Latitude, in[j].Longitude)
	})
	if len(in) > MaxStations {
		in = in[:MaxStations]
	}
	return in
}

func buildResult(in []stationMeta, readings map[string]Reading, partial bool) *Result {
	res := &Result{Attribution: Attribution, Stations: make([]Station, 0, len(in)), Partial: partial}
	for _, s := range in {
		name := s.StationTriplet
		if s.Name != nil && *s.Name != "" {
			name = *s.Name
		}
		res.Stations = append(res.Stations, Station{
			Triplet:     s.StationTriplet,
			Name:        name,
			State:       s.StateCode,
			ElevationFt: s.Elevation,
			Lat:         s.Latitude,
			Lon:         s.Longitude,
			URL:         "https://wcc.sc.egov.usda.gov/nwcc/site?sitenum=" + url.QueryEscape(s.StationID),
			Reading:     readings[s.StationTriplet],
		})
	}
	return res
}

// Stations returns the SNOTEL stations inside b, with their latest readings.
func (c *Client) Stations(ctx context.Context, b geo.BBox) (*Result, error) {
	all, err := c.allStations(ctx)
	if err != nil {
		return nil, err
	}
	in := inView(all, b)

	readings := map[string]Reading{}
	var missing []stationMeta
	for _, s := range in {
		if r, ok := c.readings.Get(s.StationTriplet); ok {
			readings[s.StationTriplet] = r
		} else {
			missing = append(missing, s)
		}
	}

	var (
		mu       sync.Mutex
		wg       sync.WaitGroup
		failures int
		batches  int
		sem      = make(chan struct{}, concurrency)
	)
	for start := 0; start < len(missing); start += batchSize {
		batch := missing[start:min(start+batchSize, len(missing))]
		batches++
		wg.Add(1)
		go func() {
			defer wg.Done()
			sem <- struct{}{}
			defer func() { <-sem }()
			got, err := c.fetchReadings(ctx, batch)
			mu.Lock()
			defer mu.Unlock()
			if err != nil {
				failures++
				return
			}
			for triplet, r := range got {
				readings[triplet] = r
				c.readings.Set(triplet, r)
			}
		}()
	}
	wg.Wait()
	if batches > 0 && failures == batches && len(readings) == 0 {
		return nil, fmt.Errorf("%w: no readings", ErrUpstream)
	}

	return buildResult(in, readings, failures > 0), nil
}

// fetchReadings reads the last two days of hourly values for a batch of
// stations. A station AWDB returns nothing for gets an empty reading, which
// is cached too, so it isn't asked for again on every pan.
func (c *Client) fetchReadings(ctx context.Context, batch []stationMeta) (map[string]Reading, error) {
	now := c.now().UTC()
	// Whole days, wide enough to hold the last 24 hours in any US time zone.
	hourly, err := c.fetchHourly(ctx, batch, proxyElements, now.AddDate(0, 0, -2), now.AddDate(0, 0, 1))
	if err != nil {
		return nil, err
	}
	out := make(map[string]Reading, len(batch))
	for _, s := range batch {
		out[s.StationTriplet] = readingFromSamples(hourly[s.StationTriplet])
	}
	return out, nil
}

// stationZone is the fixed zone a station's hourly dates are in.
func stationZone(s stationMeta) *time.Location {
	offset := -8.0 // Pacific standard, if a station doesn't say
	if s.DataTimeZone != nil {
		offset = *s.DataTimeZone
	}
	return time.FixedZone("station", int(offset*3600))
}

// fetchHourly reads a batch of stations' hourly values from begin's date to
// end's, by station triplet and then element code, oldest first. A station
// AWDB returns nothing for is absent.
func (c *Client) fetchHourly(ctx context.Context, batch []stationMeta, elements []string, begin, end time.Time) (map[string]map[string][]sample, error) {
	triplets := make([]string, len(batch))
	zones := map[string]*time.Location{}
	for i, s := range batch {
		triplets[i] = s.StationTriplet
		zones[s.StationTriplet] = stationZone(s)
	}
	q := url.Values{}
	q.Set("stationTriplets", strings.Join(triplets, ","))
	q.Set("elements", strings.Join(elements, ","))
	q.Set("duration", "HOURLY")
	q.Set("beginDate", begin.Format("2006-01-02"))
	q.Set("endDate", end.Format("2006-01-02"))
	var data []stationData
	if err := c.get(ctx, "/data", q, &data); err != nil {
		return nil, err
	}
	out := make(map[string]map[string][]sample, len(data))
	for _, sd := range data {
		zone := zones[sd.StationTriplet]
		if zone == nil {
			continue
		}
		byElement := map[string][]sample{}
		for _, e := range sd.Data {
			if s := samplesOf(e, zone); len(s) > 0 {
				byElement[e.StationElement.ElementCode] = append(byElement[e.StationElement.ElementCode], s...)
			}
		}
		for _, smp := range byElement {
			sort.Slice(smp, func(i, j int) bool { return smp[i].at.Before(smp[j].at) })
		}
		out[sd.StationTriplet] = byElement
	}
	return out, nil
}

type sample struct {
	at    time.Time
	value float64
}

func samplesOf(e elementData, zone *time.Location) []sample {
	var out []sample
	for _, v := range e.Values {
		if v.Date == nil || v.Value == nil || math.IsNaN(*v.Value) {
			continue
		}
		at, ok := parseDate(*v.Date, zone)
		if !ok {
			continue
		}
		out = append(out, sample{at, *v.Value})
	}
	sort.Slice(out, func(i, j int) bool { return out[i].at.Before(out[j].at) })
	return out
}

func parseDate(s string, zone *time.Location) (time.Time, bool) {
	for _, layout := range []string{"2006-01-02 15:04", "2006-01-02 15:04:05", "2006-01-02T15:04", "2006-01-02"} {
		if t, err := time.ParseInLocation(layout, s, zone); err == nil {
			return t, true
		}
	}
	return time.Time{}, false
}

// change24h is the latest value less the one 24 hours before it (or the
// nearest within three hours of that, for a missed reading).
func change24h(s []sample) *float64 {
	if len(s) < 2 {
		return nil
	}
	latest := s[len(s)-1]
	target := latest.at.Add(-24 * time.Hour)
	var best *sample
	for i := range s {
		d := s[i].at.Sub(target)
		if d < 0 {
			d = -d
		}
		if d <= 3*time.Hour && (best == nil || d < absDur(best.at.Sub(target))) {
			best = &s[i]
		}
	}
	if best == nil {
		return nil
	}
	v := geo.Round1(latest.value - best.value)
	return &v
}

func absDur(d time.Duration) time.Duration {
	if d < 0 {
		return -d
	}
	return d
}

// readingFromSamples is a station's latest reading from its hourly samples
// by element code, each oldest first.
func readingFromSamples(byElement map[string][]sample) Reading {
	var r Reading
	note := func(at time.Time) {
		at = at.UTC()
		if r.ObservedAt == nil || at.After(*r.ObservedAt) {
			r.ObservedAt = &at
		}
	}
	for code, s := range byElement {
		if len(s) == 0 {
			continue
		}
		latest := s[len(s)-1]
		v := geo.Round1(latest.value)
		switch code {
		case elemSWE:
			r.SWEIn = &v
			r.SWEChange24hIn = change24h(s)
		case elemDepth:
			r.SnowDepthIn = &v
			r.SnowDepthChange24hIn = change24h(s)
		case elemTemp:
			r.AirTempF = &v
		default:
			continue
		}
		note(latest.at)
	}
	return r
}
