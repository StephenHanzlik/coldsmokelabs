package snotel

import (
	"context"
	"fmt"
	"time"

	"coldsmokelabs/internal/cache"
	"coldsmokelabs/internal/db"
	"coldsmokelabs/internal/geo"
)

// How far back Stored reads hourly rows: the latest reading and one about
// a day before it, for stations a few hours behind.
const storedWindow = 51 * time.Hour

// Stored serves the SNOTEL layer from our own copy, which Syncer keeps, so
// a map view never waits on AWDB. Until the first sync has saved any
// stations it falls back to the live proxy, if it has one.
type Stored struct {
	q        db.Querier
	live     *Client
	stations *cache.TTL[string, []stationMeta]
	readings *cache.TTL[string, Reading]
	now      func() time.Time
}

func NewStored(q db.Querier, live *Client) *Stored {
	return &Stored{
		q:        q,
		live:     live,
		stations: cache.NewTTL[string, []stationMeta](10*time.Minute, 2),
		readings: cache.NewTTL[string, Reading](10*time.Minute, 5_000),
		now:      time.Now,
	}
}

func (s *Stored) allStations(ctx context.Context) ([]stationMeta, error) {
	const key = "SNTL"
	if st, ok := s.stations.Get(key); ok {
		return st, nil
	}
	rows, err := s.q.ListActiveSnotelStations(ctx)
	if err != nil {
		return nil, err
	}
	st := make([]stationMeta, len(rows))
	for i, r := range rows {
		st[i] = metaFromRow(r)
	}
	// An empty list isn't cached, so the first sync shows up at once.
	if len(st) > 0 {
		s.stations.Set(key, st)
	}
	return st, nil
}

func (s *Stored) Stations(ctx context.Context, b geo.BBox) (*Result, error) {
	all, err := s.allStations(ctx)
	if err != nil {
		return nil, fmt.Errorf("snotel stations from the database: %w", err)
	}
	if len(all) == 0 && s.live != nil {
		return s.live.Stations(ctx, b)
	}
	in := inView(all, b)

	readings := map[string]Reading{}
	var missing []string
	for _, st := range in {
		if r, ok := s.readings.Get(st.StationTriplet); ok {
			readings[st.StationTriplet] = r
		} else {
			missing = append(missing, st.StationTriplet)
		}
	}
	if len(missing) > 0 {
		rows, err := s.q.ListSnotelReadingsSince(ctx, db.ListSnotelReadingsSinceParams{
			Triplets: missing,
			Since:    ts(s.now().Add(-storedWindow)),
		})
		if err != nil {
			return nil, fmt.Errorf("snotel readings from the database: %w", err)
		}
		samples := map[string]map[string][]sample{}
		for _, r := range rows {
			byElement := samples[r.Triplet]
			if byElement == nil {
				byElement = map[string][]sample{}
				samples[r.Triplet] = byElement
			}
			// Rows come oldest first, so each element's samples do too.
			add := func(code string, v *float64) {
				if v != nil {
					byElement[code] = append(byElement[code], sample{r.ObservedAt.Time, *v})
				}
			}
			add(elemSWE, r.SweIn)
			add(elemDepth, r.SnowDepthIn)
			add(elemTemp, r.AirTempF)
		}
		for _, t := range missing {
			r := readingFromSamples(samples[t])
			readings[t] = r
			s.readings.Set(t, r)
		}
	}
	return buildResult(in, readings, false), nil
}
