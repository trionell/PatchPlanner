package api

import (
	"fmt"
	"net/http"
	"reflect"
	"testing"

	"github.com/trionell/patchplanner/internal/domain"
)

func TestHiddenPorts(t *testing.T) {
	server, database := newTestServer(t)
	item := seedItem(t, database, "Amp", 4, 10)
	eventID := seedEvent(t, server.URL)
	otherID := seedEvent(t, server.URL)
	post := func(event int64, path string, body any, want int) []byte {
		t.Helper()
		status, raw := doJSON(t, http.MethodPost, fmt.Sprintf("%s/events/%d/%s", server.URL, event, path), body)
		if status != want {
			t.Fatalf("POST %s: status %d body %s, want %d", path, status, raw, want)
		}
		return raw
	}
	ports := func(side string, numbers ...int) []map[string]any {
		out := []map[string]any{}
		for _, number := range numbers {
			out = append(out, map[string]any{"side": side, "port": number})
		}
		return out
	}
	set := func(graph, kind string, id int64, hidden bool, list []map[string]any, want int) {
		t.Helper()
		post(eventID, "hidden-ports", map[string]any{"graph": graph, "kind": kind, "ref_id": id, "hidden": hidden, "ports": list}, want)
	}
	want := func(list ...string) {
		t.Helper()
		_, raw := doJSON(t, http.MethodGet, fmt.Sprintf("%s/events/%d/audio-patch", server.URL, eventID), nil)
		got := []string{}
		for _, port := range decodeJSON[audioPatchResponse](t, raw).HiddenPorts {
			got = append(got, fmt.Sprintf("%s %s %s %d", port.Graph, port.Kind, port.Side, port.Port))
		}
		if list == nil {
			list = []string{}
		}
		if !reflect.DeepEqual(got, list) {
			t.Errorf("hidden = %v, want %v", got, list)
		}
	}
	remove := func(path string) {
		t.Helper()
		if status, raw := doJSON(t, http.MethodDelete, fmt.Sprintf("%s/events/%d/%s", server.URL, eventID, path), nil); status >= 300 {
			t.Fatalf("DELETE %s: status %d body %s", path, status, raw)
		}
	}

	box := decodeJSON[domain.Stagebox](t, post(eventID, "stageboxes", map[string]any{"name": "SB", "input_count": 8, "output_count": 8, "connection_type": "analog"}, http.StatusCreated))
	foreign := decodeJSON[domain.Stagebox](t, post(otherID, "stageboxes", map[string]any{"name": "SB", "input_count": 8, "output_count": 8, "connection_type": "analog"}, http.StatusCreated))
	source := decodeJSON[domain.InputSource](t, post(eventID, "input-sources", map[string]any{"name": "Kick", "kind": "line", "connector_type": "xlr", "width": "mono"}, http.StatusCreated))
	cable := func(port int) domain.InputCable {
		t.Helper()
		return decodeJSON[domain.InputCable](t, post(eventID, "input-cables", map[string]any{
			"from_kind": "source", "from_id": source.ID, "from_port": 0, "to_kind": "stagebox", "to_id": box.ID, "to_port": port,
		}, http.StatusCreated))
	}

	want()
	cable(0)
	// The patched jack is skipped, and hiding twice is hiding once.
	set("input", "stagebox", box.ID, true, ports("both", 0, 1, 2), http.StatusNoContent)
	set("input", "stagebox", box.ID, true, ports("both", 2, 3), http.StatusNoContent)
	set("output", "stagebox", box.ID, true, ports("both", 0), http.StatusNoContent)
	want("input stagebox both 1", "input stagebox both 2", "input stagebox both 3", "output stagebox both 0")
	set("input", "stagebox", box.ID, false, ports("both", 1), http.StatusNoContent)
	want("input stagebox both 2", "input stagebox both 3", "output stagebox both 0")

	// Patching shows it, on that graph, and it stays when the cable goes.
	made := cable(2)
	remove(fmt.Sprintf("input-cables/%d", made.ID))
	want("input stagebox both 3", "output stagebox both 0")

	// Dragging the box or changing its count keeps the marks.
	if status, raw := doJSON(t, http.MethodPatch, fmt.Sprintf("%s/events/%d/stageboxes/%d", server.URL, eventID, box.ID), map[string]any{"input_position_x": 40, "input_count": 2}); status != http.StatusOK {
		t.Fatalf("PATCH stagebox: status %d body %s", status, raw)
	}
	want("input stagebox both 3", "output stagebox both 0")

	// A device's sides are its own, links included; a cable clears its two ends only.
	device := func(name string) domain.OutputDevice {
		return decodeJSON[domain.OutputDevice](t, post(eventID, "output-devices", map[string]any{"name": name, "inventory_item_id": item, "input_port_count": 2, "output_port_count": 2, "link_port_count": 2, "input_connector_type": "xlr", "output_connector_type": "xlr", "link_connector_type": "xlr"}, http.StatusCreated))
	}
	amp, sub := device("Amp"), device("Sub")
	set("output", "device", amp.ID, true, append(append(ports("in", 0), ports("out", 0)...), ports("link", 0, 1)...), http.StatusNoContent)
	set("output", "device", sub.ID, true, ports("in", 0, 1), http.StatusNoContent)
	post(eventID, "output-cables", map[string]any{"from_kind": "device_link", "from_id": amp.ID, "from_port": 0, "to_kind": "device", "to_id": sub.ID, "to_port": 1}, http.StatusCreated)
	want("input stagebox both 3", "output device in 0", "output device link 1", "output device out 0", "output device in 0", "output stagebox both 0")

	// A jack with a cable on its from side only, and a link with one, are patched too.
	channel := decodeJSON[domain.InputChannel](t, post(eventID, "input-channels", map[string]any{"channel_number": 1, "channel_name": "Kick"}, http.StatusCreated))
	multi := decodeJSON[domain.StageMulti](t, post(eventID, "stage-multis", map[string]any{"name": "Multi", "channels": 8, "connector_type": "xlr"}, http.StatusCreated))
	post(eventID, "input-cables", map[string]any{"from_kind": "stage_multi", "from_id": multi.ID, "from_port": 0, "to_kind": "channel", "to_id": channel.ID, "to_port": 0}, http.StatusCreated)
	set("input", "stage_multi", multi.ID, true, ports("both", 0, 1), http.StatusNoContent)
	set("output", "device", amp.ID, true, ports("link", 0), http.StatusNoContent)
	di := decodeJSON[domain.InputDevice](t, post(eventID, "input-devices", map[string]any{"name": "DI", "inventory_item_id": item, "input_port_count": 2, "output_port_count": 2, "input_connector_type": "xlr", "output_connector_type": "xlr"}, http.StatusCreated))
	set("input", "device", di.ID, true, ports("in", 1), http.StatusNoContent)
	want("input device in 1", "input stage_multi both 1", "input stagebox both 3", "output device in 0", "output device link 1", "output device out 0", "output device in 0", "output stagebox both 0")

	// Refusals.
	set("input", "stagebox", foreign.ID, true, ports("both", 1), http.StatusNotFound)
	set("input", "stagebox", box.ID, true, ports("in", 1), http.StatusBadRequest)
	set("input", "stagebox", box.ID, true, ports("both", -1), http.StatusBadRequest)
	set("input", "device", amp.ID, true, ports("link", 0), http.StatusBadRequest)
	set("output", "console_aux", 1, true, ports("both", 0), http.StatusBadRequest)
	set("input", "source", source.ID, true, ports("both", 0), http.StatusBadRequest)
	set("sideways", "stagebox", box.ID, true, ports("both", 0), http.StatusBadRequest)

	remove(fmt.Sprintf("output-devices/%d", amp.ID))
	remove(fmt.Sprintf("output-devices/%d", sub.ID))
	remove(fmt.Sprintf("stageboxes/%d", box.ID))
	remove(fmt.Sprintf("stage-multis/%d", multi.ID))
	remove(fmt.Sprintf("input-devices/%d", di.ID))
	want()
}

func TestDeletingADeskForgetsItsHiddenJacks(t *testing.T) {
	server, _ := newTestServer(t)
	eventID := seedEvent(t, server.URL)
	url := fmt.Sprintf("%s/events/%d", server.URL, eventID)
	read := func() audioPatchResponse {
		_, raw := doJSON(t, http.MethodGet, url+"/audio-patch", nil)
		return decodeJSON[audioPatchResponse](t, raw)
	}
	desk := read().Consoles[0]
	for _, kind := range []string{"console_local", "console_aux"} {
		if status, raw := doJSON(t, http.MethodPost, url+"/hidden-ports", map[string]any{
			"graph": "input", "kind": kind, "ref_id": desk.ID, "hidden": true, "ports": []map[string]any{{"side": "both", "port": 1}},
		}); status != http.StatusNoContent {
			t.Fatalf("hide on %s: status %d body %s", kind, status, raw)
		}
	}
	if got := len(read().HiddenPorts); got != 2 {
		t.Fatalf("hidden = %d, want 2", got)
	}
	if status, raw := doJSON(t, http.MethodDelete, fmt.Sprintf("%s/consoles/%d", url, desk.ID), nil); status >= 300 {
		t.Fatalf("DELETE console: status %d body %s", status, raw)
	}
	if got := read().HiddenPorts; len(got) != 0 {
		t.Errorf("hidden = %+v after the desk was deleted", got)
	}
}
