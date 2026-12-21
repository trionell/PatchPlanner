package middleware

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

type fakeClock struct{ t time.Time }

func (c *fakeClock) now() time.Time          { return c.t }
func (c *fakeClock) advance(d time.Duration) { c.t = c.t.Add(d) }

func limiterAt(burst int, perMinute float64) (*Limiter, *fakeClock) {
	clock := &fakeClock{t: time.Date(2026, 12, 21, 12, 0, 0, 0, time.UTC)}
	l := NewLimiter(burst, perMinute)
	l.now = clock.now
	return l, clock
}

func TestLimiterBurstThenRefusal(t *testing.T) {
	l, _ := limiterAt(3, 60)
	for i := range 3 {
		if ok, _ := l.Allow("a"); !ok {
			t.Fatalf("request %d of the burst was refused", i+1)
		}
	}
	ok, wait := l.Allow("a")
	if ok {
		t.Fatal("the request after the burst was allowed")
	}
	if wait != time.Second {
		t.Errorf("wait = %v, want 1s at 60 per minute", wait)
	}
}

func TestLimiterRefills(t *testing.T) {
	l, clock := limiterAt(2, 60)
	l.Allow("a")
	l.Allow("a")
	if ok, _ := l.Allow("a"); ok {
		t.Fatal("expected the bucket to be empty")
	}
	clock.advance(1 * time.Second)
	if ok, _ := l.Allow("a"); !ok {
		t.Error("one second at 60 per minute must refill one token")
	}
	if ok, _ := l.Allow("a"); ok {
		t.Error("and only one")
	}
	clock.advance(time.Hour)
	l.Allow("a")
	l.Allow("a")
	if ok, _ := l.Allow("a"); ok {
		t.Error("a long wait must refill only up to the burst")
	}
}

func TestLimiterKeysAreIndependent(t *testing.T) {
	l, _ := limiterAt(1, 1)
	l.Allow("a")
	if ok, _ := l.Allow("a"); ok {
		t.Fatal("a should be limited")
	}
	if ok, _ := l.Allow("b"); !ok {
		t.Error("b must not share a's bucket")
	}
}

func TestLimiterSweepsIdleBuckets(t *testing.T) {
	l, clock := limiterAt(1, 60)
	l.Allow("a")
	l.Allow("b")
	clock.advance(idleBucketTTL + time.Minute)
	l.Allow("c")
	if got := l.size(); got != 1 {
		t.Errorf("buckets = %d, want only the fresh one", got)
	}
}

func TestLimitMiddlewareAnswers429(t *testing.T) {
	l, _ := limiterAt(1, 6)
	h := LimitByIP(l)(okHandler)

	req := httptest.NewRequest(http.MethodGet, "/", nil)
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusNoContent {
		t.Fatalf("first status = %d", rec.Code)
	}
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusTooManyRequests {
		t.Fatalf("second status = %d, want 429", rec.Code)
	}
	if got := rec.Header().Get("Retry-After"); got != "10" {
		t.Errorf("Retry-After = %q, want 10 at 6 per minute", got)
	}
}

func TestLimitWritesLetsReadsThrough(t *testing.T) {
	l, _ := limiterAt(1, 1)
	h := LimitWritesByUser(l)(okHandler)
	for range 5 {
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/", nil))
		if rec.Code != http.StatusNoContent {
			t.Fatalf("a GET was limited: %d", rec.Code)
		}
	}
}

func TestClientIP(t *testing.T) {
	tests := []struct {
		name, remote, realIP, want string
	}{
		{"direct client", "203.0.113.7:5000", "", "203.0.113.7"},
		{"spoofed header from outside is ignored", "203.0.113.7:5000", "198.51.100.1", "203.0.113.7"},
		{"nginx on loopback forwards the real client", "127.0.0.1:41000", "198.51.100.1", "198.51.100.1"},
		{"ipv6 loopback", "[::1]:41000", "198.51.100.2", "198.51.100.2"},
		{"loopback without the header", "127.0.0.1:41000", "", "127.0.0.1"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodGet, "/", nil)
			req.RemoteAddr = tt.remote
			if tt.realIP != "" {
				req.Header.Set("X-Real-IP", tt.realIP)
			}
			if got := ClientIP(req); got != tt.want {
				t.Errorf("ClientIP = %q, want %q", got, tt.want)
			}
		})
	}
}
