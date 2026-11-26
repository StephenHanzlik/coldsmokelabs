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
	"coldsmokelabs/internal/mailer"
	"coldsmokelabs/internal/openmeteo"
	"coldsmokelabs/internal/roadweather"
	"coldsmokelabs/internal/runout"
	"coldsmokelabs/internal/snotel"
	"coldsmokelabs/internal/terrain"
	"coldsmokelabs/internal/workersai"
)

// upstreamUserAgent identifies the backend to the public data sources the
// Conditions page reads (Open-Meteo, NRCS AWDB, and state DOT feeds).
const upstreamUserAgent = "coldsmokelabs (personal backcountry trip planner)"

func main() {
	cfg := config.Load()
	log.Printf("startup: port=%q database_url_len=%d cookie_secure=%v allowed_origins=%q signup_enabled=%v community_enabled=%v",
		cfg.Port, len(cfg.DatabaseURL), cfg.CookieSecure, cfg.AllowedOrigins, cfg.SignupEnabled, cfg.CommunityEnabled)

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

	// The sign-up and password reset codes.
	var mail mailer.Sender
	switch {
	case cfg.CloudflareEmailToken != "" && cfg.CloudflareAccountID != "":
		mail = mailer.NewCloudflare(cfg.CloudflareAccountID, cfg.CloudflareEmailToken, cfg.EmailFrom, cfg.EmailFromName)
		log.Printf("startup: email via Cloudflare from %s", cfg.EmailFrom)
	case cfg.CloudflareEmailToken != "":
		log.Println("startup: CLOUDFLARE_EMAIL_TOKEN is set without CLOUDFLARE_ACCOUNT_ID; email is off")
	case cfg.EmailLog:
		mail = mailer.Log{}
		log.Println("startup: email is logged, not sent (EMAIL_LOG=true)")
	default:
		log.Println("startup: no email configured; sign-up and password reset are off")
	}

	queries := db.New(pool)
	// The Conditions page's forecast and station layers. None of their
	// upstreams needs a key; they're told who's asking.
	layers := httpapi.Layers{
		Forecast: openmeteo.NewClient(upstreamUserAgent),
		Snotel:   snotel.NewClient(upstreamUserAgent),
		Road:     roadweather.NewService(roadweather.NewCaltrans(upstreamUserAgent)),
	}
	// The planned route's avalanche paths, off without the Flow-Py service.
	var paths runout.Calculator
	if cfg.FlowPyURL != "" {
		paths = runout.NewClient(cfg.FlowPyURL)
		log.Printf("startup: avalanche paths via the Flow-Py service (limited to %d users; 0 means everyone)", len(cfg.RunoutUsers))
	}
	// AvaFrame, Vertex's second engine, only beside Flow-Py.
	var avaframe runout.Calculator
	if cfg.FlowPyURL != "" && cfg.AvaFrameURL != "" {
		avaframe = runout.NewAvaFrameClient(cfg.AvaFrameURL)
		log.Println("startup: Vertex can also run AvaFrame")
	}
	// com1DFA, Vertex's third engine, only beside Flow-Py too.
	var com1dfa runout.Calculator
	if cfg.FlowPyURL != "" && cfg.Com1DFAURL != "" {
		com1dfa = runout.NewCom1DFAClient(cfg.Com1DFAURL)
		log.Println("startup: Vertex can also run com1DFA")
	}
	// The Plan check: its rules always, its text check with a Workers AI token.
	var planText workersai.Decider
	if cfg.PlanCheckEnabled {
		switch {
		case cfg.CloudflareAIToken != "" && cfg.CloudflareAccountID != "":
			c := workersai.NewClient(cfg.CloudflareAccountID, cfg.CloudflareAIToken, cfg.PlanCheckModel)
			planText = c
			log.Printf("startup: plan check on, text check via Workers AI %s", c.Model)
		default:
			log.Println("startup: plan check on, rules only (no CLOUDFLARE_AI_TOKEN or CLOUDFLARE_ACCOUNT_ID)")
		}
	}
	router := httpapi.NewRouter(queries, terrain.NewHTTPSource(), layers, httpapi.Options{
		CookieSecure:   cfg.CookieSecure,
		AllowedOrigins: cfg.AllowedOrigins,
		AllowSignup:    cfg.SignupEnabled,
		Community:      cfg.CommunityEnabled,
		Mailer:         mail,
		Runout:         paths,
		AvaFrame:       avaframe,
		Com1DFA:        com1dfa,
		RunoutUsers:    cfg.RunoutUsers,
		RunoutTuners:   cfg.RunoutTuners,
		PlanCheck:      cfg.PlanCheckEnabled,
		PlanText:       planText,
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
