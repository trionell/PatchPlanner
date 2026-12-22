package logscrub

import (
	"bytes"
	"errors"
	"log/slog"
	"strings"
	"testing"
)

func TestText(t *testing.T) {
	for in, want := range map[string]string{
		"no such user anna.b+x@mail.example.com": "no such user [email]",
		"dial 203.0.113.7:443: refused":          "dial [ip]:443: refused",
		"dial [2001:db8::7]:443: refused":        "dial [[ip]]:443: refused",
		"från åsa@exempel.se":                    "från [email]",
		"lookup 2001:db8::7: no such host":       "lookup [ip]: no such host",
		"peer 2001:db8::7.":                      "peer [ip].",
		"ip:2001:db8::7 left":                    "ip:[ip] left",
		`bad\n203.0.113.7`:                       `bad\n[ip]`,
		"to=anna%40example.com&x=1":              "to=[email]&x=1",
		"at 12:34:56 in main.go:12:3":            "at 12:34:56 in main.go:12:3",
		"database is locked (5) (SQLITE_BUSY)":   "database is locked (5) (SQLITE_BUSY)",
	} {
		if got := Text(in); got != want {
			t.Errorf("Text(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestHandlerScrubsMessageStringsAndErrors(t *testing.T) {
	var out bytes.Buffer
	log := slog.New(NewHandler(&out)).With(slog.String("who", "a@example.com"))
	log.Error("b@example.com failed", slog.Any("error", errors.New("c@example.com from 203.0.113.7")),
		slog.Group("g", slog.String("d", "d@example.com")), slog.Int("status", 500))
	line := out.String()
	if strings.Contains(line, "example.com") || strings.Contains(line, "203.0") {
		t.Errorf("an address reached the log: %s", line)
	}
	for _, want := range []string{"level=ERROR", "status=500", "failed"} {
		if !strings.Contains(line, want) {
			t.Errorf("%q is missing from: %s", want, line)
		}
	}
}
