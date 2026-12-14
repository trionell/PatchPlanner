package api

import (
	"fmt"
	"net/http"
	"reflect"
	"testing"

	"github.com/trionell/patchplanner/internal/domain"
)

func TestMoveInputSource(t *testing.T) {
	server, _ := newTestServer(t)
	eventID := seedEvent(t, server.URL)
	otherID := seedEvent(t, server.URL)
	add := func(event int64, name string) int64 {
		status, raw := doJSON(t, http.MethodPost, fmt.Sprintf("%s/events/%d/input-sources", server.URL, event), map[string]any{
			"name": name, "kind": "line", "connector_type": "xlr", "width": "mono",
		})
		if status != http.StatusCreated {
			t.Fatalf("POST source: status %d body %s", status, raw)
		}
		return decodeJSON[domain.InputSource](t, raw).ID
	}
	patch := func() audioPatchResponse {
		_, raw := doJSON(t, http.MethodGet, fmt.Sprintf("%s/events/%d/audio-patch", server.URL, eventID), nil)
		return decodeJSON[audioPatchResponse](t, raw)
	}
	want := func(names ...string) {
		t.Helper()
		got := []string{}
		for _, source := range patch().InputSources {
			got = append(got, source.Name)
		}
		if !reflect.DeepEqual(got, names) {
			t.Errorf("order = %v, want %v", got, names)
		}
	}
	move := func(id int64, before any, wantStatus int) {
		t.Helper()
		status, raw := doJSON(t, http.MethodPost, fmt.Sprintf("%s/events/%d/input-sources/%d/move", server.URL, eventID, id), map[string]any{"before_id": before})
		if status != wantStatus {
			t.Errorf("move: status %d body %s, want %d", status, raw, wantStatus)
		}
	}

	kick, snare, bass := add(eventID, "Kick"), add(eventID, "Snare"), add(eventID, "Bass")
	foreign := add(otherID, "Foreign")
	status, raw := doJSON(t, http.MethodPost, fmt.Sprintf("%s/events/%d/input-channels", server.URL, eventID), map[string]any{"channel_number": 1, "channel_name": "Kick"})
	if status != http.StatusCreated {
		t.Fatalf("POST channel: status %d body %s", status, raw)
	}
	channel := decodeJSON[domain.InputChannel](t, raw)
	status, raw = doJSON(t, http.MethodPost, fmt.Sprintf("%s/events/%d/input-cables", server.URL, eventID), map[string]any{
		"from_kind": "source", "from_id": kick, "from_port": 0, "to_kind": "channel", "to_id": channel.ID, "to_port": 0,
	})
	if status != http.StatusCreated {
		t.Fatalf("POST cable: status %d body %s", status, raw)
	}
	before := patch()

	want("Kick", "Snare", "Bass")
	move(kick, bass, http.StatusNoContent)
	want("Snare", "Kick", "Bass")
	move(snare, nil, http.StatusNoContent)
	want("Kick", "Bass", "Snare")
	move(snare, kick, http.StatusNoContent)
	want("Snare", "Kick", "Bass")

	// Refusals leave the order alone.
	move(kick, int64(9999), http.StatusConflict)
	move(kick, foreign, http.StatusConflict)
	move(kick, kick, http.StatusBadRequest)
	move(foreign, kick, http.StatusNotFound)
	want("Snare", "Kick", "Bass")

	after := patch()
	if !reflect.DeepEqual(before.InputCables, after.InputCables) || !reflect.DeepEqual(before.InputChannels, after.InputChannels) {
		t.Error("a move changed a cable or a channel")
	}

	// Editing a source keeps its place, and a new one goes last.
	source := after.InputSources[0]
	source.Name = "Snare top"
	if status, raw := doJSON(t, http.MethodPatch, fmt.Sprintf("%s/events/%d/input-sources/%d", server.URL, eventID, snare), source); status != http.StatusOK {
		t.Fatalf("PATCH source: status %d body %s", status, raw)
	}
	add(eventID, "Keys")
	want("Snare top", "Kick", "Bass", "Keys")
}
