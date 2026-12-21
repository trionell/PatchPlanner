package middleware

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
)

// contentSecurityPolicy allows nothing from anywhere but the app's own origin,
// except images: a user's avatar is served from Google, and generated previews
// use data: and blob: URLs. No 'unsafe-inline' for styles — React's style={}
// goes through the CSSOM, which CSP does not govern, and nothing in the bundle
// injects a <style> element.
const contentSecurityPolicy = "default-src 'self'; script-src 'self'; style-src 'self'; " +
	"img-src 'self' data: blob: https://*.googleusercontent.com; font-src 'self' data:; " +
	"connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; " +
	"frame-ancestors 'none'"

// RequestIsSecure reports whether the request reached us over HTTPS, either
// directly or via a reverse proxy that terminates TLS and forwards the
// original scheme. r.TLS alone is always nil behind a proxy like nginx, so
// the Secure cookie flag and HSTS would otherwise never be set in production.
func RequestIsSecure(r *http.Request) bool {
	return r.TLS != nil || r.Header.Get("X-Forwarded-Proto") == "https"
}

// SecurityHeaders sets the response headers every response carries. It must
// wrap everything else, so that a refusal from a later layer — 403, 413, 429 —
// carries them too.
func SecurityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("Content-Security-Policy", contentSecurityPolicy)
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Referrer-Policy", "strict-origin-when-cross-origin")
		h.Set("X-Frame-Options", "DENY")
		// HSTS over plain HTTP is ignored by browsers at best; sent from a
		// local dev server it would pin localhost to HTTPS at worst.
		if RequestIsSecure(r) {
			h.Set("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
		}
		next.ServeHTTP(w, r)
	})
}

// CrossOriginProtection refuses state-changing requests a browser reports as
// coming from another site, using the standard library's Sec-Fetch-Site and
// Origin check. trustedOrigin is the dev frontend, whose writes arrive through
// the Vite proxy with its own Origin.
func CrossOriginProtection(trustedOrigin string) (func(http.Handler) http.Handler, error) {
	protection := http.NewCrossOriginProtection()
	if trustedOrigin != "" {
		if err := protection.AddTrustedOrigin(trustedOrigin); err != nil {
			return nil, fmt.Errorf("trust origin %q: %w", trustedOrigin, err)
		}
	}
	protection.SetDenyHandler(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		writeJSONError(w, http.StatusForbidden, "This request came from another site and was refused.")
	}))
	return protection.Handler, nil
}

const (
	// MaxJSONBody bounds every request body but the inventory upload.
	MaxJSONBody = 1 << 20
	// MaxUploadBody bounds the inventory spreadsheet upload. The largest real
	// price list is about 100 KB.
	MaxUploadBody = 5 << 20
)

// BodyLimit refuses a body that declares itself over the limit before any of
// it is read, and caps how much of any other body a handler can read. A
// chunked body over the limit then fails inside the handler's own decode.
func BodyLimit(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		limit := int64(MaxJSONBody)
		if strings.HasSuffix(r.URL.Path, "/import-xlsx") {
			limit = MaxUploadBody
		}
		if r.ContentLength > limit {
			writeJSONError(w, http.StatusRequestEntityTooLarge,
				fmt.Sprintf("The request is too large (the limit is %d MiB).", limit>>20))
			return
		}
		if r.Body != nil {
			r.Body = http.MaxBytesReader(w, r.Body, limit)
		}
		next.ServeHTTP(w, r)
	})
}

func writeJSONError(w http.ResponseWriter, status int, message string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(map[string]string{"error": message})
}
