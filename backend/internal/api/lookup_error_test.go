package api

import (
	"fmt"
	"net/http"
	"testing"

	"github.com/trionell/patchplanner/internal/domain"
)

// TestFailedLookupIsNotAMissingRow: a lookup the database could not do is a
// 500, which the log and the alert see. Only a row that is not there is a 4xx.
func TestFailedLookupIsNotAMissingRow(t *testing.T) {
	server, database := newTestServer(t)
	eventID := seedEvent(t, server.URL)
	base := fmt.Sprintf("%s/events/%d", server.URL, eventID)
	do := func(method, url string, payload any) (int, []byte) { return doJSON(t, method, url, payload) }
	id := func(query string) int64 {
		t.Helper()
		var v int64
		if err := database.QueryRow(query).Scan(&v); err != nil {
			t.Fatalf("%s: %v", query, err)
		}
		return v
	}

	inventoryID := id(`SELECT inventory_id FROM events`)
	status, raw := do(http.MethodPost, base+"/stage-plots", map[string]any{"name": "Main"})
	if status != http.StatusCreated {
		t.Fatalf("create plot: %d %s", status, raw)
	}
	plot := fmt.Sprintf("%s/stage-plots/%d", base, decodeJSON[domain.StagePlot](t, raw).ID)
	status, raw = do(http.MethodPost, plot+"/measurements", map[string]any{
		"layer_id": id(`SELECT id FROM stage_plot_layers`), "view": "top", "type": "aligned",
		"from": map[string]any{"u_cm": 0, "v_cm": 0}, "to": map[string]any{"u_cm": 100, "v_cm": 0}})
	if status != http.StatusCreated {
		t.Fatalf("create measurement: %d %s", status, raw)
	}
	measurementID := decodeJSON[domain.StagePlotMeasurement](t, raw).ID
	result, err := database.Exec(`INSERT INTO audio_patch_outputs (event_id, output_number, output_name, output_type, width, console_id)
		VALUES (?, 1, 'LR', 'foh', 'stereo', (SELECT id FROM event_consoles))`, eventID)
	if err != nil {
		t.Fatal(err)
	}
	outputID, _ := result.LastInsertId()
	fedBy := fmt.Sprintf("%s/audio-outputs/%d/fed-by", base, outputID)

	for _, c := range []struct {
		what, method, url string
		payload           any
		// missing is the answer to an id that names nothing.
		missing int
		// Renaming a column only this lookup reads makes it fail, and nothing
		// before it.
		table, column string
	}{
		{"inventory access", http.MethodGet, server.URL + "/inventories/%d", nil, http.StatusNotFound, "inventories", "source_filename"},
		{"the event's inventory", http.MethodGet, base + "/inventory", nil, 0, "inventories", "source_filename"},
		{"inventory of the event", http.MethodGet, base + "/inventory/categories", nil, 0, "events", "notes"},
		{"measurement", http.MethodPatch, plot + "/measurements/%d", map[string]any{"note": "x"}, http.StatusNotFound, "stage_plot_measurements", "note"},
		{"input cable leg", http.MethodPost, base + "/input-cables/%d/land", map[string]any{}, http.StatusNotFound, "input_cables", "shape"},
		{"output cable leg", http.MethodPost, base + "/output-cables/%d/land", map[string]any{}, http.StatusNotFound, "output_cables", "shape"},
		{"fed by a mix", http.MethodPut, fedBy, map[string]any{"src_kind": "mix", "src_id": 99999}, http.StatusBadRequest, "desk_mixes", "color"},
		{"fed by a channel", http.MethodPut, fedBy, map[string]any{"src_kind": "channel", "src_id": 99999}, http.StatusBadRequest, "input_channels", "color"},
		{"the new event's catalog", http.MethodPost, server.URL + "/events", map[string]any{"name": "x", "inventoryId": 99999}, http.StatusBadRequest, "inventories", "source_filename"},
	} {
		at := func(id int64) string {
			if c.missing == http.StatusNotFound {
				return fmt.Sprintf(c.url, id)
			}
			return c.url
		}
		if c.missing != 0 {
			if status, raw := do(c.method, at(99999), c.payload); status != c.missing {
				t.Errorf("%s, missing: %d %s, want %d", c.what, status, raw, c.missing)
			}
		}
		existing := map[string]int64{"inventories": inventoryID, "stage_plot_measurements": measurementID}[c.table]
		rename := func(from, to string) {
			t.Helper()
			if _, err := database.Exec(`ALTER TABLE ` + c.table + ` RENAME COLUMN ` + from + ` TO ` + to); err != nil {
				t.Fatal(err)
			}
		}
		rename(c.column, "gone")
		if status, raw := do(c.method, at(existing), c.payload); status != http.StatusInternalServerError {
			t.Errorf("%s, database failing: %d %s, want 500", c.what, status, raw)
		}
		rename("gone", c.column)
	}
}
