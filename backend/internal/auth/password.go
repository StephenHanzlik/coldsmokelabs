// Package auth holds the security primitives behind sign-in: password
// hashing, session tokens, and rate limiting. HTTP handling lives in httpapi.
package auth

import (
	"crypto/rand"
	"crypto/subtle"
	"encoding/base64"
	"errors"
	"fmt"
	"strings"

	"golang.org/x/crypto/argon2"
)

// Argon2id parameters: OWASP's recommended minimum (19 MiB, 2 passes, 1
// lane), which takes tens of milliseconds on the small production
// container. Each hash is stored with the parameters it was made with, so
// raising these later only affects new hashes, and NeedsRehash upgrades old
// ones as users sign in.
const (
	argonMemoryKiB = 19 * 1024
	argonTime      = 2
	argonThreads   = 1
	argonKeyLen    = 32
	saltLen        = 16
)

// Password length limits. No composition rules (they push people toward
// predictable patterns); length is what matters. The upper limit only
// bounds the work one request can cause.
const (
	MinPasswordLen = 12
	MaxPasswordLen = 256
)

// hashSlots bounds how many hashes run at once. Each one holds 19 MiB, so a
// burst of sign-ins can't exhaust the container's memory.
var hashSlots = make(chan struct{}, 4)

var ErrInvalidHash = errors.New("auth: malformed password hash")

type argonParams struct {
	memory  uint32
	time    uint32
	threads uint8
}

var current = argonParams{memory: argonMemoryKiB, time: argonTime, threads: argonThreads}

// HashPassword returns an Argon2id hash of password with a fresh random salt,
// in PHC string form: $argon2id$v=19$m=19456,t=2,p=1$<salt>$<hash>.
func HashPassword(password string) (string, error) {
	salt := make([]byte, saltLen)
	if _, err := rand.Read(salt); err != nil {
		return "", err
	}
	key := derive(password, salt, current, argonKeyLen)
	enc := base64.RawStdEncoding
	return fmt.Sprintf("$argon2id$v=%d$m=%d,t=%d,p=%d$%s$%s",
		argon2.Version, current.memory, current.time, current.threads,
		enc.EncodeToString(salt), enc.EncodeToString(key)), nil
}

// VerifyPassword reports whether password matches encoded, comparing in
// constant time.
func VerifyPassword(password, encoded string) (bool, error) {
	p, salt, want, err := decode(encoded)
	if err != nil {
		return false, err
	}
	got := derive(password, salt, p, uint32(len(want)))
	return subtle.ConstantTimeCompare(got, want) == 1, nil
}

// NeedsRehash reports whether encoded was made with weaker parameters than
// the current ones, so it should be replaced after a successful sign-in.
func NeedsRehash(encoded string) bool {
	p, _, _, err := decode(encoded)
	return err != nil || p.memory < current.memory || p.time < current.time
}

// dummyHash is verified against when an email isn't registered, so a failed
// sign-in takes the same time whether or not the account exists.
var dummyHash, _ = HashPassword("not-a-real-password-just-for-timing")

// SpendHashTime does the work of one verification and discards the result.
func SpendHashTime(password string) {
	_, _ = VerifyPassword(password, dummyHash)
}

func derive(password string, salt []byte, p argonParams, keyLen uint32) []byte {
	hashSlots <- struct{}{}
	defer func() { <-hashSlots }()
	return argon2.IDKey([]byte(password), salt, p.time, p.memory, p.threads, keyLen)
}

func decode(encoded string) (argonParams, []byte, []byte, error) {
	parts := strings.Split(encoded, "$")
	// "", "argon2id", "v=19", "m=..,t=..,p=..", salt, hash
	if len(parts) != 6 || parts[1] != "argon2id" {
		return argonParams{}, nil, nil, ErrInvalidHash
	}
	var version int
	if _, err := fmt.Sscanf(parts[2], "v=%d", &version); err != nil || version != argon2.Version {
		return argonParams{}, nil, nil, ErrInvalidHash
	}
	var p argonParams
	if _, err := fmt.Sscanf(parts[3], "m=%d,t=%d,p=%d", &p.memory, &p.time, &p.threads); err != nil {
		return argonParams{}, nil, nil, ErrInvalidHash
	}
	// Refuse parameters far outside anything this code writes, so a corrupt
	// row can't make one verification allocate gigabytes.
	if p.memory == 0 || p.memory > 1<<20 || p.time == 0 || p.time > 16 || p.threads == 0 {
		return argonParams{}, nil, nil, ErrInvalidHash
	}
	enc := base64.RawStdEncoding
	salt, err := enc.DecodeString(parts[4])
	if err != nil || len(salt) < 8 {
		return argonParams{}, nil, nil, ErrInvalidHash
	}
	key, err := enc.DecodeString(parts[5])
	if err != nil || len(key) < 16 || len(key) > 64 {
		return argonParams{}, nil, nil, ErrInvalidHash
	}
	return p, salt, key, nil
}
