package auth

import (
	"crypto/rand"
	"crypto/sha256"
	"fmt"
	"math/big"
	"strings"
	"time"
)

// One-time codes emailed for sign-up and password reset: six digits, good
// for CodeLifetime and CodeMaxAttempts tries, and replaced at most once per
// CodeResendAfter.
const (
	CodeDigits      = 6
	CodeLifetime    = 15 * time.Minute
	CodeMaxAttempts = 5
	CodeResendAfter = time.Minute
)

// NewEmailCode returns a random six-digit code, leading zeros kept.
func NewEmailCode() (string, error) {
	n, err := rand.Int(rand.Reader, big.NewInt(1_000_000))
	if err != nil {
		return "", err
	}
	return fmt.Sprintf("%06d", n.Int64()), nil
}

// HashEmailCode is what's stored for a code. It's tied to the purpose and
// address, so a code never works for another address or flow. A plain hash
// is enough: a code lives minutes and allows five tries, so the hash isn't
// what stops guessing.
func HashEmailCode(purpose, email, code string) []byte {
	sum := sha256.Sum256([]byte(purpose + "\x00" + email + "\x00" + code))
	return sum[:]
}

// NormalizeCode accepts a code as typed or pasted ("123 456", "123-456")
// and reports whether it's six digits.
func NormalizeCode(raw string) (string, bool) {
	var b strings.Builder
	for _, r := range raw {
		switch {
		case r >= '0' && r <= '9':
			b.WriteRune(r)
		case r == ' ' || r == '-' || r == '\t':
		default:
			return "", false
		}
	}
	c := b.String()
	return c, len(c) == CodeDigits
}
