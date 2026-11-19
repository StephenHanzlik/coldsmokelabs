package httpapi

import (
	"bytes"
	"encoding/json"
	"net/http"
)

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

type errorResponse struct {
	Error string `json:"error"`
}

func writeError(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, errorResponse{Error: msg})
}

// defaultJSON returns fallback (a JSON literal like "{}" or "[]") when raw is
// missing or JSON null, so an optional JSONB field never reaches a NOT NULL
// column as null.
func defaultJSON(raw json.RawMessage, fallback string) json.RawMessage {
	if t := bytes.TrimSpace(raw); len(t) == 0 || string(t) == "null" {
		return json.RawMessage(fallback)
	}
	return raw
}

// jsonIs reports whether raw, already valid JSON, opens with open: '{' for
// an object, '[' for an array. The schema checks JSONB columns' shapes the
// same way (jsonb_typeof).
func jsonIs(raw json.RawMessage, open byte) bool {
	t := bytes.TrimSpace(raw)
	return len(t) > 0 && t[0] == open
}
