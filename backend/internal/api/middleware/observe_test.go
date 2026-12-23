package middleware

import (
	"bytes"
	"fmt"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"
	"github.com/trionell/patchplanner/internal/logscrub"
)

// observed is a router shaped like cmd/main.go's: the observer outermost, an
// API mounted under /api/v1, and a NotFound that serves the frontend.
func observed(t *testing.T) (http.Handler, *Observer, *bytes.Buffer) {
	t.Helper()
	var log bytes.Buffer
	o := NewObserver(slog.New(slog.NewTextHandler(&log, nil)))
	api := chi.NewRouter()
	api.Get("/invites/{token}", okHandler)
	api.Get("/broken", func(w http.ResponseWriter, _ *http.Request) {
		WriteServerError(w, http.StatusInternalServerError, "database is locked")
	})
	api.Get("/panics", func(http.ResponseWriter, *http.Request) { panic("secret detail") })
	api.Get("/panics-late", func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte("half"))
		panic("late")
	})
	r := chi.NewRouter()
	r.Use(o.Handler)
	r.Get("/health", okHandler)
	r.Mount("/api/v1", api)
	r.NotFound(okHandler)
	return r, o, &log
}

func get(h http.Handler, method, path string) *httptest.ResponseRecorder {
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(method, path, nil))
	return rec
}

func metrics(o *Observer) string {
	return get(o.MetricsHandler(), http.MethodGet, "/metrics").Body.String()
}

func TestObserverLogsThePatternAndNeverThePath(t *testing.T) {
	h, o, log := observed(t)
	get(h, http.MethodGet, "/api/v1/invites/s3cret?also=s3cret")
	if !strings.Contains(log.String(), "route=/api/v1/invites/{token}") {
		t.Errorf("no route pattern in %q", log)
	}
	if strings.Contains(log.String()+metrics(o), "s3cret") {
		t.Error("the token reached the log or the metrics")
	}
}

func TestObserverIsQuietAboutHealthAndStatic(t *testing.T) {
	h, _, log := observed(t)
	get(h, http.MethodGet, "/health")
	get(h, http.MethodGet, "/events/7")
	if log.Len() != 0 {
		t.Errorf("unexpected log: %s", log)
	}
}

func TestObserverLogsTheCauseOfAServerError(t *testing.T) {
	h, o, log := observed(t)
	if !strings.Contains(metrics(o), "patchplanner_http_server_errors_total 0") {
		t.Error("the error counter must exist at 0 before the first error, or the alert misses it")
	}
	if rec := get(h, http.MethodGet, "/api/v1/broken"); strings.TrimSpace(rec.Body.String()) != `{"error":"`+ServerErrorMessage+`"}` {
		t.Errorf("the client got %s", rec.Body)
	}
	for _, want := range []string{"level=ERROR", "status=500", "route=/api/v1/broken", "database is locked"} {
		if !strings.Contains(log.String(), want) {
			t.Errorf("%q is missing from %q", want, log)
		}
	}
	if want := `patchplanner_http_requests_total{method="GET",route="/api/v1/broken",status="500"} 1`; !strings.Contains(metrics(o), want) {
		t.Errorf("no %s", want)
	}
	if !strings.Contains(metrics(o), "patchplanner_http_server_errors_total 1") {
		t.Error("the error was not counted")
	}
}

func TestObserverScrubsAddressesInsideAJSONError(t *testing.T) {
	var log bytes.Buffer
	o := NewObserver(slog.New(logscrub.NewHandler(&log)))
	r := chi.NewRouter()
	r.Use(o.Handler)
	r.Get("/api/v1/broken", func(w http.ResponseWriter, _ *http.Request) {
		writeJSONError(w, http.StatusInternalServerError, "read tcp 10.0.0.1:7331->203.0.113.7:5000: reset\n198.51.100.4 anna@example.com")
	})
	get(r, http.MethodGet, "/api/v1/broken")
	for _, leak := range []string{"10.0.0.1", "203.0.113.7", "198.51.100.4", "example.com"} {
		if strings.Contains(log.String(), leak) {
			t.Errorf("%s reached the log: %s", leak, log.String())
		}
	}
	if !strings.Contains(log.String(), "read tcp") {
		t.Errorf("the cause is missing: %s", log.String())
	}
}

func TestObserverLogsARefusalFromBeforeRouting(t *testing.T) {
	var log bytes.Buffer
	o := NewObserver(slog.New(slog.NewTextHandler(&log, nil)))
	r := chi.NewRouter()
	r.Use(o.Handler, func(http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusForbidden) })
	})
	r.Get("/", okHandler)
	get(r, http.MethodPost, "/api/v1/invites/s3cret")
	if !strings.Contains(log.String(), "route=/api/* status=403") || strings.Contains(log.String(), "s3cret") {
		t.Errorf("got %q", log.String())
	}
}

func TestObserverTurnsAPanicInto500(t *testing.T) {
	h, o, log := observed(t)
	rec := get(h, http.MethodGet, "/api/v1/panics")
	if rec.Code != http.StatusInternalServerError || strings.Contains(rec.Body.String(), "secret detail") {
		t.Errorf("got %d %s", rec.Code, rec.Body)
	}
	if !strings.Contains(log.String(), "secret detail") || !strings.Contains(log.String(), "observe_test.go") {
		t.Errorf("the panic or its stack is not in the log: %s", log)
	}
	if !strings.Contains(metrics(o), `route="/api/v1/panics",status="500"} 1`) {
		t.Error("the panic was not counted as a 500")
	}
}

func TestObserverCutsAResponseThatPanickedHalfway(t *testing.T) {
	h, o, _ := observed(t)
	func() {
		defer func() {
			if got := recover(); got != http.ErrAbortHandler {
				t.Errorf("recovered %v, want ErrAbortHandler", got)
			}
		}()
		get(h, http.MethodGet, "/api/v1/panics-late")
	}()
	if !strings.Contains(metrics(o), `route="/api/v1/panics-late",status="500"} 1`) {
		t.Error("the panic was not counted as a 500")
	}
}

func TestClientsCannotMakeTimeSeries(t *testing.T) {
	h, o, _ := observed(t)
	count := func() int { return strings.Count(metrics(o), "patchplanner_") }
	visit := func(from, to int) {
		for i := from; i < to; i++ {
			get(h, http.MethodGet, fmt.Sprintf("/made-up/%d", i))
			get(h, http.MethodGet, fmt.Sprintf("/api/v1/made-up/%d", i))
			get(h, fmt.Sprintf("VERB%d", i), "/api/v1/broken")
		}
	}
	visit(0, 1)
	before := count()
	visit(1, 50)
	if after := count(); after != before {
		t.Errorf("series went from %d to %d", before, after)
	}
}

func TestCheckLoopback(t *testing.T) {
	for addr, ok := range map[string]bool{
		"127.0.0.1:9100": true, "[::1]:9100": true, "localhost:9100": true,
		":9100": false, "0.0.0.0:9100": false, "10.0.0.4:9100": false, "example.com:9100": false, "9100": false,
	} {
		if err := CheckLoopback(addr); (err == nil) != ok {
			t.Errorf("CheckLoopback(%q) = %v", addr, err)
		}
	}
}

type wrapped struct{ http.ResponseWriter }

func (w wrapped) Unwrap() http.ResponseWriter { return w.ResponseWriter }

func TestObserverGetsTheCauseThroughAWrappedWriter(t *testing.T) {
	var log bytes.Buffer
	o := NewObserver(slog.New(slog.NewTextHandler(&log, nil)))
	h := o.Handler(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		WriteServerError(wrapped{w}, http.StatusInternalServerError, "disk is full")
	}))
	r := chi.NewRouter()
	r.Mount("/", h)
	get(r, http.MethodGet, "/api/v1/x")
	if !strings.Contains(log.String(), "disk is full") {
		t.Errorf("the cause is missing: %s", log.String())
	}
}

func TestObserverLogsTheBodyWhenNoCauseIsReported(t *testing.T) {
	var log bytes.Buffer
	o := NewObserver(slog.New(slog.NewTextHandler(&log, nil)))
	r := chi.NewRouter()
	r.Use(o.Handler)
	r.Get("/health", func(w http.ResponseWriter, _ *http.Request) {
		writeJSONError(w, http.StatusServiceUnavailable, "database unavailable")
	})
	get(r, http.MethodGet, "/health")
	if !strings.Contains(log.String(), "database unavailable") {
		t.Errorf("the cause is missing: %s", log.String())
	}
}
