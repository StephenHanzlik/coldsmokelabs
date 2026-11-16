package auth

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"time"
)

// Sessions last 30 days and are renewed for another 30 when used in the
// second half of that window, so someone who opens the app weekly stays
// signed in, and an abandoned browser is signed out within a month.
const (
	SessionLifetime  = 30 * 24 * time.Hour
	SessionRenewWhen = 15 * 24 * time.Hour
)

// NewSessionToken returns a random token for the cookie (32 bytes, so it
// can't be guessed) and the SHA-256 hash stored in the sessions table.
func NewSessionToken() (token string, hash []byte, err error) {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		return "", nil, err
	}
	token = base64.RawURLEncoding.EncodeToString(b)
	return token, HashSessionToken(token), nil
}

// HashSessionToken is the lookup key for a cookie's token. A plain hash is
// enough here (unlike passwords): the token is 256 random bits, so there's
// nothing to brute-force.
func HashSessionToken(token string) []byte {
	sum := sha256.Sum256([]byte(token))
	return sum[:]
}
