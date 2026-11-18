// Package telemetry writes the backend's events as JSON lines on stdout. In
// production the container's stdout lands in Cloudflare's Workers Logs,
// where each field can be filtered, counted, and grouped in the Query
// Builder. The msg of each line names the event: "upstream" for a call to a
// third-party API (internal/upstream), and "signup" for a sign-up.
//
// Events never carry personal details (no email, username, or user ID):
// they're for counting, and the database is the record of who.
package telemetry

import (
	"context"
	"log/slog"
	"os"
)

// Logger receives every event. Tests replace it to read what was written.
var Logger = slog.New(slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{
	// Workers Logs stamps each line itself.
	ReplaceAttr: func(groups []string, a slog.Attr) slog.Attr {
		if len(groups) == 0 && a.Key == slog.TimeKey {
			return slog.Attr{}
		}
		return a
	},
}))

// Event writes one line named msg.
func Event(level slog.Level, msg string, attrs ...slog.Attr) {
	Logger.LogAttrs(context.Background(), level, msg, attrs...)
}

// Sign-up stages, the "stage" of a "signup" event.
const (
	SignupCodeSent = "code_sent" // a code was emailed (a resend counts again)
	SignupCreated  = "created"   // the code was entered and the account made
)

// Signup records a sign-up reaching stage.
func Signup(stage string) {
	Event(slog.LevelInfo, "signup", slog.String("stage", stage))
}
