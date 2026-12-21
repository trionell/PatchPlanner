package middleware

import (
	"fmt"
	"math"
	"net"
	"net/http"
	"strconv"
	"sync"
	"time"
)

// Limiter is a token bucket per key, held in memory. There is one process, so
// one map is the whole state; a restart forgets it, which only ever errs
// towards letting a request through.
type Limiter struct {
	rate  float64 // tokens per second
	burst float64
	now   func() time.Time

	mu        sync.Mutex
	buckets   map[string]*bucket
	lastSweep time.Time
}

type bucket struct {
	tokens float64
	seen   time.Time
}

// idleBucketTTL is how long a full, untouched bucket is kept. A bucket that
// has refilled holds nothing a new one would not, so dropping it is free and
// keeps memory proportional to recent clients rather than every IP ever seen.
const idleBucketTTL = 10 * time.Minute

// NewLimiter allows burst requests at once, refilling at perMinute.
func NewLimiter(burst int, perMinute float64) *Limiter {
	return &Limiter{
		rate:    perMinute / 60,
		burst:   float64(burst),
		now:     time.Now,
		buckets: map[string]*bucket{},
	}
}

// Allow takes a token for key. When none is left it returns false and how
// long until the next one.
func (l *Limiter) Allow(key string) (bool, time.Duration) {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := l.now()
	l.sweep(now)

	b, ok := l.buckets[key]
	if !ok {
		b = &bucket{tokens: l.burst, seen: now}
		l.buckets[key] = b
	}
	b.tokens = math.Min(l.burst, b.tokens+now.Sub(b.seen).Seconds()*l.rate)
	b.seen = now
	if b.tokens >= 1 {
		b.tokens--
		return true, 0
	}
	wait := time.Duration((1 - b.tokens) / l.rate * float64(time.Second))
	return false, wait
}

func (l *Limiter) sweep(now time.Time) {
	if now.Sub(l.lastSweep) < time.Minute {
		return
	}
	l.lastSweep = now
	for key, b := range l.buckets {
		if now.Sub(b.seen) > idleBucketTTL {
			delete(l.buckets, key)
		}
	}
}

// size is for tests.
func (l *Limiter) size() int {
	l.mu.Lock()
	defer l.mu.Unlock()
	return len(l.buckets)
}

// LimitByIP limits every request by client IP.
func LimitByIP(l *Limiter) func(http.Handler) http.Handler {
	return limit(l, func(r *http.Request) string { return ClientIP(r) }, nil)
}

// LimitByUser limits every request by the signed-in user. It must run behind
// RequireAuth.
func LimitByUser(l *Limiter) func(http.Handler) http.Handler {
	return limit(l, userKey, nil)
}

// LimitWritesByUser limits the signed-in user's state-changing requests and
// lets reads through untouched: reads are cheap, and the reads that are not
// (the exports) carry a limiter of their own.
func LimitWritesByUser(l *Limiter) func(http.Handler) http.Handler {
	return limit(l, userKey, func(r *http.Request) bool { return mutatingMethods[r.Method] })
}

func userKey(r *http.Request) string {
	user, _ := UserFromContext(r.Context())
	return strconv.FormatInt(user.ID, 10)
}

func limit(l *Limiter, key func(*http.Request) string, applies func(*http.Request) bool) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if applies != nil && !applies(r) {
				next.ServeHTTP(w, r)
				return
			}
			if ok, wait := l.Allow(key(r)); !ok {
				// At least 1: float drift can leave a bucket a hair under one
				// token, and "retry in 0 seconds" would invite a hot loop.
				seconds := max(1, int(math.Ceil(wait.Seconds())))
				w.Header().Set("Retry-After", strconv.Itoa(seconds))
				writeJSONError(w, http.StatusTooManyRequests,
					fmt.Sprintf("Too many requests. Wait %d seconds and try again.", seconds))
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}

// ClientIP is the connection's address, or X-Real-IP when the connection
// comes from loopback, where nginx runs. X-Forwarded-For is never read: a
// client can put anything at its front.
func ClientIP(r *http.Request) string {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		host = r.RemoteAddr
	}
	if ip := net.ParseIP(host); ip != nil && ip.IsLoopback() {
		if real := r.Header.Get("X-Real-IP"); real != "" {
			return real
		}
	}
	return host
}
