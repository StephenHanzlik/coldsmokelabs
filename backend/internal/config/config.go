package config

import (
	"os"
	"strings"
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
	// accounts come from the seed. Sign-up also needs email (below).
	SignupEnabled bool
	// CommunityEnabled (COMMUNITY_ENABLED=true) turns on Community: the
	// shared trips list, public profiles, and sharing from Reflect. Off by
	// default, so production keeps it hidden until it's ready.
	CommunityEnabled bool
	// Email for the sign-up and password reset codes, through Cloudflare
	// Email Service: CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_EMAIL_TOKEN (an API
	// token with Email Sending's send permission), and EMAIL_FROM, an address
	// on a domain onboarded to Email Sending. Without a token, EMAIL_LOG=true
	// writes each email to the log instead (local dev only); with neither,
	// sign-up and password reset are off.
	CloudflareAccountID  string
	CloudflareEmailToken string
	EmailFrom            string
	EmailFromName        string
	EmailLog             bool
	// FlowPyURL (FLOWPY_URL) is the Flow-Py runout service
	// (flowpy-service/): http://flowpy.internal behind the Worker, which
	// hands it to the service's container, or http://flowpy:8000 in Docker
	// Compose. Unset, the planned route's avalanche paths are off.
	FlowPyURL string
	// AvaFrameURL (AVAFRAME_URL) is the AvaFrame com4FlowPy service
	// (avaframework-service/), a second engine Vertex can
	// pick: http://avaframe.internal behind the Worker, or
	// http://avaframe:8000 in Docker Compose. It's used only with FlowPyURL.
	AvaFrameURL string
	// Com1DFAURL (COM1DFA_URL) is the AvaFrame com1DFA service
	// (com1dfa-service/), Vertex's third engine: http://com1dfa.internal
	// behind the Worker, or http://com1dfa:8000 in Docker Compose. It's
	// used only with FlowPyURL.
	Com1DFAURL string
	// RunoutUsers (RUNOUT_USERS, comma-separated usernames) limits the
	// avalanche paths to those accounts while they're tried out in
	// production. Unset, everyone signed in has them (where FlowPyURL is set).
	RunoutUsers []string
	// RunoutTuners (RUNOUT_TUNERS, comma-separated usernames) can set the
	// avalanche path model's settings from the app, to try it out. "*" is
	// everyone (local development). Unset, no one can.
	RunoutTuners []string
	// PlanCheckEnabled (PLAN_CHECK_ENABLED=true) turns on the Plan check
	// (docs/plan-check.md). Its text check calls Workers AI with
	// CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_AI_TOKEN (an API token with the
	// Workers AI permission); without the token, only its rules run.
	// PLAN_CHECK_MODEL picks the Clef model (Clef-flash by default).
	PlanCheckEnabled  bool
	CloudflareAIToken string
	PlanCheckModel    string
}

func Load() Config {
	return Config{
		Port:                 getEnv("PORT", "8080"),
		DatabaseURL:          getEnv("DATABASE_URL", "postgres://coldsmokelabs:coldsmokelabs@localhost:5432/coldsmokelabs?sslmode=disable"),
		CookieSecure:         getEnv("COOKIE_SECURE", "true") != "false",
		AllowedOrigins:       splitList(getEnv("ALLOWED_ORIGINS", "http://localhost:5173")),
		SignupEnabled:        getEnv("SIGNUP_ENABLED", "false") == "true",
		CommunityEnabled:     getEnv("COMMUNITY_ENABLED", "false") == "true",
		CloudflareAccountID:  getEnv("CLOUDFLARE_ACCOUNT_ID", ""),
		CloudflareEmailToken: getEnv("CLOUDFLARE_EMAIL_TOKEN", ""),
		EmailFrom:            getEnv("EMAIL_FROM", "no-reply@coldsmokelabs.io"),
		EmailFromName:        getEnv("EMAIL_FROM_NAME", "ColdSmoke Labs"),
		EmailLog:             getEnv("EMAIL_LOG", "false") == "true",
		FlowPyURL:            getEnv("FLOWPY_URL", ""),
		AvaFrameURL:          getEnv("AVAFRAME_URL", ""),
		Com1DFAURL:           getEnv("COM1DFA_URL", ""),
		RunoutUsers:          splitList(strings.ToLower(getEnv("RUNOUT_USERS", ""))),
		RunoutTuners:         splitList(strings.ToLower(getEnv("RUNOUT_TUNERS", ""))),
		PlanCheckEnabled:     getEnv("PLAN_CHECK_ENABLED", "false") == "true",
		CloudflareAIToken:    getEnv("CLOUDFLARE_AI_TOKEN", ""),
		PlanCheckModel:       getEnv("PLAN_CHECK_MODEL", ""),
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
