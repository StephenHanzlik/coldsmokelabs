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
	"coldsmokelabs/internal/weather"
)

func main() {
	cfg := config.Load()
	log.Printf("startup: port=%q database_url_len=%d weather_user_agent_len=%d cookie_secure=%v allowed_origins=%q signup_enabled=%v",
		cfg.Port, len(cfg.DatabaseURL), len(cfg.WeatherUserAgent), cfg.CookieSecure, cfg.AllowedOrigins, cfg.SignupEnabled)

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
	weatherClient := weather.NewClient(cfg.WeatherUserAgent)
	layers := httpapi.Layers{
		Forecast: openmeteo.NewClient(cfg.WeatherUserAgent),
		Snotel:   snotel.NewClient(cfg.WeatherUserAgent),
		Road:     roadweather.NewService(roadweather.NewCaltrans(cfg.WeatherUserAgent)),
	}
	router := httpapi.NewRouter(queries, weatherClient, terrain.NewHTTPSource(), layers, httpapi.Options{
		CookieSecure:   cfg.CookieSecure,
		AllowedOrigins: cfg.AllowedOrigins,
		AllowSignup:    cfg.SignupEnabled,
	})

	// Timeouts so slow or stalled clients can't hold connections open
	// indefinitely. WriteTimeout is generous for weather lookups, which wait
	// on NWS and USGS.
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
