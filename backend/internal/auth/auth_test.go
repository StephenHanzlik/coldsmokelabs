package auth

import (
	"strings"
	"testing"
	"time"
)

func TestHashAndVerify(t *testing.T) {
	h, err := HashPassword("correct horse battery staple")
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(h, "$argon2id$v=19$m=19456,t=2,p=1$") {
		t.Fatalf("unexpected hash format: %s", h)
	}
	if strings.Contains(h, "correct horse") {
		t.Fatal("hash contains the password")
	}
	if ok, err := VerifyPassword("correct horse battery staple", h); err != nil || !ok {
		t.Fatalf("right password: ok=%v err=%v", ok, err)
	}
	if ok, _ := VerifyPassword("correct horse battery stapler", h); ok {
		t.Fatal("wrong password verified")
	}
	h2, _ := HashPassword("correct horse battery staple")
	if h == h2 {
		t.Fatal("two hashes of the same password match: salt isn't random")
	}
	if NeedsRehash(h) {
		t.Fatal("a fresh hash shouldn't need rehashing")
	}
}

func TestVerifyRejectsMalformedAndWeak(t *testing.T) {
	for _, bad := range []string{
		"",
		"plaintext",
		"$argon2i$v=19$m=19456,t=2,p=1$c2FsdHNhbHQ$aGFzaGhhc2hoYXNoaGFzaA",
		"$argon2id$v=19$m=99999999,t=2,p=1$c2FsdHNhbHQ$aGFzaGhhc2hoYXNoaGFzaA",
	} {
		if ok, err := VerifyPassword("x", bad); ok || err == nil {
			t.Errorf("%q: ok=%v err=%v, want rejection", bad, ok, err)
		}
	}
	weak := "$argon2id$v=19$m=4096,t=1,p=1$c2FsdHNhbHRzYWx0$aGFzaGhhc2hoYXNoaGFzaGhhc2hoYXNoaGFzaGg"
	if !NeedsRehash(weak) {
		t.Error("weaker parameters should need rehashing")
	}
}

func TestSessionToken(t *testing.T) {
	tok, hash, err := NewSessionToken()
	if err != nil {
		t.Fatal(err)
	}
	if len(tok) < 40 || len(hash) != 32 {
		t.Fatalf("token %d chars, hash %d bytes", len(tok), len(hash))
	}
	if string(HashSessionToken(tok)) != string(hash) {
		t.Fatal("hash doesn't match token")
	}
	tok2, _, _ := NewSessionToken()
	if tok == tok2 {
		t.Fatal("tokens repeat")
	}
}

func TestLimiter(t *testing.T) {
	now := time.Unix(0, 0)
	l := NewLimiter(3, time.Minute)
	l.now = func() time.Time { return now }
	for i := 0; i < 3; i++ {
		if !l.Allow("a") {
			t.Fatalf("event %d blocked", i+1)
		}
	}
	if l.Allow("a") || !l.Blocked("a") {
		t.Fatal("4th event allowed")
	}
	if !l.Allow("b") {
		t.Fatal("keys aren't independent")
	}
	now = now.Add(time.Minute)
	if !l.Allow("a") {
		t.Fatal("window didn't reset")
	}
	l.Reset("a")
	if l.Blocked("a") {
		t.Fatal("reset didn't clear")
	}
}

func TestEmailCodes(t *testing.T) {
	seen := map[string]bool{}
	for i := 0; i < 50; i++ {
		c, err := NewEmailCode()
		if err != nil || len(c) != CodeDigits {
			t.Fatalf("code %q, %v", c, err)
		}
		if n, ok := NormalizeCode(c); !ok || n != c {
			t.Fatalf("a fresh code doesn't normalize: %q", c)
		}
		seen[c] = true
	}
	if len(seen) < 45 {
		t.Errorf("only %d distinct codes in 50", len(seen))
	}
	for raw, want := range map[string]string{"012345": "012345", " 012 345 ": "012345", "012-345": "012345"} {
		if got, ok := NormalizeCode(raw); !ok || got != want {
			t.Errorf("NormalizeCode(%q) = %q, %v", raw, got, ok)
		}
	}
	for _, bad := range []string{"", "12345", "1234567", "12a456", "１２３４５６"} {
		if _, ok := NormalizeCode(bad); ok {
			t.Errorf("NormalizeCode(%q) accepted", bad)
		}
	}
	a := HashEmailCode("signup", "a@b.co", "123456")
	if string(a) == string(HashEmailCode("password_reset", "a@b.co", "123456")) || string(a) == string(HashEmailCode("signup", "c@b.co", "123456")) {
		t.Error("a code's hash should depend on its purpose and address")
	}
}
