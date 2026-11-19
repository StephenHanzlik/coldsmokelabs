// Package roadweather reads road weather stations (RWIS) from state DOT
// open data feeds. DOTs put these stations on mountain passes, so they're
// often the only live temperature and wind readings near a trailhead.
//
// Each state publishes its own way, so each is a Provider. Only feeds that
// need no key are on by default: Caltrans's CWWP2 (California) is the first.
// Other western DOTs (CDOT, UDOT, WSDOT, ITD) publish RWIS behind free
// registration keys; they'd be Providers configured from the environment.
package roadweather

import (
	"context"
	"errors"
	"fmt"
	"sort"
	"sync"
	"time"

	"coldsmokelabs/internal/cache"
	"coldsmokelabs/internal/geo"
	"coldsmokelabs/internal/upstream"
)

// Station is one road weather station's latest reading. Values a station
// doesn't report, or reports as an error code, are null.
type Station struct {
	ID                  string    `json:"id"`
	Source              string    `json:"source"`
	State               string    `json:"state"`
	Name                string    `json:"name"`
	Route               string    `json:"route"`
	ElevationFt         *float64  `json:"elevation_ft"`
	Lat                 float64   `json:"lat"`
	Lon                 float64   `json:"lon"`
	ObservedAt          time.Time `json:"observed_at"`
	AirTempF            *float64  `json:"air_temp_f"`
	SurfaceTempF        *float64  `json:"surface_temp_f"`
	WindAvgMph          *float64  `json:"wind_avg_mph"`
	WindGustMph         *float64  `json:"wind_gust_mph"`
	WindDirDeg          *float64  `json:"wind_dir_deg"`
	RelativeHumidityPct *float64  `json:"relative_humidity_pct"`
}

// Provider is one state's feed.
type Provider interface {
	// Name is the feed as the map credits it, e.g. "Caltrans".
	Name() string
	State() string
	// URL is the feed's public documentation.
	URL() string
	Stations(ctx context.Context) ([]Station, error)
}

// SourceStatus says how each feed answered, so the map can say which
// states are missing rather than look empty.
type SourceStatus struct {
	Name  string `json:"name"`
	State string `json:"state"`
	URL   string `json:"url"`
	OK    bool   `json:"ok"`
	Count int    `json:"count"`
}

type Result struct {
	Stations []Station      `json:"stations"`
	Sources  []SourceStatus `json:"sources"`
}

// Readings older than this are dropped: a station that hasn't reported for
// a week is out of service, whatever its feed says.
const maxAge = 7 * 24 * time.Hour

var ErrUpstream = errors.New("road weather feeds failed")

type Service struct {
	providers []Provider
	cache     *cache.TTL[string, []Station]
	now       func() time.Time
}

func NewService(providers ...Provider) *Service {
	return &Service{providers: providers, cache: cache.NewTTL[string, []Station](10*time.Minute, 64), now: time.Now}
}

// Stations returns the stations inside b from every feed. A feed that fails
// serves its last good answer if there is one; if every feed fails with
// nothing to fall back on, it's an error.
func (s *Service) Stations(ctx context.Context, b geo.BBox) (*Result, error) {
	type answer struct {
		stations []Station
		ok       bool
		err      error
	}
	answers := make([]answer, len(s.providers))
	var wg sync.WaitGroup
	for i, p := range s.providers {
		wg.Add(1)
		go func() {
			defer wg.Done()
			key := p.Name()
			if st, ok := s.cache.Get(key); ok {
				answers[i] = answer{stations: st, ok: true}
				return
			}
			st, err := p.Stations(ctx)
			if err != nil {
				// Over budget answers 503, not an older copy.
				if old, ok := s.cache.Stale(key); ok && !errors.Is(err, upstream.ErrOverBudget) {
					answers[i] = answer{stations: old, ok: true}
				} else {
					answers[i] = answer{err: err}
				}
				return
			}
			s.cache.Set(key, st)
			answers[i] = answer{stations: st, ok: true}
		}()
	}
	wg.Wait()

	res := &Result{Stations: []Station{}, Sources: []SourceStatus{}}
	anyOK := false
	cutoff := s.now().Add(-maxAge)
	for i, p := range s.providers {
		status := SourceStatus{Name: p.Name(), State: p.State(), URL: p.URL(), OK: answers[i].ok}
		anyOK = anyOK || status.OK
		for _, st := range answers[i].stations {
			if st.ObservedAt.Before(cutoff) || !b.Contains(st.Lat, st.Lon) {
				continue
			}
			res.Stations = append(res.Stations, st)
			status.Count++
		}
		res.Sources = append(res.Sources, status)
	}
	if !anyOK && len(s.providers) > 0 {
		for _, a := range answers {
			if errors.Is(a.err, upstream.ErrOverBudget) {
				return nil, fmt.Errorf("%w: %w", ErrUpstream, a.err)
			}
		}
		return nil, ErrUpstream
	}
	sort.Slice(res.Stations, func(i, j int) bool { return res.Stations[i].ID < res.Stations[j].ID })
	return res, nil
}
