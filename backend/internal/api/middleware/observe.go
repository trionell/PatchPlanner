package middleware

import (
	"encoding/json"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"runtime/debug"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/prometheus/client_golang/prometheus"
	"github.com/prometheus/client_golang/prometheus/collectors"
	"github.com/prometheus/client_golang/prometheus/promhttp"
)

// maxLoggedError bounds how much of a cause, or of a failed response's body,
// reaches the log.
const maxLoggedError = 1 << 10

// Observer logs and counts requests. Neither the log nor a metric label ever
// holds a request path: paths carry invite tokens, and a client could make up
// a new time series with each one.
type Observer struct {
	logger   *slog.Logger
	registry *prometheus.Registry
	requests *prometheus.CounterVec
	// failures repeats the 5xx part of requests without labels. A labelled series
	// first appears at 1, and increase() cannot see that step, so an alert on
	// requests would miss the first error on every route.
	failures prometheus.Counter
	duration *prometheus.HistogramVec
}

func NewObserver(logger *slog.Logger) *Observer {
	o := &Observer{
		logger:   logger,
		registry: prometheus.NewRegistry(),
		requests: prometheus.NewCounterVec(prometheus.CounterOpts{
			Name: "patchplanner_http_requests_total",
			Help: "Requests answered, by method, route pattern and status.",
		}, []string{"method", "route", "status"}),
		failures: prometheus.NewCounter(prometheus.CounterOpts{
			Name: "patchplanner_http_server_errors_total",
			Help: "Requests answered with a 5xx status.",
		}),
		duration: prometheus.NewHistogramVec(prometheus.HistogramOpts{
			Name:    "patchplanner_http_request_duration_seconds",
			Help:    "Time to answer a request. Per-route times are in the log.",
			Buckets: []float64{.005, .025, .1, .25, .5, 1, 2.5, 5, 10, 30},
		}, []string{"method"}),
	}
	o.registry.MustRegister(o.requests, o.failures, o.duration,
		collectors.NewGoCollector(),
		collectors.NewProcessCollector(collectors.ProcessCollectorOpts{}))
	return o
}

// MetricsHandler serves the metrics. It belongs on a loopback listener, never
// on the public router: see CheckLoopback.
func (o *Observer) MetricsHandler() http.Handler {
	return promhttp.HandlerFor(o.registry, promhttp.HandlerOpts{})
}

// Handler must be the outermost middleware on the root router, so that it sees
// the refusals of every other layer. chi fills in the route pattern while it
// routes, so the pattern is read after next returns.
func (o *Observer) Handler(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		rec := &recorder{ResponseWriter: w}
		defer func() {
			recovered := recover()
			// net/http's own way to abort a response; it is not a failure.
			if recovered == http.ErrAbortHandler {
				panic(recovered)
			}
			headersSent := rec.status != 0
			if recovered != nil {
				o.logger.Error("panic", slog.String("panic", fmt.Sprint(recovered)),
					slog.String("stack", string(debug.Stack())))
				if !headersSent {
					writeJSONError(rec, http.StatusInternalServerError, ServerErrorMessage)
				}
				rec.status = http.StatusInternalServerError
			}
			o.record(r, rec, time.Since(start))
			if recovered != nil && headersSent {
				// Half a response is out. Cut the connection, so the client
				// does not take it for a whole one.
				panic(http.ErrAbortHandler)
			}
		}()
		next.ServeHTTP(rec, r)
	})
}

func (o *Observer) record(r *http.Request, rec *recorder, took time.Duration) {
	status := rec.status
	if status == 0 {
		status = http.StatusOK
	}
	method, route := methodLabel(r.Method), routeLabel(r)
	o.requests.WithLabelValues(method, route, strconv.Itoa(status)).Inc()
	o.duration.WithLabelValues(method).Observe(took.Seconds())

	attrs := []any{
		slog.String("method", method),
		slog.String("route", route),
		slog.Int("status", status),
		slog.Int64("ms", took.Milliseconds()),
	}
	switch {
	case status >= 500:
		o.failures.Inc()
		o.logger.Error("request failed", append(attrs, slog.String("error", rec.cause()))...)
	case strings.HasPrefix(route, "/api/"):
		o.logger.Info("request", attrs...)
	}
}

func routeLabel(r *http.Request) string {
	if pattern := chi.RouteContext(r.Context()).RoutePattern(); pattern != "" {
		return pattern
	}
	// Refused before routing: another site's write, or a body over the limit.
	if strings.HasPrefix(r.URL.Path, "/api/") {
		return "/api/*"
	}
	return "static"
}

func methodLabel(method string) string {
	switch method {
	case http.MethodGet, http.MethodHead, http.MethodPost, http.MethodPut,
		http.MethodPatch, http.MethodDelete, http.MethodOptions:
		return method
	}
	return "other"
}

// recorder notes the status and what the log says of a 5xx: the cause reported
// through SetErrorCause, or else the start of the body, for an answer that
// did not come through it.
type recorder struct {
	http.ResponseWriter
	status   int
	failure  []byte
	reported string
}

func (rec *recorder) WriteHeader(status int) {
	// A 1xx is followed by the real status.
	if rec.status == 0 && status >= 200 {
		rec.status = status
	}
	rec.ResponseWriter.WriteHeader(status)
}

func (rec *recorder) Write(b []byte) (int, error) {
	if rec.status == 0 {
		rec.status = http.StatusOK
	}
	if room := maxLoggedError - len(rec.failure); rec.status >= 500 && room > 0 {
		rec.failure = append(rec.failure, b[:min(room, len(b))]...)
	}
	return rec.ResponseWriter.Write(b)
}

// cause is the reported one, else the message inside the JSON error, else the
// body as it is. Decoding
// matters for more than looks: JSON escapes hide addresses from the scrubber.
func (rec *recorder) cause() string {
	if rec.reported != "" {
		return rec.reported
	}
	var body struct {
		Error string `json:"error"`
	}
	if json.Unmarshal(rec.failure, &body) == nil && body.Error != "" {
		return body.Error
	}
	return strings.TrimSpace(string(rec.failure))
}

// Unwrap lets http.ResponseController reach the real writer.
func (rec *recorder) Unwrap() http.ResponseWriter { return rec.ResponseWriter }

// CheckLoopback refuses a listen address other machines could reach.
func CheckLoopback(addr string) error {
	host, _, err := net.SplitHostPort(addr)
	if err != nil {
		return err
	}
	if ip := net.ParseIP(host); host != "localhost" && (ip == nil || !ip.IsLoopback()) {
		return fmt.Errorf("%q is not a loopback address; use localhost", addr)
	}
	return nil
}
