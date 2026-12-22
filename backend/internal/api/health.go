package api

import (
	"context"
	"database/sql"
	"log/slog"
	"net/http"
	"time"
)

// NewHealthHandler answers 200 only when the database answers a query. The
// outside uptime check and the deploy script both read it, and a process that
// cannot reach its data is not up to either of them.
func NewHealthHandler(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
		defer cancel()
		var version int
		if err := db.QueryRowContext(ctx, `SELECT version FROM schema_migrations`).Scan(&version); err != nil {
			slog.Error("health check could not query the database", slog.Any("error", err))
			writeJSON(w, http.StatusServiceUnavailable, map[string]string{"status": "database unavailable"})
			return
		}
		writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	}
}
