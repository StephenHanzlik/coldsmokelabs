package main

import (
	"context"
	"log"
	"net/http"
	"os/signal"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"coldsmokelabs/internal/config"
	"coldsmokelabs/internal/db"
	"coldsmokelabs/internal/httpapi"
	"coldsmokelabs/internal/openmeteo"
	"coldsmokelabs/internal/roadweather"
	"coldsmokelabs/internal/snotel"
	"coldsmokelabs/internal/terrain"
)

// upstreamUserAgent identifies the backend to the public data sources the
// Conditions page reads (Open-Meteo, NRCS AWDB, and state DOT feeds).
const upstreamUserAgent = "coldsmokelabs (personal backcountry trip planner)"

func main() {
	cfg := config.Load()
	log.Printf("startup: port=%q database_url_len=%d cookie_secure=%v allowed_origins=%q signup_enabled=%v conditions_users=%q snotel_sync_enabled=%v snotel_sync_interval=%s",
		cfg.Port, len(cfg.DatabaseURL), cfg.CookieSecure, cfg.AllowedOrigins, cfg.SignupEnabled, cfg.ConditionsUsers, cfg.SnotelSyncEnabled, cfg.SnotelSyncInterval)

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	pool, err := pgxpool.New(ctx, cfg.DatabaseURL)
	if err != nil {
		log.Fatalf("connect to database: %v", err)
	}
	defer pool.Close()

	if err := pool.Ping(ctx); err != nil {
		log.Fatalf("ping database: %v", err)
	}
	log.Println("startup: database ping ok")

	queries := db.New(pool)

	// SNOTEL is proxied from NRCS AWDB, unless the sync flag is on: then the
	// backend keeps its own copy and serves the layer from that.
	snotelClient := snotel.NewClient(upstreamUserAgent)
	var snotelSource snotel.Source = snotelClient
	if cfg.SnotelSyncEnabled {
		snotelSource = snotel.NewStored(queries, snotelClient)
		go snotel.NewSyncer(snotelClient, queries, cfg.SnotelSyncInterval).Run(ctx)
	}

	// The Conditions page's forecast and station layers. None of their
	// upstreams needs a key; they're told who's asking.
	layers := httpapi.Layers{
		Forecast: openmeteo.NewClient(upstreamUserAgent),
		Snotel:   snotelSource,
		Road:     roadweather.NewService(roadweather.NewCaltrans(upstreamUserAgent)),
	}
	router := httpapi.NewRouter(queries, terrain.NewHTTPSource(), layers, httpapi.Options{
		CookieSecure:    cfg.CookieSecure,
		AllowedOrigins:  cfg.AllowedOrigins,
		AllowSignup:     cfg.SignupEnabled,
		ConditionsUsers: cfg.ConditionsUsers,
	})

	// Timeouts so slow or stalled clients can't hold connections open
	// indefinitely. WriteTimeout is generous for the Conditions forecast, which
	// waits on Avalanche.org.
	srv := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           router,
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       60 * time.Second,
		WriteTimeout:      90 * time.Second,
		IdleTimeout:       120 * time.Second,
	}

	go func() {
		log.Printf("coldsmokelabs backend listening on :%s", cfg.Port)
		if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("server error: %v", err)
		}
	}()

	<-ctx.Done()
	log.Println("shutting down")

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_ = srv.Shutdown(shutdownCtx)
}
