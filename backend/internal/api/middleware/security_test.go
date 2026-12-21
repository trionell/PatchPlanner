package middleware

import (
	"bytes"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// chain builds the same outer stack cmd/main.go does, around next.
func chain(t *testing.T, next http.Handler) http.Handler {
	t.Helper()
	crossOrigin, err := CrossOriginProtection("http://localhost:5173")
	if err != nil {
		t.Fatal(err)
	}
	return SecurityHeaders(crossOrigin(BodyLimit(next)))
}

var okHandler = http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
	w.WriteHeader(http.StatusNoContent)
})

func TestSecurityHeadersOnEveryResponse(t *testing.T) {
	handlers := map[string]http.Handler{
		"success":   okHandler,
		"not found": http.NotFoundHandler(),
		"error": http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			http.Error(w, "boom", http.StatusInternalServerError)
		}),
	}
	for name, h := range handlers {
		t.Run(name, func(t *testing.T) {
			rec := httptest.NewRecorder()
			chain(t, h).ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/", nil))
			want := map[string]string{
				"Content-Security-Policy": contentSecurityPolicy,
				"X-Content-Type-Options":  "nosniff",
				"Referrer-Policy":         "strict-origin-when-cross-origin",
				"X-Frame-Options":         "DENY",
			}
			for k, v := range want {
				if got := rec.Header().Get(k); got != v {
					t.Errorf("%s = %q, want %q", k, got, v)
				}
			}
		})
	}
}

func TestSecurityHeadersOnARefusal(t *testing.T) {
	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPost, "/api/v1/events", strings.NewReader("{}"))
	req.Header.Set("Sec-Fetch-Site", "cross-site")
	chain(t, okHandler).ServeHTTP(rec, req)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("status = %d, want 403", rec.Code)
	}
	if rec.Header().Get("Content-Security-Policy") == "" {
		t.Error("a refusal must carry the security headers too")
	}
}

func TestHSTSOnlyOverHTTPS(t *testing.T) {
	secure := httptest.NewRequest(http.MethodGet, "/", nil)
	secure.Header.Set("X-Forwarded-Proto", "https")
	rec := httptest.NewRecorder()
	chain(t, okHandler).ServeHTTP(rec, secure)
	if got := rec.Header().Get("Strict-Transport-Security"); !strings.Contains(got, "max-age=31536000") {
		t.Errorf("HSTS over https = %q, want a one-year max-age", got)
	}

	rec = httptest.NewRecorder()
	chain(t, okHandler).ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/", nil))
	if got := rec.Header().Get("Strict-Transport-Security"); got != "" {
		t.Errorf("HSTS over plain http = %q, want none", got)
	}
}

func TestCrossOriginWrites(t *testing.T) {
	tests := []struct {
		name    string
		method  string
		headers map[string]string
		want    int
	}{
		{"forged form post from another site", http.MethodPost, map[string]string{"Sec-Fetch-Site": "cross-site"}, http.StatusForbidden},
		{"another origin, older browser", http.MethodDelete, map[string]string{"Origin": "https://evil.example"}, http.StatusForbidden},
		{"the app's own write", http.MethodPost, map[string]string{"Sec-Fetch-Site": "same-origin", "Origin": "http://example.com"}, http.StatusNoContent},
		{"not a browser", http.MethodPatch, nil, http.StatusNoContent},
		{"the dev frontend through the Vite proxy", http.MethodPut, map[string]string{"Origin": "http://localhost:5173", "Sec-Fetch-Site": "same-site"}, http.StatusNoContent},
		{"a cross-site read is not a write", http.MethodGet, map[string]string{"Sec-Fetch-Site": "cross-site"}, http.StatusNoContent},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			req := httptest.NewRequest(tt.method, "http://example.com/api/v1/events", strings.NewReader("{}"))
			for k, v := range tt.headers {
				req.Header.Set(k, v)
			}
			rec := httptest.NewRecorder()
			chain(t, okHandler).ServeHTTP(rec, req)
			if rec.Code != tt.want {
				t.Errorf("status = %d, want %d", rec.Code, tt.want)
			}
		})
	}
}

func TestBodyLimit(t *testing.T) {
	readAll := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if _, err := io.ReadAll(r.Body); err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})

	t.Run("an oversized JSON body is 413 before it is read", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodPost, "/api/v1/events", bytes.NewReader(make([]byte, 2<<20)))
		rec := httptest.NewRecorder()
		chain(t, readAll).ServeHTTP(rec, req)
		if rec.Code != http.StatusRequestEntityTooLarge {
			t.Errorf("status = %d, want 413", rec.Code)
		}
	})

	t.Run("the upload takes up to 5 MiB", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodPost, "/api/v1/inventories/1/import-xlsx", bytes.NewReader(make([]byte, 4<<20)))
		rec := httptest.NewRecorder()
		chain(t, readAll).ServeHTTP(rec, req)
		if rec.Code != http.StatusNoContent {
			t.Errorf("status = %d, want 204", rec.Code)
		}
	})

	t.Run("the upload refuses more than 5 MiB", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodPost, "/api/v1/inventories/1/import-xlsx", bytes.NewReader(make([]byte, 6<<20)))
		rec := httptest.NewRecorder()
		chain(t, readAll).ServeHTTP(rec, req)
		if rec.Code != http.StatusRequestEntityTooLarge {
			t.Errorf("status = %d, want 413", rec.Code)
		}
	})

	t.Run("a chunked body is never read past the limit", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodPost, "/api/v1/events", io.NopCloser(bytes.NewReader(make([]byte, 2<<20))))
		req.ContentLength = -1
		rec := httptest.NewRecorder()
		chain(t, readAll).ServeHTTP(rec, req)
		if rec.Code != http.StatusBadRequest {
			t.Errorf("status = %d, want the handler's 400 from a capped read", rec.Code)
		}
	})
}
