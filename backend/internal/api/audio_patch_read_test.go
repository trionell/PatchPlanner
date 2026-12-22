package api

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/go-chi/chi/v5"
)

// TestAudioPatchLoadsWhileAnotherWrites: loading the patch only reads, so it
// answers while another connection holds the write lock (D11). The handler is
// called without the sign-in middleware, which has a write of its own.
func TestAudioPatchLoadsWhileAnotherWrites(t *testing.T) {
	server, database := newTestServer(t)
	eventID := seedEvent(t, server.URL)

	tx, err := database.Begin()
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	if _, err := tx.Exec(`UPDATE events SET notes = 'held' WHERE id = ?`, eventID); err != nil {
		t.Fatal(err)
	}

	router := chi.NewRouter()
	router.Get("/events/{eventID}/audio-patch", AudioPatchHandler{DB: database}.getAudioPatch)
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, fmt.Sprintf("/events/%d/audio-patch", eventID), nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("GET audio-patch during a write: %d %s", rec.Code, rec.Body)
	}
}
