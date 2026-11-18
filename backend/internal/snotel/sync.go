package snotel

import (
	"context"
	"errors"
	"fmt"
	"log"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"coldsmokelabs/internal/db"
)

// DefaultSyncInterval is how often the sync runs. SNOTEL stations report
// hourly, and AWDB has most of an hour's values within the hour after, so
// asking more often finds nothing new, and less often leaves the map an hour
// behind AWDB's own site.
const DefaultSyncInterval = time.Hour

const (
	// The first run (or one after a long gap) reads this far back.
	syncBackfill = 7 * 24 * time.Hour
	// Later runs reread from a day before the last good run started, for
	// values AWDB fills in late.
	syncOverlap = 24 * time.Hour
	// Readings and runs older than this are deleted.
	syncRetention = 30 * 24 * time.Hour
	// The station list is refreshed once a day.
	stationRefreshEvery = 24 * time.Hour
	// A run still 'running' after this is taken to have died with its process.
	syncStaleAfter = 30 * time.Minute
	// After a failed run, the next try.
	syncRetryAfter = 10 * time.Minute
)

// ErrSyncBusy is returned when another run is already going (another
// backend process on the same database).
var ErrSyncBusy = errors.New("a snotel sync is already running")

// Syncer keeps our copy of SNOTEL (snotel_stations and snotel_readings) from
// AWDB: every active station's hourly values, on an interval.
type Syncer struct {
	client   *Client
	q        db.Querier
	interval time.Duration
	now      func() time.Time
}

func NewSyncer(client *Client, q db.Querier, interval time.Duration) *Syncer {
	if interval <= 0 {
		interval = DefaultSyncInterval
	}
	return &Syncer{client: client, q: q, interval: interval, now: time.Now}
}

// SyncSummary is what a run did.
type SyncSummary struct {
	StationsRefreshed bool
	Stations          int
	Readings          int
	FailedBatches     int
	Batches           int
}

// Run syncs whenever a run is due until ctx ends. When a run is due comes
// from the database, not this process, so a backend that restarts (or a
// container woken from sleep) picks up where the last one left off.
func (s *Syncer) Run(ctx context.Context) {
	log.Printf("snotel sync: on, every %s", s.interval)
	first := true
	for {
		wait := s.untilDue(ctx)
		// Never spin, even when a run is overdue and another process holds it.
		if !first && wait < time.Minute {
			wait = time.Minute
		}
		first = false
		select {
		case <-ctx.Done():
			return
		case <-time.After(wait):
		}
		start := s.now()
		sum, err := s.SyncOnce(ctx)
		switch {
		case errors.Is(err, ErrSyncBusy), ctx.Err() != nil:
		case err != nil:
			log.Printf("snotel sync: failed: %v", err)
		default:
			log.Printf("snotel sync: %d stations (list refreshed: %v), %d hourly rows written, %d of %d batches failed, in %s",
				sum.Stations, sum.StationsRefreshed, sum.Readings, sum.FailedBatches, sum.Batches, s.now().Sub(start).Round(time.Second))
		}
	}
}

// untilDue is how long until the next run: an interval after the last good
// run started, or syncRetryAfter after a failed one finished.
func (s *Syncer) untilDue(ctx context.Context) time.Duration {
	last, err := s.q.LatestSnotelSyncRun(ctx)
	if errors.Is(err, pgx.ErrNoRows) {
		return 0
	}
	if err != nil {
		log.Printf("snotel sync: reading the last run: %v", err)
		return syncRetryAfter
	}
	var due time.Time
	if last.Status == "done" {
		due = last.StartedAt.Time.Add(s.interval)
	} else {
		due = last.FinishedAt.Time.Add(syncRetryAfter)
	}
	return max(due.Sub(s.now()), 0)
}

// SyncOnce runs one sync now, recording it in snotel_sync_runs.
func (s *Syncer) SyncOnce(ctx context.Context) (SyncSummary, error) {
	now := s.now()
	if err := s.q.AbandonStaleSnotelSyncRuns(ctx, db.AbandonStaleSnotelSyncRunsParams{Now: ts(now), Cutoff: ts(now.Add(-syncStaleAfter))}); err != nil {
		return SyncSummary{}, err
	}
	refresh := true
	if r, err := s.q.LatestStationRefresh(ctx); err == nil {
		refresh = now.Sub(r.StartedAt.Time) >= stationRefreshEvery
	} else if !errors.Is(err, pgx.ErrNoRows) {
		return SyncSummary{}, err
	}
	var since time.Time
	if r, err := s.q.LatestSuccessfulSnotelSyncRun(ctx); err == nil {
		since = r.StartedAt.Time.Add(-syncOverlap)
	} else if !errors.Is(err, pgx.ErrNoRows) {
		return SyncSummary{}, err
	}
	if floor := now.Add(-syncBackfill); since.Before(floor) {
		since = floor
	}

	id, err := s.q.StartSnotelSyncRun(ctx, db.StartSnotelSyncRunParams{StartedAt: ts(now), StationsRefreshed: refresh})
	if errors.Is(err, pgx.ErrNoRows) {
		return SyncSummary{}, ErrSyncBusy
	}
	if err != nil {
		return SyncSummary{}, err
	}

	sum, syncErr := s.sync(ctx, refresh, since, now)
	// Record the run even if ctx was cancelled partway.
	fin := db.FinishSnotelSyncRunParams{ID: id, Status: "done", FinishedAt: ts(s.now()), Stations: i32(sum.Stations), Readings: i32(sum.Readings)}
	if syncErr != nil {
		fin.Status = "failed"
		msg := syncErr.Error()
		fin.Error = &msg
	} else if sum.FailedBatches > 0 {
		// Kept as done: the next run rereads from a day before this one, so
		// the hours these batches missed are filled in then.
		msg := fmt.Sprintf("%d of %d batches failed", sum.FailedBatches, sum.Batches)
		fin.Error = &msg
	}
	if err := s.q.FinishSnotelSyncRun(context.WithoutCancel(ctx), fin); err != nil {
		return sum, errors.Join(syncErr, err)
	}
	return sum, syncErr
}

func (s *Syncer) sync(ctx context.Context, refresh bool, since, now time.Time) (SyncSummary, error) {
	sum := SyncSummary{StationsRefreshed: refresh}
	if refresh {
		metas, err := s.client.fetchStations(ctx)
		if err != nil {
			return sum, err
		}
		if len(metas) == 0 {
			return sum, fmt.Errorf("%w: no stations listed", ErrUpstream)
		}
		params := make([]db.UpsertSnotelStationParams, len(metas))
		for i, m := range metas {
			name := m.StationTriplet
			if m.Name != nil && *m.Name != "" {
				name = *m.Name
			}
			params[i] = db.UpsertSnotelStationParams{
				Triplet: m.StationTriplet, StationID: m.StationID, Name: name, State: m.StateCode,
				ElevationFt: m.Elevation, Latitude: m.Latitude, Longitude: m.Longitude, DataTimeZone: m.DataTimeZone,
			}
		}
		if err := batchErr(s.q.UpsertSnotelStation(ctx, params).Exec); err != nil {
			return sum, fmt.Errorf("saving stations: %w", err)
		}
	}

	rows, err := s.q.ListActiveSnotelStations(ctx)
	if err != nil {
		return sum, err
	}
	stations := make([]stationMeta, len(rows))
	for i, r := range rows {
		stations[i] = metaFromRow(r)
	}
	sum.Stations = len(stations)

	var (
		mu  sync.Mutex
		wg  sync.WaitGroup
		sem = make(chan struct{}, concurrency)
	)
	for start := 0; start < len(stations); start += batchSize {
		batch := stations[start:min(start+batchSize, len(stations))]
		sum.Batches++
		wg.Add(1)
		go func() {
			defer wg.Done()
			sem <- struct{}{}
			defer func() { <-sem }()
			n, err := s.syncBatch(ctx, batch, since, now)
			mu.Lock()
			defer mu.Unlock()
			if err != nil {
				sum.FailedBatches++
				log.Printf("snotel sync: batch from %s: %v", batch[0].StationTriplet, err)
				return
			}
			sum.Readings += n
		}()
	}
	wg.Wait()
	if err := ctx.Err(); err != nil {
		return sum, err
	}
	if sum.Batches > 0 && sum.FailedBatches == sum.Batches {
		return sum, fmt.Errorf("%w: every batch failed", ErrUpstream)
	}

	cutoff := ts(now.Add(-syncRetention))
	if _, err := s.q.DeleteSnotelReadingsBefore(ctx, cutoff); err != nil {
		return sum, err
	}
	if err := s.q.DeleteSnotelSyncRunsBefore(ctx, cutoff); err != nil {
		return sum, err
	}
	return sum, nil
}

// syncBatch reads a batch's hourly values since since and upserts them,
// returning how many hours were sent.
func (s *Syncer) syncBatch(ctx context.Context, batch []stationMeta, since, now time.Time) (int, error) {
	// AWDB takes dates in each station's own time; a day either side covers
	// every zone, and hourlyRows trims to since.
	hourly, err := s.client.fetchHourly(ctx, batch, syncElements, since.UTC().AddDate(0, 0, -1), now.UTC().AddDate(0, 0, 1))
	if err != nil {
		return 0, err
	}
	var params []db.UpsertSnotelReadingParams
	for _, st := range batch {
		params = append(params, hourlyRows(st.StationTriplet, hourly[st.StationTriplet], since)...)
	}
	if len(params) == 0 {
		return 0, nil
	}
	if err := batchErr(s.q.UpsertSnotelReading(ctx, params).Exec); err != nil {
		return 0, err
	}
	return len(params), nil
}

// hourlyRows folds a station's samples by element into one row per hour,
// dropping any before since (AWDB answers whole days).
func hourlyRows(triplet string, byElement map[string][]sample, since time.Time) []db.UpsertSnotelReadingParams {
	byHour := map[time.Time]*db.UpsertSnotelReadingParams{}
	var order []time.Time
	for code, samples := range byElement {
		for _, smp := range samples {
			if smp.at.Before(since) {
				continue
			}
			at := smp.at.UTC()
			row := byHour[at]
			if row == nil {
				row = &db.UpsertSnotelReadingParams{Triplet: triplet, ObservedAt: ts(at)}
				byHour[at] = row
				order = append(order, at)
			}
			v := smp.value
			switch code {
			case elemSWE:
				row.SweIn = &v
			case elemDepth:
				row.SnowDepthIn = &v
			case elemTemp:
				row.AirTempF = &v
			case elemPrecip:
				row.PrecipIn = &v
			}
		}
	}
	out := make([]db.UpsertSnotelReadingParams, 0, len(order))
	for _, at := range order {
		out = append(out, *byHour[at])
	}
	return out
}

// batchErr runs a sqlc batch's Exec and returns its first error.
func batchErr(exec func(func(int, error))) error {
	var first error
	exec(func(_ int, err error) {
		if err != nil && first == nil {
			first = err
		}
	})
	return first
}

func metaFromRow(r db.SnotelStation) stationMeta {
	name := r.Name
	return stationMeta{
		StationTriplet: r.Triplet,
		StationID:      r.StationID,
		StateCode:      r.State,
		NetworkCode:    "SNTL",
		Name:           &name,
		Elevation:      r.ElevationFt,
		Latitude:       r.Latitude,
		Longitude:      r.Longitude,
		DataTimeZone:   r.DataTimeZone,
	}
}

func ts(t time.Time) pgtype.Timestamptz { return pgtype.Timestamptz{Time: t, Valid: true} }

func i32(n int) *int32 {
	v := int32(n)
	return &v
}
