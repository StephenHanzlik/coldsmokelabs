// Package openmeteo reads gridded model forecasts from Open-Meteo
// (open-meteo.com: free for non-commercial use, no key). Open-Meteo blends
// the best models for each place (HRRR and NBM in the US, ECMWF, GFS) and
// downscales each point to its own 90 m terrain elevation, which matters in
// the mountains: a ridge and the valley under it get different temperatures
// and snow from the same model cell.
//
// Two reads: Grid, a lattice of points over a map's view summarised for the
// forecast layer, and Point, a week's forecast for one clicked point. Both
// are cached, since Open-Meteo's free tier counts every location in a
// request against a daily limit.
package openmeteo

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"net/url"
	"strings"
	"time"

	"coldsmokelabs/internal/cache"
	"coldsmokelabs/internal/geo"
)

const (
	DefaultBaseURL = "https://api.open-meteo.com/v1/forecast"
	// Attribution Open-Meteo asks for (CC BY 4.0 data).
	Attribution = "Weather data by Open-Meteo.com (CC BY 4.0)"
	// The model choice: Open-Meteo's own blend of the best models for each place.
	Model = "best_match"

	// The most points one grid read returns. A view that needs more at the
	// coarsest spacing is refused (zoom in).
	MaxCells = 160
	// Locations per upstream request, keeping URLs a sensible length.
	batchSize = 80
	// How far ahead the grid summarises.
	gridHours = 72
)

// Lattice spacings, in degrees of latitude, from finest to coarsest. The
// finest is about 3 km, HRRR's own grid; finer would only repeat values.
// Longitude steps are 1.3 times as wide, which keeps cells roughly square on
// the map at the latitudes of US mountain ranges.
var latSteps = []float64{0.03, 0.06, 0.12, 0.25, 0.5}

const lonStepRatio = 1.3

var (
	ErrTooLarge = errors.New("view too large for the forecast grid; zoom in")
	ErrUpstream = errors.New("open-meteo request failed")
)

type Client struct {
	BaseURL    string
	httpClient *http.Client
	userAgent  string
	cells      *cache.TTL[string, Cell]
	points     *cache.TTL[string, *PointForecast]
}

func NewClient(userAgent string) *Client {
	return &Client{
		BaseURL:    DefaultBaseURL,
		httpClient: &http.Client{Timeout: 20 * time.Second},
		userAgent:  userAgent,
		cells:      cache.NewTTL[string, Cell](30*time.Minute, 50_000),
		points:     cache.NewTTL[string, *PointForecast](30*time.Minute, 2_000),
	}
}

// Cell is one grid point's forecast summary, at the centre of its cell.
type Cell struct {
	Lat float64 `json:"lat"`
	Lon float64 `json:"lon"`
	// The terrain elevation Open-Meteo downscaled this point to.
	ElevationFt     *float64 `json:"elevation_ft"`
	TempF           *float64 `json:"temp_f"`
	Snow24hIn       *float64 `json:"snow_24h_in"`
	Snow72hIn       *float64 `json:"snow_72h_in"`
	GustMax24hMph   *float64 `json:"gust_max_24h_mph"`
	FreezingLevelFt *float64 `json:"freezing_level_ft"`
	// First hour of the forecast these values cover, UTC.
	ValidFrom string `json:"valid_from"`
}

type Grid struct {
	Model       string  `json:"model"`
	Attribution string  `json:"attribution"`
	LatStep     float64 `json:"lat_step"`
	LonStep     float64 `json:"lon_step"`
	Cells       []Cell  `json:"cells"`
}

type gridPoint struct {
	key      string
	lat, lon float64
}

// lattice picks the finest spacing that covers b in at most MaxCells
// points, and lists them. Points sit at fixed multiples of the spacing, not
// relative to the view, so a pan reuses the cached points it still covers.
func lattice(b geo.BBox) (latStep, lonStep float64, points []gridPoint, err error) {
	for _, step := range latSteps {
		ls := step * lonStepRatio
		i0, i1 := int(math.Floor(b.South/step)), int(math.Floor(b.North/step))
		j0, j1 := int(math.Floor(b.West/ls)), int(math.Floor(b.East/ls))
		if (i1-i0+1)*(j1-j0+1) > MaxCells {
			continue
		}
		for i := i0; i <= i1; i++ {
			for j := j0; j <= j1; j++ {
				points = append(points, gridPoint{
					key: fmt.Sprintf("%g:%d:%d", step, i, j),
					lat: round4((float64(i) + 0.5) * step),
					lon: round4((float64(j) + 0.5) * ls),
				})
			}
		}
		return step, ls, points, nil
	}
	return 0, 0, nil, ErrTooLarge
}

func round4(v float64) float64 { return math.Round(v*1e4) / 1e4 }

// Grid returns the forecast summary for a lattice of points over b.
func (c *Client) Grid(ctx context.Context, b geo.BBox) (*Grid, error) {
	latStep, lonStep, points, err := lattice(b)
	if err != nil {
		return nil, err
	}
	grid := &Grid{Model: Model, Attribution: Attribution, LatStep: latStep, LonStep: lonStep, Cells: make([]Cell, 0, len(points))}

	var missing []gridPoint
	for _, p := range points {
		if cell, ok := c.cells.Get(p.key); ok {
			grid.Cells = append(grid.Cells, cell)
		} else {
			missing = append(missing, p)
		}
	}

	for start := 0; start < len(missing); start += batchSize {
		batch := missing[start:min(start+batchSize, len(missing))]
		lats := make([]float64, len(batch))
		lons := make([]float64, len(batch))
		for i, p := range batch {
			lats[i], lons[i] = p.lat, p.lon
		}
		q := url.Values{}
		q.Set("hourly", "temperature_2m,snowfall,wind_gusts_10m,freezing_level_height")
		q.Set("forecast_hours", fmt.Sprint(gridHours))
		q.Set("wind_speed_unit", "mph")
		q.Set("timezone", "GMT")
		q.Set("models", Model)
		locs, err := c.fetch(ctx, lats, lons, q)
		if err != nil {
			return nil, err
		}
		if len(locs) != len(batch) {
			return nil, fmt.Errorf("%w: %d locations back for %d asked", ErrUpstream, len(locs), len(batch))
		}
		for i, loc := range locs {
			cell := summarise(batch[i].lat, batch[i].lon, loc)
			c.cells.Set(batch[i].key, cell)
			grid.Cells = append(grid.Cells, cell)
		}
	}
	return grid, nil
}

// summarise turns one location's hourly series into a grid cell. Hours run
// from the current hour; missing values (null) are skipped, and a summary
// with no values at all is null.
func summarise(lat, lon float64, loc location) Cell {
	h := loc.Hourly
	cell := Cell{Lat: lat, Lon: lon}
	if loc.Elevation != nil {
		cell.ElevationFt = ptr(math.Round(*loc.Elevation * geo.FeetPerMeter))
	}
	if len(h.Time) > 0 {
		cell.ValidFrom = h.Time[0] + "Z"
	}
	if v := first(h.Temperature2m); v != nil {
		cell.TempF = ptr(geo.Round1(geo.CToF(*v)))
	}
	if v := first(h.FreezingLevelHeight); v != nil {
		cell.FreezingLevelFt = ptr(math.Round(*v * geo.FeetPerMeter))
	}
	// Snowfall is in cm.
	if v := sum(h.Snowfall, 24); v != nil {
		cell.Snow24hIn = ptr(geo.Round1(*v / 2.54))
	}
	if v := sum(h.Snowfall, gridHours); v != nil {
		cell.Snow72hIn = ptr(geo.Round1(*v / 2.54))
	}
	if v := maxOf(h.WindGusts10m, 24); v != nil {
		cell.GustMax24hMph = ptr(math.Round(*v))
	}
	return cell
}

// DailyForecast is one local day at a point.
type DailyForecast struct {
	Date       string   `json:"date"`
	HighF      *float64 `json:"high_f"`
	LowF       *float64 `json:"low_f"`
	SnowIn     *float64 `json:"snow_in"`
	PrecipIn   *float64 `json:"precip_in"`
	GustMaxMph *float64 `json:"gust_max_mph"`
	WindDirDeg *float64 `json:"wind_dir_deg"`
}

// HourlyForecast is one hour at a point, local time.
type HourlyForecast struct {
	Time            string   `json:"time"`
	TempF           *float64 `json:"temp_f"`
	SnowIn          *float64 `json:"snow_in"`
	GustMph         *float64 `json:"gust_mph"`
	FreezingLevelFt *float64 `json:"freezing_level_ft"`
}

type PointForecast struct {
	Model       string `json:"model"`
	Attribution string `json:"attribution"`
	// Where Open-Meteo answered for: the nearest model point, downscaled to
	// the clicked point's terrain elevation.
	Latitude    float64          `json:"latitude"`
	Longitude   float64          `json:"longitude"`
	ElevationFt *float64         `json:"elevation_ft"`
	Timezone    string           `json:"timezone"`
	Daily       []DailyForecast  `json:"daily"`
	Hourly      []HourlyForecast `json:"hourly"`
}

// Point returns a week of daily forecasts, and the next 48 hours, at a point.
func (c *Client) Point(ctx context.Context, lat, lon float64) (*PointForecast, error) {
	key := fmt.Sprintf("%.3f,%.3f", lat, lon)
	if f, ok := c.points.Get(key); ok {
		return f, nil
	}
	q := url.Values{}
	q.Set("daily", "temperature_2m_max,temperature_2m_min,snowfall_sum,precipitation_sum,wind_gusts_10m_max,wind_direction_10m_dominant")
	q.Set("hourly", "temperature_2m,snowfall,wind_gusts_10m,freezing_level_height")
	q.Set("forecast_days", "7")
	q.Set("forecast_hours", "48")
	q.Set("wind_speed_unit", "mph")
	q.Set("timezone", "auto")
	q.Set("models", Model)
	locs, err := c.fetch(ctx, []float64{lat}, []float64{lon}, q)
	if err != nil {
		return nil, err
	}
	if len(locs) != 1 {
		return nil, fmt.Errorf("%w: %d locations back for 1 asked", ErrUpstream, len(locs))
	}
	loc := locs[0]
	f := &PointForecast{
		Model:       Model,
		Attribution: Attribution,
		Latitude:    loc.Latitude,
		Longitude:   loc.Longitude,
		Timezone:    loc.Timezone,
		Daily:       []DailyForecast{},
		Hourly:      []HourlyForecast{},
	}
	if loc.Elevation != nil {
		f.ElevationFt = ptr(math.Round(*loc.Elevation * geo.FeetPerMeter))
	}
	d := loc.Daily
	for i, date := range d.Time {
		f.Daily = append(f.Daily, DailyForecast{
			Date:       date,
			HighF:      mapAt(d.Temperature2mMax, i, func(v float64) float64 { return geo.Round1(geo.CToF(v)) }),
			LowF:       mapAt(d.Temperature2mMin, i, func(v float64) float64 { return geo.Round1(geo.CToF(v)) }),
			SnowIn:     mapAt(d.SnowfallSum, i, func(v float64) float64 { return geo.Round1(v / 2.54) }),
			PrecipIn:   mapAt(d.PrecipitationSum, i, func(v float64) float64 { return math.Round(v/25.4*100) / 100 }),
			GustMaxMph: mapAt(d.WindGusts10mMax, i, math.Round),
			WindDirDeg: mapAt(d.WindDirection10mDominant, i, math.Round),
		})
	}
	h := loc.Hourly
	for i, t := range h.Time {
		f.Hourly = append(f.Hourly, HourlyForecast{
			Time:            t,
			TempF:           mapAt(h.Temperature2m, i, func(v float64) float64 { return geo.Round1(geo.CToF(v)) }),
			SnowIn:          mapAt(h.Snowfall, i, func(v float64) float64 { return geo.Round1(v / 2.54) }),
			GustMph:         mapAt(h.WindGusts10m, i, math.Round),
			FreezingLevelFt: mapAt(h.FreezingLevelHeight, i, func(v float64) float64 { return math.Round(v * geo.FeetPerMeter) }),
		})
	}
	c.points.Set(key, f)
	return f, nil
}

// location is one location in Open-Meteo's response. Values are metric
// (°C, cm of snow, mm of precipitation, m) except wind, asked for in mph.
type location struct {
	Latitude  float64  `json:"latitude"`
	Longitude float64  `json:"longitude"`
	Elevation *float64 `json:"elevation"`
	Timezone  string   `json:"timezone"`
	Hourly    struct {
		Time                []string   `json:"time"`
		Temperature2m       []*float64 `json:"temperature_2m"`
		Snowfall            []*float64 `json:"snowfall"`
		WindGusts10m        []*float64 `json:"wind_gusts_10m"`
		FreezingLevelHeight []*float64 `json:"freezing_level_height"`
	} `json:"hourly"`
	Daily struct {
		Time                     []string   `json:"time"`
		Temperature2mMax         []*float64 `json:"temperature_2m_max"`
		Temperature2mMin         []*float64 `json:"temperature_2m_min"`
		SnowfallSum              []*float64 `json:"snowfall_sum"`
		PrecipitationSum         []*float64 `json:"precipitation_sum"`
		WindGusts10mMax          []*float64 `json:"wind_gusts_10m_max"`
		WindDirection10mDominant []*float64 `json:"wind_direction_10m_dominant"`
	} `json:"daily"`
}

// fetch asks for several locations at once. Open-Meteo answers one location
// with an object and several with an array, in the order asked.
func (c *Client) fetch(ctx context.Context, lats, lons []float64, q url.Values) ([]location, error) {
	q.Set("latitude", joinFloats(lats))
	q.Set("longitude", joinFloats(lons))
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.BaseURL+"?"+q.Encode(), nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", c.userAgent)
	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrUpstream, err)
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(io.LimitReader(resp.Body, 32<<20))
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrUpstream, err)
	}
	if resp.StatusCode != http.StatusOK {
		var e struct {
			Reason string `json:"reason"`
		}
		_ = json.Unmarshal(body, &e)
		return nil, fmt.Errorf("%w: status %d %s", ErrUpstream, resp.StatusCode, e.Reason)
	}
	body = bytes.TrimSpace(body)
	if len(body) > 0 && body[0] == '{' {
		var one location
		if err := json.Unmarshal(body, &one); err != nil {
			return nil, fmt.Errorf("%w: %v", ErrUpstream, err)
		}
		return []location{one}, nil
	}
	var many []location
	if err := json.Unmarshal(body, &many); err != nil {
		return nil, fmt.Errorf("%w: %v", ErrUpstream, err)
	}
	return many, nil
}

func joinFloats(v []float64) string {
	s := make([]string, len(v))
	for i, f := range v {
		s[i] = fmt.Sprintf("%.4f", f)
	}
	return strings.Join(s, ",")
}

func ptr(v float64) *float64 { return &v }

func first(vs []*float64) *float64 {
	for _, v := range vs {
		if v != nil {
			return v
		}
	}
	return nil
}

func sum(vs []*float64, n int) *float64 {
	var total float64
	seen := false
	for i, v := range vs {
		if i >= n {
			break
		}
		if v != nil {
			total += *v
			seen = true
		}
	}
	if !seen {
		return nil
	}
	return &total
}

func maxOf(vs []*float64, n int) *float64 {
	var best *float64
	for i, v := range vs {
		if i >= n {
			break
		}
		if v != nil && (best == nil || *v > *best) {
			best = v
		}
	}
	return best
}

func mapAt(vs []*float64, i int, f func(float64) float64) *float64 {
	if i >= len(vs) || vs[i] == nil {
		return nil
	}
	return ptr(f(*vs[i]))
}
