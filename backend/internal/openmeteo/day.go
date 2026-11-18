package openmeteo

import (
	"context"
	"fmt"
	"math"
	"net/url"
	"strings"
	"time"

	"coldsmokelabs/internal/geo"
)

// Day answers the forecast for one day at a few spots, such as a planned
// route's trailhead, mid-route, and summit: the day's high and low, its snow
// and rain, the snow and rain in the 72 hours before it, the wind and
// freezing level through the touring hours, and every hour from 72 before
// the day starts to 72 after, for the forecast chart. One request asks for every spot,
// each adjusted to its own elevation, and answers are cached like Point's.

const (
	// Open-Meteo forecasts this many days, today included.
	forecastDays = 16
	// Days before today in the answer, for the 72 hours before a trip today.
	pastDays = 3
	// Touring hours, local time, for the wind and the freezing level: 06:00
	// up to (not including) 18:00.
	dayStartHour = 6
	dayEndHour   = 18
)

// Statuses for a day.
const (
	DayReady   = "ready"
	DayTooFar  = "too_far"
	DayHasPast = "past"
)

// Spot is one place to forecast, at its own elevation in metres.
type Spot struct {
	Lat, Lon, ElevationM float64
}

// DaySummary is one spot's day.
type DaySummary struct {
	Sky   Sky      `json:"sky"`
	HighF *float64 `json:"high_f"`
	LowF  *float64 `json:"low_f"`
	// On the day itself, midnight to midnight.
	SnowIn float64 `json:"snow_in"`
	RainIn float64 `json:"rain_in"`
	// The 72 hours before the day starts.
	SnowBefore72hIn float64 `json:"snow_before_72h_in"`
	RainBefore72hIn float64 `json:"rain_before_72h_in"`
	// Touring hours: the strongest wind and gust, and where it mostly blows from.
	WindMph     *float64 `json:"wind_mph"`
	GustMph     *float64 `json:"gust_mph"`
	WindFromDeg *float64 `json:"wind_from_deg"`
	// The highest freezing level in the touring hours. The model's own
	// figure, the same at any elevation of one place.
	FreezingLevelFt *float64 `json:"freezing_level_ft"`
	// From 72 hours before the day's midnight to 72 hours after it, as far
	// as the forecast reaches.
	Hourly Hourly `json:"hourly"`
}

type DayForecast struct {
	Model       string `json:"model"`
	Attribution string `json:"attribution"`
	Timezone    string `json:"timezone"`
	// The day forecast, local to the spots: the one asked for, or today.
	Date string `json:"date"`
	// DayReady with Spots filled in; DayTooFar when the day is beyond the
	// forecast, with AvailableFrom the first day it will be in it; DayHasPast
	// for a day already gone.
	Status        string `json:"status"`
	AvailableFrom string `json:"available_from,omitempty"`
	// One per spot asked for, in order; empty unless Status is DayReady.
	Spots []DaySummary `json:"spots"`
}

const dateLayout = "2006-01-02"

// Day forecasts date ("2006-01-02", local to the spots; "" for today) at
// each spot. A day too far out is answered without asking Open-Meteo.
func (c *Client) Day(ctx context.Context, spots []Spot, date string) (*DayForecast, error) {
	if len(spots) == 0 {
		return nil, fmt.Errorf("no spots to forecast")
	}
	for _, s := range spots {
		if math.IsNaN(s.ElevationM) || s.ElevationM < MinElevationM || s.ElevationM > MaxElevationM {
			return nil, ErrBadElevation
		}
	}
	base := DayForecast{Model: Model, Attribution: Attribution, Date: date, Spots: []DaySummary{}}
	if date != "" {
		day, err := time.Parse(dateLayout, date)
		if err != nil {
			return nil, fmt.Errorf("date must be YYYY-MM-DD")
		}
		// A day of slack either way for the spots' time zone; the answer
		// below settles the days in between.
		now := time.Now().UTC()
		if day.After(now.AddDate(0, 0, forecastDays)) {
			base.Status = DayTooFar
			base.AvailableFrom = day.AddDate(0, 0, -(forecastDays - 1)).Format(dateLayout)
			return &base, nil
		}
		if day.Before(now.AddDate(0, 0, -2)) {
			base.Status = DayHasPast
			return &base, nil
		}
	}

	keyParts := make([]string, len(spots))
	lats := make([]string, len(spots))
	lons := make([]string, len(spots))
	eles := make([]string, len(spots))
	for i, s := range spots {
		lats[i] = fmt.Sprintf("%.4f", s.Lat)
		lons[i] = fmt.Sprintf("%.4f", s.Lon)
		eles[i] = fmt.Sprintf("%.0f", math.Round(s.ElevationM/10)*10)
		keyParts[i] = lats[i] + "," + lons[i] + "@" + eles[i]
	}
	// Today's answer moves with the hour, so "" isn't cached as a date of its own.
	key := "day:" + strings.Join(keyParts, ";") + ":" + date + ":" + time.Now().UTC().Format("2006-01-02T15")
	if f, ok := c.days.Get(key); ok {
		return f, nil
	}

	q := url.Values{}
	q.Set("latitude", strings.Join(lats, ","))
	q.Set("longitude", strings.Join(lons, ","))
	q.Set("elevation", strings.Join(eles, ","))
	q.Set("hourly", "temperature_2m,snowfall,rain,showers,weather_code,cloud_cover,wind_speed_10m,wind_gusts_10m,wind_direction_10m,freezing_level_height")
	q.Set("past_days", fmt.Sprint(pastDays))
	q.Set("forecast_days", fmt.Sprint(forecastDays))
	q.Set("wind_speed_unit", "mph")
	q.Set("timezone", "auto")
	q.Set("models", Model)

	var locs []location
	if err := c.get(ctx, "/forecast", q, &locs); err != nil {
		return nil, err
	}
	if len(locs) != len(spots) {
		return nil, fmt.Errorf("%w: %d spots back for %d asked", ErrUpstream, len(locs), len(spots))
	}
	f := summariseDay(locs, date, time.Now())
	c.days.Set(key, f)
	return f, nil
}

// summariseDay picks the day out of each spot's hourly series. now sets
// today, in the spots' own time zone (the first spot's offset).
func summariseDay(locs []location, date string, now time.Time) *DayForecast {
	f := &DayForecast{Model: Model, Attribution: Attribution, Timezone: locs[0].Timezone, Spots: []DaySummary{}}
	today := now.In(time.FixedZone("", locs[0].UTCOffsetSeconds)).Format(dateLayout)
	if date == "" {
		date = today
	}
	f.Date = date
	if date < today {
		f.Status = DayHasPast
		return f
	}

	times := locs[0].Hourly.Time
	start := -1
	for i, t := range times {
		if strings.HasPrefix(t, date) {
			start = i
			break
		}
	}
	if start < 0 {
		f.Status = DayTooFar
		if day, err := time.Parse(dateLayout, date); err == nil {
			f.AvailableFrom = day.AddDate(0, 0, -(forecastDays - 1)).Format(dateLayout)
		}
		return f
	}
	end := start
	for end < len(times) && strings.HasPrefix(times[end], date) {
		end++
	}
	// Touring hours within the day, by the clock in each time string.
	tourStart, tourEnd := start, start
	for i := start; i < end; i++ {
		h := hourOf(times[i])
		if h < dayStartHour {
			tourStart = i + 1
		}
		if h < dayEndHour {
			tourEnd = i + 1
		}
	}
	before := max(0, start-72)

	f.Status = DayReady
	for _, loc := range locs {
		h := loc.Hourly
		hourly := hourlyOf(loc, start-72, start+72)
		day := func(vs []*float64) []*float64 { return window(vs, start, end) }
		tour := func(vs []*float64) []*float64 { return window(vs, tourStart, tourEnd) }
		prior := func(vs []*float64) []*float64 { return window(vs, before, start) }
		toF := func(v *float64) *float64 {
			if v == nil {
				return nil
			}
			return ptr(math.Round(geo.CToF(*v)))
		}
		s := DaySummary{
			HighF:           toF(maxOf(day(h.Temperature2m), 24)),
			LowF:            toF(minOf(day(h.Temperature2m), 24)),
			SnowIn:          geo.Round1(sum(day(h.Snowfall), 24) / 2.54),
			RainIn:          math.Round((sum(day(h.Rain), 24)+sum(day(h.Showers), 24))/25.4*100) / 100,
			SnowBefore72hIn: geo.Round1(sum(prior(h.Snowfall), 72) / 2.54),
			RainBefore72hIn: math.Round((sum(prior(h.Rain), 72)+sum(prior(h.Showers), 72))/25.4*100) / 100,
			WindMph:         roundPtr(maxOf(tour(h.WindSpeed10m), 24)),
			GustMph:         roundPtr(maxOf(tour(h.WindGusts10m), 24)),
			WindFromDeg:     meanDirection(tour(h.WindDirection10m), tour(h.WindSpeed10m), 24),
			Hourly:          hourly,
		}
		if v := maxOf(tour(h.FreezingLevelHeight), 24); v != nil {
			s.FreezingLevelFt = ptr(math.Round(*v * geo.FeetPerMeter))
		}
		s.Sky = skyOf(day(h.WeatherCode), day(h.CloudCover), s.SnowIn, s.RainIn)
		f.Spots = append(f.Spots, s)
	}
	return f
}

// window is vs[from:to], cut to what vs has.
func window(vs []*float64, from, to int) []*float64 {
	if from >= len(vs) {
		return nil
	}
	return vs[from:min(to, len(vs))]
}

// hourOf reads the hour from a local time string, "2026-11-21T06:00".
func hourOf(t string) int {
	i := strings.IndexByte(t, 'T')
	if i < 0 || len(t) < i+3 {
		return 0
	}
	var h int
	_, _ = fmt.Sscanf(t[i+1:i+3], "%d", &h)
	return h
}
