package snotel

import (
	"context"
	"errors"
	"net/url"
	"os"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	tcpostgres "github.com/testcontainers/testcontainers-go/modules/postgres"

	"coldsmokelabs/internal/db"
)

func setupTestDB(t *testing.T) *db.Queries {
	t.Helper()
	ctx := context.Background()
	container, err := tcpostgres.Run(ctx, "postgres:16-alpine",
		tcpostgres.WithDatabase("coldsmokelabs_test"),
		tcpostgres.WithUsername("coldsmokelabs"),
		tcpostgres.WithPassword("coldsmokelabs"),
		tcpostgres.BasicWaitStrategies(),
	)
	if err != nil {
		t.Fatalf("start postgres container: %v", err)
	}
	t.Cleanup(func() { _ = container.Terminate(ctx) })
	connStr, err := container.ConnectionString(ctx, "sslmode=disable")
	if err != nil {
		t.Fatal(err)
	}
	schema, err := os.ReadFile("../../db/schema.sql")
	if err != nil {
		t.Fatal(err)
	}
	pool, err := pgxpool.New(ctx, connStr)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	if _, err := pool.Exec(ctx, string(schema)); err != nil {
		t.Fatalf("apply schema: %v", err)
	}
	return db.New(pool)
}

type clock struct{ t time.Time }

func (c *clock) now() time.Time { return c.t }

func TestSyncThenServeFromTheDatabase(t *testing.T) {
	q := setupTestDB(t)
	ctx := context.Background()
	f := newFakeAWDB(t)
	clk := &clock{time.Date(2026, 11, 16, 18, 0, 0, 0, time.UTC)}
	client := newTestClient(f)
	client.now = clk.now
	syncer := NewSyncer(client, q, time.Hour)
	syncer.now = clk.now
	stored := NewStored(q, client)
	stored.now = clk.now

	// Before any sync, the layer still answers, from AWDB.
	if res, err := stored.Stations(ctx, colorado); err != nil || len(res.Stations) != 2 {
		t.Fatalf("fallback before the first sync: %v, %+v", err, res)
	}
	liveCalls := f.dataCalls.Load()
	if due := syncer.untilDue(ctx); due != 0 {
		t.Fatalf("first run due in %s, want now", due)
	}

	sum, err := syncer.SyncOnce(ctx)
	if err != nil {
		t.Fatal(err)
	}
	// Three stations in one batch; Berthoud's 25 hours are the only data.
	if !sum.StationsRefreshed || sum.Stations != 3 || sum.Batches != 1 || sum.FailedBatches != 0 || sum.Readings != 25 {
		t.Fatalf("summary %+v", sum)
	}
	dq := f.lastData.Load().(url.Values)
	if dq["elements"][0] != "WTEQ,SNWD,TOBS,PREC" || dq["beginDate"][0] != "2026-11-08" || dq["endDate"][0] != "2026-11-17" {
		t.Fatalf("sync data query %v", dq)
	}
	if due := syncer.untilDue(ctx); due != time.Hour {
		t.Fatalf("next run due in %s, want 1h", due)
	}

	// Served from the database, matching what the proxy computes.
	res, err := stored.Stations(ctx, colorado)
	if err != nil {
		t.Fatal(err)
	}
	if len(res.Stations) != 2 || f.dataCalls.Load() != liveCalls+1 {
		t.Fatalf("%d stations, %d data calls (want only the sync's)", len(res.Stations), f.dataCalls.Load())
	}
	var b *Station
	for i := range res.Stations {
		if res.Stations[i].Triplet == "335:CO:SNTL" {
			b = &res.Stations[i]
		}
	}
	if b == nil || b.Name != "Berthoud Summit" || b.URL != "https://wcc.sc.egov.usda.gov/nwcc/site?sitenum=335" {
		t.Fatalf("berthoud %+v", b)
	}
	if *b.SnowDepthIn != 44 || *b.SnowDepthChange24hIn != 24 || *b.SWEIn != 7.4 || *b.SWEChange24hIn != 2.4 || *b.AirTempF != 18.4 {
		t.Errorf("reading %+v", b.Reading)
	}
	if want := time.Date(2026, 11, 16, 17, 0, 0, 0, time.UTC); !b.ObservedAt.Equal(want) {
		t.Errorf("observed at %v, want %v", b.ObservedAt, want)
	}

	// An hour on: the station list isn't asked for again, and unchanged hours
	// are resent but not rewritten.
	clk.t = clk.t.Add(time.Hour)
	sum, err = syncer.SyncOnce(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if sum.StationsRefreshed || f.stationCalls.Load() != 2 {
		t.Fatalf("station list refreshed again: %+v, %d calls", sum, f.stationCalls.Load())
	}
	// From a day before the last good run (2026-11-15 18:00), less a day.
	if dq := f.lastData.Load().(url.Values); dq["beginDate"][0] != "2026-11-14" {
		t.Fatalf("second run begins %s", dq["beginDate"][0])
	}

	// A month on, every stored hour is past retention.
	clk.t = clk.t.Add(31 * 24 * time.Hour)
	if _, err := syncer.SyncOnce(ctx); err != nil {
		t.Fatal(err)
	}
	rows, err := q.ListSnotelReadingsSince(ctx, db.ListSnotelReadingsSinceParams{
		Triplets: []string{"335:CO:SNTL"}, Since: ts(time.Time{}),
	})
	if err != nil || len(rows) != 0 {
		t.Fatalf("after retention: %d rows, %v", len(rows), err)
	}
}

func TestSyncOneAtATimeAndAWDBDown(t *testing.T) {
	q := setupTestDB(t)
	ctx := context.Background()
	f := newFakeAWDB(t)
	clk := &clock{time.Now()}
	client := newTestClient(f)
	client.now = clk.now
	syncer := NewSyncer(client, q, time.Hour)
	syncer.now = clk.now

	// Another process holds a run.
	if _, err := q.StartSnotelSyncRun(ctx, db.StartSnotelSyncRunParams{StartedAt: ts(clk.t)}); err != nil {
		t.Fatal(err)
	}
	if _, err := syncer.SyncOnce(ctx); !errors.Is(err, ErrSyncBusy) {
		t.Fatalf("want ErrSyncBusy, got %v", err)
	}
	// Its process dies; past syncStaleAfter the run is abandoned.
	clk.t = clk.t.Add(syncStaleAfter + time.Minute)
	f.down.Store(true)
	if _, err := syncer.SyncOnce(ctx); !errors.Is(err, ErrUpstream) {
		t.Fatalf("want ErrUpstream with AWDB down, got %v", err)
	}
	last, err := q.LatestSnotelSyncRun(ctx)
	if err != nil || last.Status != "failed" || last.Error == nil {
		t.Fatalf("last run %+v, %v", last, err)
	}
	// A failed run is retried sooner than the interval.
	if due := syncer.untilDue(ctx); due != syncRetryAfter {
		t.Fatalf("retry due in %s", due)
	}

	f.down.Store(false)
	if _, err := syncer.SyncOnce(ctx); err != nil {
		t.Fatal(err)
	}
	last, _ = q.LatestSnotelSyncRun(ctx)
	if last.Status != "done" || !last.StationsRefreshed {
		t.Fatalf("recovered run %+v: %s", last, *last.Error)
	}
}
