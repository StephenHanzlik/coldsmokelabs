// Package openmeteo reads model forecasts from Open-Meteo (open-meteo.com:
// free for non-commercial use, no key). Open-Meteo blends the best models
// for each place (HRRR and NBM in the US, ECMWF, GFS) and adjusts each
// forecast to an elevation, which matters in the mountains: a ridge and the
// valley under it get different temperatures, and so rain or snow, from the
// same model cell. The adjustment is for temperature; precipitation totals
// stay the model cell's, so big storms read light on summits.
//
// Point answers a clicked point as a stack of elevation bands, ridge to
// valley around the ground there: the point's own elevation (the caller's,
// from the same terrain tiles the maps use, or Open-Meteo's elevation
// lookup), and two bands 1,500 and 3,000 ft above and below it, each
// summarised over the next 24 and 72 hours. One request asks for every band.
// Answers are cached, since the free tier counts each band against a daily
// limit.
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
	"sort"
	"strings"
	"time"

	"coldsmokelabs/internal/cache"
	"coldsmokelabs/internal/geo"
)

const (
	DefaultBaseURL = "https://api.open-meteo.com/v1"
	// Attribution Open-Meteo asks for (CC BY 4.0 data).
	Attribution = "Weather data by Open-Meteo.com (CC BY 4.0)"
	// The model choice: Open-Meteo's own blend of the best models for each place.
	Model = "best_match"
	// Hours each band summarises.
	hours = 72
)

// Elevations a caller can ask for, in metres: below the Dead Sea to above
// Denali, which catches feet passed as metres in most mountain ranges.
const (
	MinElevationM = -450
	MaxElevationM = 6200
)

// The other bands, in feet from the point, rounded to the nearest 500 ft so
// they read as round numbers.
var bandOffsetsFt = []float64{3000, 1500, -1500, -3000}

var (
	ErrUpstream     = errors.New("open-meteo request failed")
	ErrBadElevation = fmt.Errorf("elevation must be %d to %d m", MinElevationM, MaxElevationM)
)

type Client struct {
	BaseURL    string
	httpClient *http.Client
	userAgent  string
	points     *cache.TTL[string, *PointForecast]
	days       *cache.TTL[string, *DayForecast]
}

func NewClient(userAgent string) *Client {
	return &Client{
		BaseURL: DefaultBaseURL,
		// Short, with one retry: Open-Meteo sometimes leaves a connection
		// hanging, and the next attempt answers at once.
		httpClient: &http.Client{Timeout: 8 * time.Second},
		userAgent:  userAgent,
		points:     cache.NewTTL[string, *PointForecast](30*time.Minute, 2_000),
		days:       cache.NewTTL[string, *DayForecast](30*time.Minute, 1_000),
	}
}

// Sky is one band's weather over the next 24 hours, for its icon: the
// most notable of what the model has there.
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

// Band is one elevation's next 24 and 72 hours.
type Band struct {
	ElevationFt float64 `json:"elevation_ft"`
	// The clicked point's own elevation, rather than one around it.
	IsPoint       bool     `json:"is_point"`
	Sky           Sky      `json:"sky"`
	TempNowF      *float64 `json:"temp_now_f"`
	High24hF      *float64 `json:"high_24h_f"`
	Low24hF       *float64 `json:"low_24h_f"`
	Snow24hIn     float64  `json:"snow_24h_in"`
	Snow72hIn     float64  `json:"snow_72h_in"`
	Rain24hIn     float64  `json:"rain_24h_in"`
	Rain72hIn     float64  `json:"rain_72h_in"`
	GustMax24hMph *float64 `json:"gust_max_24h_mph"`
}

// Wind at the point over the next 24 hours.
type Wind struct {
	NowMph        *float64 `json:"now_mph"`
	GustMax24hMph *float64 `json:"gust_max_24h_mph"`
	// Where it mostly blows from, averaged by strength.
	FromDeg *float64 `json:"from_deg"`
}

type PointForecast struct {
	Model       string  `json:"model"`
	Attribution string  `json:"attribution"`
	Latitude    float64 `json:"latitude"`
	Longitude   float64 `json:"longitude"`
	Timezone    string  `json:"timezone"`
	// First hour the bands cover, local time.
	ValidFrom string `json:"valid_from"`
	// The point's elevation, and where it came from: "point" (the caller's,
	// for the ground at the clicked point) or "model" (Open-Meteo's lookup).
	ElevationFt     float64  `json:"elevation_ft"`
	ElevationSource string   `json:"elevation_source"`
	FreezingLevelFt *float64 `json:"freezing_level_ft"`
	Wind            Wind     `json:"wind"`
	// Highest first.
	Bands []Band `json:"bands"`
}

// bandElevations lists the bands' elevations in metres, highest first: the
// point's, and the round-numbered ones around it that are in range and not
// within 300 ft of it.
func bandElevations(pointM float64) []float64 {
	pointFt := pointM * geo.FeetPerMeter
	out := []float64{pointM}
	for _, off := range bandOffsetsFt {
		ft := math.Round((pointFt+off)/500) * 500
		m := ft / geo.FeetPerMeter
		if math.Abs(ft-pointFt) < 300 || m < MinElevationM || m > MaxElevationM || ft < 0 {
			continue
		}
		out = append(out, m)
	}
	sort.Sort(sort.Reverse(sort.Float64Slice(out)))
	return out
}

// Point returns the forecast bands around a point. elevationM, when given,
// is the ground elevation there in metres; nil asks Open-Meteo's elevation
// lookup.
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

	elevations := bandElevations(pointM)
	lats := make([]string, len(elevations))
	lons := make([]string, len(elevations))
	eles := make([]string, len(elevations))
	for i, e := range elevations {
		lats[i] = fmt.Sprintf("%.4f", lat)
		lons[i] = fmt.Sprintf("%.4f", lon)
		eles[i] = fmt.Sprintf("%.0f", e)
	}
	q := url.Values{}
	q.Set("latitude", strings.Join(lats, ","))
	q.Set("longitude", strings.Join(lons, ","))
	q.Set("elevation", strings.Join(eles, ","))
	q.Set("hourly", "temperature_2m,snowfall,rain,showers,weather_code,cloud_cover,wind_speed_10m,wind_gusts_10m,wind_direction_10m,freezing_level_height")
	q.Set("forecast_hours", fmt.Sprint(hours))
	// Metric throughout, converted here, except wind: asking for inches also
	// turns the freezing level into feet, which is easy to convert twice.
	q.Set("wind_speed_unit", "mph")
	q.Set("timezone", "auto")
	q.Set("models", Model)

	var locs []location
	if err := c.get(ctx, "/forecast", q, &locs); err != nil {
		return nil, err
	}
	if len(locs) != len(elevations) {
		return nil, fmt.Errorf("%w: %d bands back for %d asked", ErrUpstream, len(locs), len(elevations))
	}

	f := &PointForecast{
		Model:           Model,
		Attribution:     Attribution,
		Latitude:        lat,
		Longitude:       lon,
		Timezone:        locs[0].Timezone,
		ElevationFt:     math.Round(pointM * geo.FeetPerMeter),
		ElevationSource: source,
		Bands:           make([]Band, len(locs)),
	}
	for i, loc := range locs {
		isPoint := elevations[i] == pointM
		f.Bands[i] = summarise(elevations[i], isPoint, loc)
		if !isPoint {
			continue
		}
		h := loc.Hourly
		if len(h.Time) > 0 {
			f.ValidFrom = h.Time[0]
		}
		if v := firstOf(h.FreezingLevelHeight); v != nil {
			f.FreezingLevelFt = ptr(math.Round(*v * geo.FeetPerMeter))
		}
		f.Wind = Wind{
			NowMph:        roundPtr(firstOf(h.WindSpeed10m)),
			GustMax24hMph: roundPtr(maxOf(h.WindGusts10m, 24)),
			FromDeg:       meanDirection(h.WindDirection10m, h.WindSpeed10m, 24),
		}
	}
	c.points.Set(key, f)
	return f, nil
}

// summarise turns one band's hourly series into its summary. Hours run from
// the current one; missing values (null) are skipped.
func summarise(elevationM float64, isPoint bool, loc location) Band {
	h := loc.Hourly
	b := Band{ElevationFt: math.Round(elevationM * geo.FeetPerMeter), IsPoint: isPoint}
	toF := func(v *float64) *float64 {
		if v == nil {
			return nil
		}
		return ptr(math.Round(geo.CToF(*v)))
	}
	b.TempNowF = toF(firstOf(h.Temperature2m))
	b.High24hF = toF(maxOf(h.Temperature2m, 24))
	b.Low24hF = toF(minOf(h.Temperature2m, 24))
	// Snowfall in cm; rain and showers in mm.
	b.Snow24hIn = geo.Round1(sum(h.Snowfall, 24) / 2.54)
	b.Snow72hIn = geo.Round1(sum(h.Snowfall, hours) / 2.54)
	b.Rain24hIn = math.Round((sum(h.Rain, 24)+sum(h.Showers, 24))/25.4*100) / 100
	b.Rain72hIn = math.Round((sum(h.Rain, hours)+sum(h.Showers, hours))/25.4*100) / 100
	b.GustMax24hMph = roundPtr(maxOf(h.WindGusts10m, 24))
	b.Sky = skyOf(h.WeatherCode, h.CloudCover, b.Snow24hIn, b.Rain24hIn)
	return b
}

// skyOf picks a band's icon for the next 24 hours: thunder if the model has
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

// location is Open-Meteo's answer for one band. Values are metric (°C, cm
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
	var body []byte
	var err error
	for attempt := 0; attempt < 2; attempt++ {
		body, err = c.once(ctx, path, q)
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

func (c *Client) once(ctx context.Context, path string, q url.Values) ([]byte, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, strings.TrimRight(c.BaseURL, "/")+path+"?"+q.Encode(), nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", c.userAgent)
	resp, err := c.httpClient.Do(req)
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
