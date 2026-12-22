// Package logscrub keeps email and IP addresses out of the server's log, which
// is sent to a log service outside the server.
package logscrub

import (
	"io"
	"log/slog"
	"net/netip"
	"regexp"
	"strings"
)

var (
	email = regexp.MustCompile(`[\p{L}\p{N}._%+'-]+(?:@|%40)[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+`)
	// No \b: an escape such as \n puts a letter right before the address.
	ipv4 = regexp.MustCompile(`\d{1,3}(?:\.\d{1,3}){3}`)
	// Only candidates: a clock time looks the same, so each one is parsed.
	ipv6 = regexp.MustCompile(`[0-9A-Fa-f]*:[0-9A-Fa-f]*:[0-9A-Fa-f:.]*`)
)

// Text replaces every email and IP address in s.
func Text(s string) string {
	s = email.ReplaceAllString(s, "[email]")
	s = ipv6.ReplaceAllStringFunc(s, func(match string) string {
		// The colon or full stop around an address belongs to the sentence.
		for _, candidate := range []string{match, strings.TrimRight(match, ":."), strings.TrimLeft(match, ":"), strings.Trim(match, ":.")} {
			if _, err := netip.ParseAddr(candidate); err == nil {
				return strings.Replace(match, candidate, "[ip]", 1)
			}
		}
		return match
	})
	return ipv4.ReplaceAllString(s, "[ip]")
}

// NewHandler is a text handler whose messages and values all pass through Text.
func NewHandler(w io.Writer) slog.Handler {
	return slog.NewTextHandler(w, &slog.HandlerOptions{
		ReplaceAttr: func(_ []string, a slog.Attr) slog.Attr {
			switch a.Value.Kind() {
			case slog.KindString:
				a.Value = slog.StringValue(Text(a.Value.String()))
			case slog.KindAny:
				// The level is a KindAny too, and prints the same as a string.
				a.Value = slog.StringValue(Text(a.Value.String()))
			}
			return a
		},
	})
}
