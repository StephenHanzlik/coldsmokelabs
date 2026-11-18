package openmeteo

import (
	"context"
	"fmt"
	"testing"
	"time"
)

// dayLocation is 19 days of hours from 2026-11-14 (three past days before
// 2026-11-17, then 16): 1 cm of snow an hour before 2026-11-17 and 0.5 cm
// on it, a 50 mph wind at 05:00 (before touring hours) and 30 at noon, and a
// freezing level that peaks at 3,000 m at 14:00.
func dayLocation() location {
	var loc location
	loc.Timezone = "America/Denver"
	loc.UTCOffsetSeconds = -7 * 3600
	start := time.Date(2026, 11, 14, 0, 0, 0, 0, time.UTC)
	f := func(v float64) *float64 { return &v }
	for i := 0; i < 19*24; i++ {
		t := start.Add(time.Duration(i) * time.Hour)
		loc.Hourly.Time = append(loc.Hourly.Time, t.Format("2006-01-02T15:04"))
		day := t.Format("2006-01-02")
		snow := 0.0
		switch {
		case day < "2026-11-17":
			snow = 1
		case day == "2026-11-17":
			snow = 0.5
		}
		wind := 10.0
		if day == "2026-11-17" && t.Hour() == 5 {
			wind = 50
		}
		if day == "2026-11-17" && t.Hour() == 12 {
			wind = 30
		}
		fl := 2000.0
		if day == "2026-11-17" && t.Hour() == 14 {
			fl = 3000
		}
		loc.Hourly.Temperature2m = append(loc.Hourly.Temperature2m, f(-10+float64(t.Hour())/2))
		loc.Hourly.Snowfall = append(loc.Hourly.Snowfall, f(snow))
		loc.Hourly.Rain = append(loc.Hourly.Rain, f(0))
		loc.Hourly.Showers = append(loc.Hourly.Showers, f(0))
		loc.Hourly.WeatherCode = append(loc.Hourly.WeatherCode, f(73))
		loc.Hourly.CloudCover = append(loc.Hourly.CloudCover, f(90))
		loc.Hourly.WindSpeed10m = append(loc.Hourly.WindSpeed10m, f(wind))
		loc.Hourly.WindGusts10m = append(loc.Hourly.WindGusts10m, f(wind+10))
		loc.Hourly.WindDirection10m = append(loc.Hourly.WindDirection10m, f(270))
		loc.Hourly.FreezingLevelHeight = append(loc.Hourly.FreezingLevelHeight, f(fl))
	}
	return loc
}

func TestSummariseDay(t *testing.T) {
	// 10:00 in Denver on 2026-11-17.
	now := time.Date(2026, 11, 17, 17, 0, 0, 0, time.UTC)
	locs := []location{dayLocation(), dayLocation()}

	f := summariseDay(locs, "", now)
	if f.Status != DayReady || f.Date != "2026-11-17" || len(f.Spots) != 2 {
		t.Fatalf("got %+v", f)
	}
	s := f.Spots[0]
	got := fmt.Sprintf("snow %.1f before %.1f wind %.0f gust %.0f from %.0f fl %.0f hi %.0f lo %.0f sky %s",
		s.SnowIn, s.SnowBefore72hIn, *s.WindMph, *s.GustMph, *s.WindFromDeg, *s.FreezingLevelFt, *s.HighF, *s.LowF, s.Sky)
	// 12 cm on the day, 72 cm before; noon's 30 mph, not 05:00's 50; 3,000 m is 9,843 ft;
	// -10 to 1.5 °C is 14 to 35 °F.
	want := "snow 4.7 before 28.3 wind 30 gust 40 from 270 fl 9843 hi 35 lo 14 sky snow"
	if got != want {
		t.Fatalf("got  %s\nwant %s", got, want)
	}

	// Every hour from 72 before the day's midnight to 72 after: 11-14 to 11-19.
	if hr := s.Hourly; len(hr.Time) != 144 || hr.Time[0] != "2026-11-14T00:00" || hr.Time[72] != "2026-11-17T00:00" ||
		hr.SnowIn[0] != 0.39 || hr.SnowIn[72] != 0.2 || hr.SnowIn[96] != 0 || *hr.WindMph[77] != 50 {
		t.Fatalf("hourly: %d from %q, snow %v %v %v", len(hr.Time), hr.Time[0], hr.SnowIn[0], hr.SnowIn[72], hr.SnowIn[96])
	}

	if f := summariseDay(locs, "2026-11-20", now); f.Status != DayReady || f.Spots[0].SnowBefore72hIn != 4.7 {
		// The 72 hours before 11-20 are 11-17 (12 cm) and two clear days.
		t.Fatalf("a later day: %+v", f.Spots)
	}
	// Two days before the end of the forecast: the hours stop where it does.
	if f := summariseDay(locs, "2026-12-01", now); f.Status != DayReady || len(f.Spots[0].Hourly.Time) != 120 {
		t.Fatalf("near the end: %d hours", len(f.Spots[0].Hourly.Time))
	}
	if f := summariseDay(locs, "2026-11-16", now); f.Status != DayHasPast {
		t.Fatalf("yesterday: %+v", f)
	}
	if f := summariseDay(locs, "2026-12-10", now); f.Status != DayTooFar || f.AvailableFrom != "2026-11-25" {
		t.Fatalf("past the forecast: %+v", f)
	}
}

// A day weeks out, or long gone, is answered without asking Open-Meteo.
func TestDayTooFarAsksNothing(t *testing.T) {
	c, f := newTest(t)
	date := time.Now().UTC().AddDate(0, 0, 40).Format("2006-01-02")
	d, err := c.Day(context.Background(), []Spot{{Lat: 38.87, Lon: -107.02, ElevationM: 2850}}, date)
	if err != nil {
		t.Fatal(err)
	}
	if d.Status != DayTooFar || d.AvailableFrom == "" || f.forecasts.Load() != 0 {
		t.Fatalf("got %+v after %d requests", d, f.forecasts.Load())
	}
	if d, err := c.Day(context.Background(), []Spot{{Lat: 38.87, Lon: -107.02, ElevationM: 2850}}, "2020-01-01"); err != nil || d.Status != DayHasPast || f.forecasts.Load() != 0 {
		t.Fatalf("a past day: %+v, %v", d, err)
	}
	if _, err := c.Day(context.Background(), []Spot{{Lat: 38.87, Lon: -107.02, ElevationM: 9000}}, ""); err != ErrBadElevation {
		t.Fatalf("out of range: %v", err)
	}
}
