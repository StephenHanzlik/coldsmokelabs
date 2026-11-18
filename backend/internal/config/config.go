package config

import (
	"log"
	"os"
	"strings"
	"time"
)

type Config struct {
	Port        string
	DatabaseURL string
	// CookieSecure marks the session cookie HTTPS-only. Defaults to true;
	// only plain-http local dev sets COOKIE_SECURE=false.
	CookieSecure bool
	// AllowedOrigins (comma-separated ALLOWED_ORIGINS) may call the API from
	// another origin with the session cookie. Production serves the app and
	// API from one origin and sets "none"; the default covers the local Vite
	// dev server.
	AllowedOrigins []string
	// SignupEnabled (SIGNUP_ENABLED=true) opens sign-up. Off by default:
	// accounts come from the seed.
	SignupEnabled bool
	// ConditionsUsers (comma-separated CONDITIONS_USERS) are the usernames
	// that may open the Conditions page. "none" closes it to everyone.
	ConditionsUsers []string
	// SnotelSyncEnabled (SNOTEL_SYNC_ENABLED=true) is the feature flag for
	// our own copy of SNOTEL: the backend syncs every station from NRCS AWDB
	// on an interval, and the Conditions page's SNOTEL layer reads from the
	// database instead of proxying AWDB. Off by default.
	SnotelSyncEnabled bool
	// SnotelSyncInterval (SNOTEL_SYNC_INTERVAL, a Go duration) is how often
	// it syncs: an hour by default, never under 15 minutes.
	SnotelSyncInterval time.Duration
}

func Load() Config {
	return Config{
		Port:            getEnv("PORT", "8080"),
		DatabaseURL:     getEnv("DATABASE_URL", "postgres://coldsmokelabs:coldsmokelabs@localhost:5432/coldsmokelabs?sslmode=disable"),
		CookieSecure:    getEnv("COOKIE_SECURE", "true") != "false",
		AllowedOrigins:  splitList(getEnv("ALLOWED_ORIGINS", "http://localhost:5173")),
		SignupEnabled:   getEnv("SIGNUP_ENABLED", "false") == "true",
		ConditionsUsers: splitList(getEnv("CONDITIONS_USERS", "gnarls_von_powderborne")),

		SnotelSyncEnabled:  getEnv("SNOTEL_SYNC_ENABLED", "false") == "true",
		SnotelSyncInterval: durationEnv("SNOTEL_SYNC_INTERVAL", time.Hour, 15*time.Minute),
	}
}

// durationEnv reads a Go duration ("1h", "30m"), falling back on a bad
// value and holding to a floor.
func durationEnv(key string, fallback, floor time.Duration) time.Duration {
	v := os.Getenv(key)
	if v == "" {
		return fallback
	}
	d, err := time.ParseDuration(v)
	if err != nil {
		log.Printf("config: %s=%q isn't a duration; using %s", key, v, fallback)
		return fallback
	}
	return max(d, floor)
}

func getEnv(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

func splitList(s string) []string {
	if s == "none" {
		return nil
	}
	var out []string
	for _, p := range strings.Split(s, ",") {
		if p = strings.TrimSpace(p); p != "" {
			out = append(out, p)
		}
	}
	return out
}
