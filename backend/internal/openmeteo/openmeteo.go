// Package openmeteo reads model forecasts from Open-Meteo (open-meteo.com:
// free for non-commercial use, no key). Open-Meteo blends the best models
// for each place (HRRR and NBM in the US, ECMWF, GFS) and adjusts each
// forecast to an elevation, which matters in the mountains: a ridge and the
// valley under it get different temperatures, and so rain or snow, from the
// same model cell. The adjustment is for temperature; precipitation totals
// stay the model cell's, so big storms read light on summits.
//
// Point answers a clicked point at its own elevation (the caller's, from
// the same terrain tiles the maps use, or Open-Meteo's elevation lookup):
// the temperature now, each 24 hours from 72 hours ago to 72 hours ahead
// summarised, and the same 144 hours one by one for the forecast chart, from
// one request. The past hours are the model's own run, not measurements.
// Answers are cached, since the free tier counts requests against a daily
// limit. Plan's route forecast (day.go) asks for a trip's day instead.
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
	"coldsmokelabs/internal/upstream"
)

const (
	DefaultBaseURL = "https://api.open-meteo.com/v1"
	// Attribution Open-Meteo asks for (CC BY 4.0 data).
	Attribution = "Weather data by Open-Meteo.com (CC BY 4.0)"
	// The model choice: Open-Meteo's own blend of the best models for each place.
	Model = "best_match"
	// The hours a point forecast looks back over and ahead to.
	pastHours = 72
	nextHours = 72
)

// Elevations a caller can ask for, in metres: below the Dead Sea to above
// Denali, which catches feet passed as metres in most mountain ranges.
const (
	MinElevationM = -450
	MaxElevationM = 6200
)

var (
	ErrUpstream     = errors.New("open-meteo request failed")
	ErrBadElevation = fmt.Errorf("elevation must be %d to %d m", MinElevationM, MaxElevationM)
)

type Client struct {
	BaseURL    string
	GeocodeURL string
	httpClient *http.Client
	userAgent  string
	points     *cache.TTL[string, *PointForecast]
	days       *cache.TTL[string, *DayForecast]
	places     *cache.TTL[string, *Place]
}

// budget is 90% of the free tier's allowance (600 a minute, 5,000 an hour,
// and 10,000 a day), shared by the forecasts and the place search. Past it,
// requests fail with upstream.ErrOverBudget and the API answers 503.
func budget() *upstream.Budget {
	return upstream.NewBudget(
		upstream.Limit{Max: 540, Per: time.Minute},
		upstream.Limit{Max: 4_500, Per: time.Hour},
		upstream.Limit{Max: 9_000, Per: 24 * time.Hour},
	)
}

func NewClient(userAgent string) *Client {
	return &Client{
		BaseURL:    DefaultBaseURL,
		GeocodeURL: DefaultGeocodeURL,
		// Short, with one retry: Open-Meteo sometimes leaves a connection
		// hanging, and the next attempt answers at once.
		httpClient: upstream.Client("open-meteo", 8*time.Second, upstream.WithBudget(budget())),
		userAgent:  userAgent,
		points:     cache.NewTTL[string, *PointForecast](30*time.Minute, 2_000),
		days:       cache.NewTTL[string, *DayForecast](30*time.Minute, 1_000),
		places:     newGeocodeCache(),
	}
}

// Sky is the weather over 24 hours, for an icon: the most notable of what
// the model has there.
type Sky string

const (
	SkyClear   Sky = "clear"
	SkyPartly  Sky = "partly"
	SkyCloudy  Sky = "cloudy"
	SkyFog     Sky = "fog"
	SkyRain    Sky = "rain"
	SkySnow    Sky = "snow"
	SkyMixed   Sky = "mixed"
	SkyThunder Sky = "thunder"
)

// Period is the point's weather over 24 hours, from FromHour to ToHour
// relative to now: -48 to -24 is the day before yesterday's 24 hours.
type Period struct {
	FromHour   int      `json:"from_hour"`
	ToHour     int      `json:"to_hour"`
	SnowIn     float64  `json:"snow_in"`
	RainIn     float64  `json:"rain_in"`
	HighF      *float64 `json:"high_f"`
	LowF       *float64 `json:"low_f"`
	Sky        Sky      `json:"sky"`
	GustMaxMph *float64 `json:"gust_max_mph"`
	// Where the wind mostly blows from, averaged by strength.
	WindFromDeg *float64 `json:"wind_from_deg"`
	// The highest freezing level.
	FreezingLevelFt *float64 `json:"freezing_level_ft"`
}

type PointForecast struct {
	Model       string  `json:"model"`
	Attribution string  `json:"attribution"`
	Latitude    float64 `json:"latitude"`
	Longitude   float64 `json:"longitude"`
	Timezone    string  `json:"timezone"`
	// The current hour, local time, where the periods split into past and next.
	ValidFrom string `json:"valid_from"`
	// The point's elevation, and where it came from: "point" (the caller's,
	// for the ground at the clicked point) or "model" (Open-Meteo's lookup).
	ElevationFt     float64  `json:"elevation_ft"`
	ElevationSource string   `json:"elevation_source"`
	TempNowF        *float64 `json:"temp_now_f"`
	// Every 24 hours from pastHours ago to nextHours ahead, oldest first.
	Periods []Period `json:"periods"`
	// The same hours one by one.
	Hourly Hourly `json:"hourly"`
}

// Hourly is a run of hours at one spot, oldest first, for the forecast
// chart: what falls each hour, the temperature, and the wind. Each slice
// has one value per time; null where the model has none.
type Hourly struct {
	// Local time, "2026-11-21T06:00", in the spot's own time zone.
	Time        []string   `json:"time"`
	SnowIn      []float64  `json:"snow_in"`
	RainIn      []float64  `json:"rain_in"`
	TempF       []*float64 `json:"temp_f"`
	WindMph     []*float64 `json:"wind_mph"`
	GustMph     []*float64 `json:"gust_mph"`
	WindFromDeg []*float64 `json:"wind_from_deg"`
}

// hourlyOf cuts hours from to to (exclusive) out of a spot's series, as far
// as it has them, converted: snow to inches (two places), rain and showers
// together to inches (three places), °F and mph to whole numbers.
func hourlyOf(loc location, from, to int) Hourly {
	h := loc.Hourly
	from = max(from, 0)
	to = min(to, len(h.Time))
	out := Hourly{Time: []string{}, SnowIn: []float64{}, RainIn: []float64{}, TempF: []*float64{}, WindMph: []*float64{}, GustMph: []*float64{}, WindFromDeg: []*float64{}}
	at := func(vs []*float64, i int) *float64 {
		if i < len(vs) {
			return vs[i]
		}
		return nil
	}
	val := func(v *float64) float64 {
		if v == nil {
			return 0
		}
		return *v
	}
	for i := from; i < to; i++ {
		out.Time = append(out.Time, h.Time[i])
		out.SnowIn = append(out.SnowIn, math.Round(val(at(h.Snowfall, i))/2.54*100)/100)
		out.RainIn = append(out.RainIn, math.Round((val(at(h.Rain, i))+val(at(h.Showers, i)))/25.4*1000)/1000)
		var temp *float64
		if v := at(h.Temperature2m, i); v != nil {
			temp = ptr(math.Round(geo.CToF(*v)))
		}
		out.TempF = append(out.TempF, temp)
		out.WindMph = append(out.WindMph, roundPtr(at(h.WindSpeed10m, i)))
		out.GustMph = append(out.GustMph, roundPtr(at(h.WindGusts10m, i)))
		out.WindFromDeg = append(out.WindFromDeg, roundPtr(at(h.WindDirection10m, i)))
	}
	return out
}

// Point returns the forecast at a point. elevationM, when given, is the
// ground elevation there in metres; nil asks Open-Meteo's elevation lookup.
func (c *Client) Point(ctx context.Context, lat, lon float64, elevationM *float64) (*PointForecast, error) {
	source := "point"
	if elevationM != nil {
		if math.IsNaN(*elevationM) || *elevationM < MinElevationM || *elevationM > MaxElevationM {
			return nil, ErrBadElevation
		}
	} else {
		e, err := c.elevation(ctx, lat, lon)
		if err != nil {
			return nil, err
		}
		elevationM = &e
		source = "model"
	}
	// Ten metres is finer than the temperature adjustment can tell apart.
	pointM := math.Round(*elevationM/10) * 10
	key := fmt.Sprintf("%.3f,%.3f@%.0f", lat, lon, pointM)
	if f, ok := c.points.Get(key); ok {
		cp := *f
		cp.ElevationSource = source
		return &cp, nil
	}

	q := url.Values{}
	q.Set("latitude", fmt.Sprintf("%.4f", lat))
	q.Set("longitude", fmt.Sprintf("%.4f", lon))
	q.Set("elevation", fmt.Sprintf("%.0f", pointM))
	q.Set("hourly", "temperature_2m,snowfall,rain,showers,weather_code,cloud_cover,wind_speed_10m,wind_gusts_10m,wind_direction_10m,freezing_level_height")
	q.Set("past_hours", fmt.Sprint(pastHours))
	q.Set("forecast_hours", fmt.Sprint(nextHours))
	// Metric throughout, converted here, except wind: asking for inches also
	// turns the freezing level into feet, which is easy to convert twice.
	q.Set("wind_speed_unit", "mph")
	q.Set("timezone", "auto")
	q.Set("models", Model)

	var locs []location
	if err := c.get(ctx, "/forecast", q, &locs); err != nil {
		return nil, err
	}
	if len(locs) != 1 {
		return nil, fmt.Errorf("%w: %d locations back for 1 asked", ErrUpstream, len(locs))
	}
	f := summarisePoint(locs[0])
	f.Model = Model
	f.Attribution = Attribution
	f.Latitude = lat
	f.Longitude = lon
	f.ElevationFt = math.Round(pointM * geo.FeetPerMeter)
	f.ElevationSource = source
	c.points.Set(key, f)
	return f, nil
}

// summarisePoint splits the hourly series at the current hour: the series
// starts pastHours before it and runs nextHours from it, so the split is
// nextHours from the end. Missing values (null) are skipped.
func summarisePoint(loc location) *PointForecast {
	h := loc.Hourly
	now := max(len(h.Time)-nextHours, 0)
	// The hours from a to b relative to now, as far as the series has them.
	span := func(vs []*float64, a, b int) []*float64 {
		lo, hi := min(max(now+a, 0), len(vs)), min(max(now+b, 0), len(vs))
		return vs[lo:hi]
	}
	toF := func(v *float64) *float64 {
		if v == nil {
			return nil
		}
		return ptr(math.Round(geo.CToF(*v)))
	}
	period := func(a, b int) Period {
		cut := func(vs []*float64) []*float64 { return span(vs, a, b) }
		n := b - a
		p := Period{
			FromHour: a,
			ToHour:   b,
			// Snowfall in cm; rain and showers in mm.
			SnowIn:      geo.Round1(sum(cut(h.Snowfall), n) / 2.54),
			RainIn:      math.Round((sum(cut(h.Rain), n)+sum(cut(h.Showers), n))/25.4*100) / 100,
			HighF:       toF(maxOf(cut(h.Temperature2m), n)),
			LowF:        toF(minOf(cut(h.Temperature2m), n)),
			GustMaxMph:  roundPtr(maxOf(cut(h.WindGusts10m), n)),
			WindFromDeg: meanDirection(cut(h.WindDirection10m), cut(h.WindSpeed10m), n),
		}
		if v := maxOf(cut(h.FreezingLevelHeight), n); v != nil {
			p.FreezingLevelFt = ptr(math.Round(*v * geo.FeetPerMeter))
		}
		p.Sky = skyOf(cut(h.WeatherCode), cut(h.CloudCover), p.SnowIn, p.RainIn)
		return p
	}
	f := &PointForecast{
		Timezone: loc.Timezone,
		TempNowF: toF(firstOf(span(h.Temperature2m, 0, nextHours))),
		Hourly:   hourlyOf(loc, now-pastHours, now+nextHours),
	}
	for a := -pastHours; a < nextHours; a += 24 {
		f.Periods = append(f.Periods, period(a, a+24))
	}
	if now < len(h.Time) {
		f.ValidFrom = h.Time[now]
	}
	return f
}

// skyOf picks the icon for the first 24 hours of a series: thunder if the model has
// any, then what falls (snow, rain, or both), then fog if it lingers (six
// hours or more), then how cloudy it is on average.
func skyOf(codes, cloud []*float64, snowIn, rainIn float64) Sky {
	fogHours := 0
	for i, c := range codes {
		if i >= 24 || c == nil {
			continue
		}
		switch {
		case *c >= 95:
			return SkyThunder
		case *c == 45 || *c == 48:
			fogHours++
		}
	}
	snow, rain := snowIn >= 0.1, rainIn >= 0.02
	switch {
	case snow && rain:
		return SkyMixed
	case snow:
		return SkySnow
	case rain:
		return SkyRain
	case fogHours >= 6:
		return SkyFog
	}
	var total float64
	n := 0
	for i, c := range cloud {
		if i >= 24 || c == nil {
			continue
		}
		total += *c
		n++
	}
	switch {
	case n == 0:
		return SkyCloudy
	case total/float64(n) < 25:
		return SkyClear
	case total/float64(n) < 70:
		return SkyPartly
	default:
		return SkyCloudy
	}
}

// meanDirection is where the wind mostly blows from over the first n hours:
// the average of its directions, each weighted by its speed.
func meanDirection(dirs, speeds []*float64, n int) *float64 {
	var x, y float64
	for i := 0; i < n && i < len(dirs) && i < len(speeds); i++ {
		if dirs[i] == nil || speeds[i] == nil {
			continue
		}
		r := *dirs[i] * math.Pi / 180
		x += *speeds[i] * math.Sin(r)
		y += *speeds[i] * math.Cos(r)
	}
	if x == 0 && y == 0 {
		return nil
	}
	deg := math.Mod(math.Atan2(x, y)*180/math.Pi+360, 360)
	return ptr(math.Round(deg))
}

// elevation is Open-Meteo's own terrain elevation at a point, in metres,
// for when the caller has none.
func (c *Client) elevation(ctx context.Context, lat, lon float64) (float64, error) {
	q := url.Values{}
	q.Set("latitude", fmt.Sprintf("%.4f", lat))
	q.Set("longitude", fmt.Sprintf("%.4f", lon))
	var resp struct {
		Elevation []float64 `json:"elevation"`
	}
	if err := c.get(ctx, "/elevation", q, &resp); err != nil {
		return 0, err
	}
	if len(resp.Elevation) != 1 || math.IsNaN(resp.Elevation[0]) {
		return 0, fmt.Errorf("%w: no elevation", ErrUpstream)
	}
	return math.Max(MinElevationM, math.Min(MaxElevationM, resp.Elevation[0])), nil
}

// location is Open-Meteo's answer for one place. Values are metric (°C, cm
// of snow, mm of rain, %, m) except wind, asked for in mph.
type location struct {
	Elevation        *float64 `json:"elevation"`
	Timezone         string   `json:"timezone"`
	UTCOffsetSeconds int      `json:"utc_offset_seconds"`
	Hourly           struct {
		Time                []string   `json:"time"`
		Temperature2m       []*float64 `json:"temperature_2m"`
		Snowfall            []*float64 `json:"snowfall"`
		Rain                []*float64 `json:"rain"`
		Showers             []*float64 `json:"showers"`
		WeatherCode         []*float64 `json:"weather_code"`
		CloudCover          []*float64 `json:"cloud_cover"`
		WindSpeed10m        []*float64 `json:"wind_speed_10m"`
		WindGusts10m        []*float64 `json:"wind_gusts_10m"`
		WindDirection10m    []*float64 `json:"wind_direction_10m"`
		FreezingLevelHeight []*float64 `json:"freezing_level_height"`
	} `json:"hourly"`
}

// get reads one Open-Meteo endpoint into out, trying a second time if the
// first attempt can't connect or times out. Open-Meteo answers several
// locations as an array and one as an object; a slice out takes either.
func (c *Client) get(ctx context.Context, path string, q url.Values, out any) error {
	return c.getAt(ctx, c.BaseURL, path, q, out)
}

// getAt is get against another of Open-Meteo's hosts (its place search).
func (c *Client) getAt(ctx context.Context, base, path string, q url.Values, out any) error {
	var body []byte
	var err error
	for attempt := 0; attempt < 2; attempt++ {
		body, err = c.once(ctx, base, path, q)
		if err == nil || ctx.Err() != nil || !errors.Is(err, errTransport) {
			break
		}
	}
	if err != nil {
		return err
	}
	body = bytes.TrimSpace(body)
	if locs, ok := out.(*[]location); ok && len(body) > 0 && body[0] == '{' {
		var one location
		if err := json.Unmarshal(body, &one); err != nil {
			return fmt.Errorf("%w: %v", ErrUpstream, err)
		}
		*locs = []location{one}
		return nil
	}
	if err := json.Unmarshal(body, out); err != nil {
		return fmt.Errorf("%w: %v", ErrUpstream, err)
	}
	return nil
}

var errTransport = errors.New("no answer")

func (c *Client) once(ctx context.Context, base, path string, q url.Values) ([]byte, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, strings.TrimRight(base, "/")+path+"?"+q.Encode(), nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", c.userAgent)
	resp, err := c.httpClient.Do(req)
	if errors.Is(err, upstream.ErrOverBudget) {
		return nil, fmt.Errorf("%w: %w", ErrUpstream, err) // not retried
	}
	if err != nil {
		return nil, fmt.Errorf("%w: %w: %v", ErrUpstream, errTransport, err)
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(io.LimitReader(resp.Body, 8<<20))
	if err != nil {
		return nil, fmt.Errorf("%w: %w: %v", ErrUpstream, errTransport, err)
	}
	if resp.StatusCode != http.StatusOK {
		var e struct {
			Reason string `json:"reason"`
		}
		_ = json.Unmarshal(body, &e)
		return nil, fmt.Errorf("%w: status %d %s", ErrUpstream, resp.StatusCode, e.Reason)
	}
	return body, nil
}

func ptr(v float64) *float64 { return &v }

func roundPtr(v *float64) *float64 {
	if v == nil {
		return nil
	}
	return ptr(math.Round(*v))
}

func firstOf(vs []*float64) *float64 {
	for _, v := range vs {
		if v != nil {
			return v
		}
	}
	return nil
}

func sum(vs []*float64, n int) float64 {
	var total float64
	for i, v := range vs {
		if i >= n {
			break
		}
		if v != nil {
			total += *v
		}
	}
	return total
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

func minOf(vs []*float64, n int) *float64 {
	var best *float64
	for i, v := range vs {
		if i >= n {
			break
		}
		if v != nil && (best == nil || *v < *best) {
			best = v
		}
	}
	return best
}
