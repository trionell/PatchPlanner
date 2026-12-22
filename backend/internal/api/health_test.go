package api

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestHealthFollowsTheDatabase(t *testing.T) {
	database := openMigratedTestDB(t)
	status := func() int {
		rec := httptest.NewRecorder()
		NewHealthHandler(database).ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/health", nil))
		return rec.Code
	}
	if got := status(); got != http.StatusOK {
		t.Fatalf("with a database: %d", got)
	}
	_ = database.Close()
	if got := status(); got != http.StatusServiceUnavailable {
		t.Fatalf("without a database: %d", got)
	}
}
