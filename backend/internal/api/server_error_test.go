package api

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"
	"github.com/trionell/patchplanner/internal/api/middleware"
	"github.com/trionell/patchplanner/internal/domain"
)

// TestServerErrorKeepsItsCauseToTheLog: when the database fails, the client
// gets one general sentence and the request log gets the whole error (D13).
func TestServerErrorKeepsItsCauseToTheLog(t *testing.T) {
	database := openMigratedTestDB(t)
	token := seedSession(t, database)
	var log bytes.Buffer
	handler := middleware.NewObserver(slog.New(slog.NewTextHandler(&log, nil))).
		Handler(NewRouter(database, testAuthConfig(), unlimited()))
	do := func(method, path string, payload any) *httptest.ResponseRecorder {
		t.Helper()
		body, err := json.Marshal(payload)
		if err != nil {
			t.Fatal(err)
		}
		req := httptest.NewRequest(method, path, bytes.NewReader(body))
		req.AddCookie(&http.Cookie{Name: middleware.SessionCookieName, Value: token})
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		return rec
	}
	created := func(rec *httptest.ResponseRecorder) []byte {
		t.Helper()
		if rec.Code != http.StatusCreated {
			t.Fatalf("setup: %d %s", rec.Code, rec.Body)
		}
		return rec.Body.Bytes()
	}

	var inventoryID int64
	if err := database.QueryRow(`SELECT id FROM inventories`).Scan(&inventoryID); err != nil {
		t.Fatal(err)
	}
	event := decodeJSON[domain.Event](t, created(do(http.MethodPost, "/events", map[string]any{"name": "Gig", "inventoryId": inventoryID})))
	base := fmt.Sprintf("/events/%d", event.ID)
	plotAt := func(name string) (string, int64) {
		plot := decodeJSON[domain.StagePlot](t, created(do(http.MethodPost, base+"/stage-plots", map[string]any{"name": name})))
		var layer int64
		if err := database.QueryRow(`SELECT id FROM stage_plot_layers WHERE plot_id = ?`, plot.ID).Scan(&layer); err != nil {
			t.Fatal(err)
		}
		return fmt.Sprintf("%s/stage-plots/%d", base, plot.ID), layer
	}
	plot, layer := plotAt("Main")
	_, otherLayer := plotAt("Other")
	element := map[string]any{"layer_id": layer, "kind": "shape", "shape_kind": "rect", "width_cm": 100, "depth_cm": 100}
	measurement := map[string]any{"layer_id": layer, "view": "top", "type": "aligned",
		"from": map[string]any{"u_cm": 0, "v_cm": 0}, "to": map[string]any{"u_cm": 100, "v_cm": 0}}
	elementPath := fmt.Sprintf("%s/elements/%d", plot, decodeJSON[domain.StagePlotElement](t, created(do(http.MethodPost, plot+"/elements", element))).ID)
	measurementPath := fmt.Sprintf("%s/measurements/%d", plot, decodeJSON[domain.StagePlotMeasurement](t, created(do(http.MethodPost, plot+"/measurements", measurement))).ID)

	// A layer the plot does not have is the request's fault, and says so.
	for _, bad := range []int64{otherLayer, 99999, 0} {
		for _, c := range []struct {
			method, path string
			base         map[string]any
		}{
			{http.MethodPost, plot + "/elements", element}, {http.MethodPatch, elementPath, nil},
			{http.MethodPost, plot + "/measurements", measurement}, {http.MethodPatch, measurementPath, nil},
		} {
			payload := map[string]any{}
			for k, v := range c.base {
				payload[k] = v
			}
			payload["layer_id"] = bad
			if rec := do(c.method, c.path, payload); rec.Code != http.StatusBadRequest || !strings.Contains(rec.Body.String(), "layer") {
				t.Errorf("%s %s with layer %d: %d %s", c.method, c.path, bad, rec.Code, rec.Body)
			}
		}
	}

	for _, statement := range []string{
		`CREATE TRIGGER e1 BEFORE INSERT ON stage_plot_elements BEGIN SELECT RAISE(ABORT, 'boom'); END`,
		`CREATE TRIGGER e2 BEFORE UPDATE ON stage_plot_elements BEGIN SELECT RAISE(ABORT, 'boom'); END`,
		`CREATE TRIGGER m1 BEFORE INSERT ON stage_plot_measurements BEGIN SELECT RAISE(ABORT, 'boom'); END`,
		`CREATE TRIGGER m2 BEFORE UPDATE ON stage_plot_measurements BEGIN SELECT RAISE(ABORT, 'boom'); END`,
		`DROP TABLE desk_routes`,
	} {
		if _, err := database.Exec(statement); err != nil {
			t.Fatal(err)
		}
	}
	want := `{"error":"` + middleware.ServerErrorMessage + `"}`
	for _, c := range []struct {
		method, path string
		payload      any
		cause        string
	}{
		{http.MethodPost, plot + "/elements", element, "boom"},
		{http.MethodPatch, elementPath, map[string]any{"x_cm": 5}, "boom"},
		{http.MethodPost, plot + "/measurements", measurement, "boom"},
		{http.MethodPatch, measurementPath, map[string]any{"note": "x"}, "boom"},
		{http.MethodGet, base + "/audio-patch", nil, "no such table: desk_routes"},
	} {
		log.Reset()
		rec := do(c.method, c.path, c.payload)
		if rec.Code != http.StatusInternalServerError || strings.TrimSpace(rec.Body.String()) != want {
			t.Errorf("%s %s: %d %s", c.method, c.path, rec.Code, rec.Body)
		}
		if !strings.Contains(log.String(), c.cause) {
			t.Errorf("%s %s: the cause is not in the log: %s", c.method, c.path, log.String())
		}
	}

	// A cause that used to be lost: the handler sent a fixed text instead.
	if _, err := database.Exec(`DROP TABLE terms_acceptances`); err != nil {
		t.Fatal(err)
	}
	log.Reset()
	if rec := do(http.MethodGet, "/auth/me", nil); strings.TrimSpace(rec.Body.String()) != want || !strings.Contains(log.String(), "no such table: terms_acceptances") {
		t.Errorf("/auth/me: %d %s, log %s", rec.Code, rec.Body, log.String())
	}

	// The session lookup fails before any handler runs.
	_ = database.Close()
	log.Reset()
	rec := do(http.MethodGet, base, nil)
	if rec.Code != http.StatusInternalServerError || strings.TrimSpace(rec.Body.String()) != want || !strings.Contains(log.String(), "database is closed") {
		t.Errorf("closed database: %d %s, log %s", rec.Code, rec.Body, log.String())
	}
}

// TestWriteFailureKeepsItsOwnSentence: a text written for the user is sent as
// it is, and its cause is logged.
func TestWriteFailureKeepsItsOwnSentence(t *testing.T) {
	var log bytes.Buffer
	router := chi.NewRouter()
	router.Get("/x", func(w http.ResponseWriter, _ *http.Request) {
		writeFailure(w, "Nothing was downloaded; try again.", errors.New("disk is full"))
	})
	handler := middleware.NewObserver(slog.New(slog.NewTextHandler(&log, nil))).Handler(router)
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/x", nil))
	if rec.Code != http.StatusInternalServerError || !strings.Contains(rec.Body.String(), "Nothing was downloaded") || strings.Contains(rec.Body.String(), "disk") {
		t.Errorf("got %d %s", rec.Code, rec.Body)
	}
	if !strings.Contains(log.String(), "disk is full") {
		t.Errorf("the cause is not in the log: %s", log.String())
	}
}
