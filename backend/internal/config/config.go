package config

import (
	"os"
	"strings"
)

type Config struct {
	Port             string
	DatabaseURL      string
	WeatherUserAgent string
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
}

func Load() Config {
	return Config{
		Port:        getEnv("PORT", "8080"),
		DatabaseURL: getEnv("DATABASE_URL", "postgres://coldsmokelabs:coldsmokelabs@localhost:5432/coldsmokelabs?sslmode=disable"),
		// api.weather.gov asks every client to identify itself; set
		// WEATHER_USER_AGENT to "your-app (contact@example.com)" per their guidelines.
		WeatherUserAgent: getEnv("WEATHER_USER_AGENT", "coldsmokelabs-poc (local dev, no contact set)"),
		CookieSecure:     getEnv("COOKIE_SECURE", "true") != "false",
		AllowedOrigins:   splitList(getEnv("ALLOWED_ORIGINS", "http://localhost:5173")),
		SignupEnabled:    getEnv("SIGNUP_ENABLED", "false") == "true",
		ConditionsUsers:  splitList(getEnv("CONDITIONS_USERS", "gnarls_von_powderborne")),
	}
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
