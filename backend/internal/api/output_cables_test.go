package api

import (
	"fmt"
	"net/http"
	"strings"
	"testing"

	"github.com/trionell/patchplanner/internal/domain"
)

// TestOutputCableRoundTrip covers Slice 11 US1 end to end through the real
// HTTP API: a cable from the mixer into a device, then onward from that
// device into a second device, round-trips through both the create
// response and GET /audio-patch; every port/endpoint/FR-013 validation
// rule rejects bad payloads with the right status code; PATCH only ever
// touches cable_item_id.
func TestOutputCableRoundTrip(t *testing.T) {
	server, database := newTestServer(t)
	eventID := seedEvent(t, server.URL)
	otherEventID := seedEvent(t, server.URL)
	cable := seedItem(t, database, "Speakon Cable", 10, 25)
	ampItem := seedItem(t, database, "Amp", 2, 400)
	speakerItem := seedItem(t, database, "Speaker", 4, 500)

	outputsURL := fmt.Sprintf("%s/events/%d/audio-outputs", server.URL, eventID)
	devicesURL := fmt.Sprintf("%s/events/%d/output-devices", server.URL, eventID)
	cablesURL := fmt.Sprintf("%s/events/%d/output-cables", server.URL, eventID)

	status, raw := doJSON(t, http.MethodPost, outputsURL, map[string]any{"output_number": 1, "output_type": "foh", "width": "mono"})
	if status != http.StatusCreated {
		t.Fatalf("POST output: status %d body %s", status, raw)
	}
	output := decodeJSON[domain.AudioPatchOutput](t, raw)

	status, raw = doJSON(t, http.MethodPost, devicesURL, map[string]any{
		"name": "Amp", "inventory_item_id": ampItem, "input_port_count": 1, "input_connector_type": "xlr", "output_port_count": 1, "output_connector_type": "speakon",
	})
	if status != http.StatusCreated {
		t.Fatalf("POST amp device: status %d body %s", status, raw)
	}
	amp := decodeJSON[domain.OutputDevice](t, raw)

	status, raw = doJSON(t, http.MethodPost, devicesURL, map[string]any{
		"name": "Speaker", "inventory_item_id": speakerItem, "input_port_count": 1, "input_connector_type": "speakon",
	})
	if status != http.StatusCreated {
		t.Fatalf("POST speaker device: status %d body %s", status, raw)
	}
	speaker := decodeJSON[domain.OutputDevice](t, raw)

	// The desk never reaches the amp directly (device-jacks): it routes to a
	// stagebox send, and a cable leaves the stagebox's jack.
	if status, raw = doJSON(t, http.MethodPost, cablesURL, map[string]any{
		"from_kind": "mixer", "from_id": output.ID, "from_port": 0,
		"to_kind": "device", "to_id": amp.ID, "to_port": 0,
	}); status != http.StatusConflict || !strings.Contains(string(raw), "only through LOCAL or a stagebox") {
		t.Errorf("mixer->amp: status %d body %s, want 409", status, raw)
	}
	status, raw = doJSON(t, http.MethodPost, fmt.Sprintf("%s/events/%d/stageboxes", server.URL, eventID), map[string]any{"name": "SB FOH", "output_count": 2})
	if status != http.StatusCreated {
		t.Fatalf("POST send stagebox: status %d body %s", status, raw)
	}
	send := decodeJSON[domain.Stagebox](t, raw)
	if status, raw = doJSON(t, http.MethodPost, cablesURL, map[string]any{
		"from_kind": "mixer", "from_id": output.ID, "from_port": 0,
		"to_kind": "stagebox", "to_id": send.ID, "to_port": 0,
	}); status != http.StatusCreated {
		t.Fatalf("POST mixer->send: status %d body %s", status, raw)
	}
	status, raw = doJSON(t, http.MethodPost, cablesURL, map[string]any{
		"from_kind": "stagebox", "from_id": send.ID, "from_port": 0,
		"to_kind": "device", "to_id": amp.ID, "to_port": 0,
	})
	if status != http.StatusCreated {
		t.Fatalf("POST stagebox->amp cable: status %d body %s", status, raw)
	}
	boxToAmp := decodeJSON[domain.OutputCable](t, raw)
	if boxToAmp.FromKind != "stagebox" || boxToAmp.ToKind != "device" || boxToAmp.ToID != amp.ID || boxToAmp.CableItemID != nil {
		t.Errorf("stagebox->amp cable = %+v, want no cable item picked yet", boxToAmp)
	}

	// amp -> speaker, with a catalog cable pick.
	status, raw = doJSON(t, http.MethodPost, cablesURL, map[string]any{
		"from_kind": "device", "from_id": amp.ID, "from_port": 0,
		"to_kind": "device", "to_id": speaker.ID, "to_port": 0, "cable_item_id": cable,
	})
	if status != http.StatusCreated {
		t.Fatalf("POST amp->speaker cable: status %d body %s", status, raw)
	}
	ampToSpeaker := decodeJSON[domain.OutputCable](t, raw)
	if ampToSpeaker.CableItemID == nil || *ampToSpeaker.CableItemID != cable {
		t.Errorf("amp->speaker cable = %+v, want cable item %d", ampToSpeaker, cable)
	}

	// All three cables show up in GET /audio-patch.
	status, raw = doJSON(t, http.MethodGet, fmt.Sprintf("%s/events/%d/audio-patch", server.URL, eventID), nil)
	if status != http.StatusOK {
		t.Fatalf("GET patch: status %d body %s", status, raw)
	}
	patch := decodeJSON[struct {
		OutputCables []domain.OutputCable `json:"output_cables"`
	}](t, raw)
	if len(patch.OutputCables) != 3 {
		t.Fatalf("audio-patch output_cables = %+v, want 3", patch.OutputCables)
	}

	// Out-of-bounds port index (amp only has 1 output port, index 0).
	if status, raw = doJSON(t, http.MethodPost, cablesURL, map[string]any{
		"from_kind": "device", "from_id": amp.ID, "from_port": 1,
		"to_kind": "device", "to_id": speaker.ID, "to_port": 0,
	}); status != http.StatusBadRequest {
		t.Errorf("out-of-bounds from_port: status %d body %s, want 400", status, raw)
	}

	// Port already in use (stagebox jack 1 already feeds the amp).
	if status, raw = doJSON(t, http.MethodPost, cablesURL, map[string]any{
		"from_kind": "stagebox", "from_id": send.ID, "from_port": 0,
		"to_kind": "device", "to_id": speaker.ID, "to_port": 0,
	}); status != http.StatusConflict {
		t.Errorf("from port already in use: status %d body %s, want 409", status, raw)
	}
	status, raw = doJSON(t, http.MethodPost, devicesURL, map[string]any{
		"name": "Amp 2", "inventory_item_id": ampItem, "output_port_count": 1, "output_connector_type": "speakon",
	})
	if status != http.StatusCreated {
		t.Fatalf("POST amp2 device: status %d body %s", status, raw)
	}
	amp2 := decodeJSON[domain.OutputDevice](t, raw)
	if status, raw = doJSON(t, http.MethodPost, cablesURL, map[string]any{
		"from_kind": "device", "from_id": amp2.ID, "from_port": 0,
		"to_kind": "device", "to_id": speaker.ID, "to_port": 0,
	}); status != http.StatusConflict {
		t.Errorf("to port already in use: status %d body %s, want 409", status, raw)
	}

	// to_kind of mixer/stagebox is never valid (no input side to target).
	if status, raw = doJSON(t, http.MethodPost, cablesURL, map[string]any{
		"from_kind": "device", "from_id": amp.ID, "from_port": 0,
		"to_kind": "mixer", "to_id": output.ID, "to_port": 0,
	}); status != http.StatusBadRequest {
		t.Errorf("to_kind=mixer: status %d body %s, want 400", status, raw)
	}

	status, raw = doJSON(t, http.MethodPost, fmt.Sprintf("%s/events/%d/stageboxes", server.URL, eventID), map[string]any{"name": "SB A", "connection_type": "analog"})
	if status != http.StatusCreated {
		t.Fatalf("POST stagebox: status %d body %s", status, raw)
	}
	sb := decodeJSON[domain.Stagebox](t, raw)
	if status, raw = doJSON(t, http.MethodPost, cablesURL, map[string]any{
		"from_kind": "device", "from_id": amp.ID, "from_port": 0,
		"to_kind": "stagebox", "to_id": sb.ID, "to_port": 0,
	}); status != http.StatusConflict {
		t.Errorf("device into a stagebox's sends: status %d body %s, want 409", status, raw)
	}

	// FR-013: cable_item_id must be null for a cable into a stage multi.
	status, raw = doJSON(t, http.MethodPost, fmt.Sprintf("%s/events/%d/stage-multis", server.URL, eventID), map[string]any{"name": "Multi 1", "channels": 8, "returns": 8, "connector_type": "xlr"})
	if status != http.StatusCreated {
		t.Fatalf("POST stage multi: status %d body %s", status, raw)
	}
	multi := decodeJSON[domain.StageMulti](t, raw)
	if status, raw = doJSON(t, http.MethodPost, cablesURL, map[string]any{
		"from_kind": "device", "from_id": amp2.ID, "from_port": 0,
		"to_kind": "stage_multi", "to_id": multi.ID, "to_port": 0, "cable_item_id": cable,
	}); status != http.StatusBadRequest {
		t.Errorf("cable_item_id against stage_multi to_kind: status %d body %s, want 400", status, raw)
	}
	// The same connection with no cable_item_id succeeds.
	if status, raw = doJSON(t, http.MethodPost, cablesURL, map[string]any{
		"from_kind": "device", "from_id": amp2.ID, "from_port": 0,
		"to_kind": "stage_multi", "to_id": multi.ID, "to_port": 0,
	}); status != http.StatusCreated {
		t.Errorf("cable into stage multi with no item: status %d body %s, want 201", status, raw)
	}

	// A reference belonging to another event is rejected.
	if status, raw = doJSON(t, http.MethodPost, cablesURL, map[string]any{
		"from_kind": "mixer", "from_id": otherEventID, "from_port": 0,
		"to_kind": "stagebox", "to_id": send.ID, "to_port": 1,
	}); status != http.StatusBadRequest {
		t.Errorf("foreign from_id: status %d body %s, want 400", status, raw)
	}

	// PATCH only ever changes cable_item_id; ports/kinds are untouched.
	newCable := seedItem(t, database, "Speakon Cable 2", 10, 30)
	status, raw = doJSON(t, http.MethodPatch, fmt.Sprintf("%s/%d", cablesURL, ampToSpeaker.ID), map[string]any{"cable_item_id": newCable})
	if status != http.StatusOK {
		t.Fatalf("PATCH cable: status %d body %s", status, raw)
	}
	patched := decodeJSON[domain.OutputCable](t, raw)
	if patched.CableItemID == nil || *patched.CableItemID != newCable {
		t.Errorf("patched cable item = %v, want %d", patched.CableItemID, newCable)
	}
	if patched.FromKind != ampToSpeaker.FromKind || patched.FromID != ampToSpeaker.FromID || patched.FromPort != ampToSpeaker.FromPort ||
		patched.ToKind != ampToSpeaker.ToKind || patched.ToID != ampToSpeaker.ToID || patched.ToPort != ampToSpeaker.ToPort {
		t.Errorf("PATCH changed endpoints: before %+v after %+v", ampToSpeaker, patched)
	}

	// DELETE removes only that cable.
	if status, raw = doJSON(t, http.MethodDelete, fmt.Sprintf("%s/%d", cablesURL, boxToAmp.ID), nil); status != http.StatusNoContent {
		t.Fatalf("DELETE cable: status %d body %s", status, raw)
	}
	status, raw = doJSON(t, http.MethodGet, fmt.Sprintf("%s/events/%d/audio-patch", server.URL, eventID), nil)
	if status != http.StatusOK {
		t.Fatalf("GET patch after delete: status %d body %s", status, raw)
	}
	afterDelete := decodeJSON[struct {
		OutputCables []domain.OutputCable `json:"output_cables"`
	}](t, raw)
	for _, c := range afterDelete.OutputCables {
		if c.ID == boxToAmp.ID {
			t.Errorf("deleted cable still present: %+v", c)
		}
	}
}

// TestStageMultiIndependentChannels covers Slice 11 US2: a stage multi's
// channels each connect independently — different sources, different
// destinations — with its own built-in wiring never prompting for a
// cable pick or adding a rental line, while the multi's own existing
// rental line (from the pre-existing stageboxes/stage_multis rental arm)
// is unaffected.
func TestStageMultiIndependentChannels(t *testing.T) {
	server, database := newTestServer(t)
	eventID := seedEvent(t, server.URL)
	multiItem := seedItem(t, database, "Multikabel 24/4", 2, 300)
	speakerItem := seedItem(t, database, "Speaker", 4, 500)
	monitorItem := seedItem(t, database, "Monitor", 4, 450)
	inputCable := seedItem(t, database, "Sneaky input cable", 10, 20)

	outputsURL := fmt.Sprintf("%s/events/%d/audio-outputs", server.URL, eventID)
	devicesURL := fmt.Sprintf("%s/events/%d/output-devices", server.URL, eventID)
	cablesURL := fmt.Sprintf("%s/events/%d/output-cables", server.URL, eventID)

	status, raw := doJSON(t, http.MethodPost, fmt.Sprintf("%s/events/%d/stage-multis", server.URL, eventID), map[string]any{
		"name": "Multi 1", "channels": 8, "returns": 8, "connector_type": "xlr", "inventory_item_id": multiItem,
	})
	if status != http.StatusCreated {
		t.Fatalf("POST stage multi: status %d body %s", status, raw)
	}
	multi := decodeJSON[domain.StageMulti](t, raw)

	status, raw = doJSON(t, http.MethodPost, fmt.Sprintf("%s/events/%d/stageboxes", server.URL, eventID), map[string]any{
		"name": "SB A", "connection_type": "analog", "output_count": 4,
	})
	if status != http.StatusCreated {
		t.Fatalf("POST stagebox: status %d body %s", status, raw)
	}
	sb := decodeJSON[domain.Stagebox](t, raw)

	status, raw = doJSON(t, http.MethodPost, outputsURL, map[string]any{"output_number": 1, "output_type": "foh", "width": "mono"})
	if status != http.StatusCreated {
		t.Fatalf("POST output: status %d body %s", status, raw)
	}
	output := decodeJSON[domain.AudioPatchOutput](t, raw)

	status, raw = doJSON(t, http.MethodPost, devicesURL, map[string]any{
		"name": "Speaker", "inventory_item_id": speakerItem, "input_port_count": 1, "input_connector_type": "speakon",
	})
	if status != http.StatusCreated {
		t.Fatalf("POST speaker device: status %d body %s", status, raw)
	}
	speaker := decodeJSON[domain.OutputDevice](t, raw)

	status, raw = doJSON(t, http.MethodPost, devicesURL, map[string]any{
		"name": "Monitor", "inventory_item_id": monitorItem, "input_port_count": 1, "input_connector_type": "speakon",
	})
	if status != http.StatusCreated {
		t.Fatalf("POST monitor device: status %d body %s", status, raw)
	}
	monitor := decodeJSON[domain.OutputDevice](t, raw)

	// The desk reaches a multi only through a box (device-jacks).
	if status, raw = doJSON(t, http.MethodPost, cablesURL, map[string]any{
		"from_kind": "mixer", "from_id": output.ID, "from_port": 0,
		"to_kind": "stage_multi", "to_id": multi.ID, "to_port": 0,
	}); status != http.StatusConflict {
		t.Fatalf("mixer->multi ch0: status %d body %s, want 409", status, raw)
	}
	if status, raw = doJSON(t, http.MethodPost, cablesURL, map[string]any{
		"from_kind": "mixer", "from_id": output.ID, "from_port": 0,
		"to_kind": "stagebox", "to_id": sb.ID, "to_port": 1,
	}); status != http.StatusCreated {
		t.Fatalf("mixer->stagebox send 2: status %d body %s", status, raw)
	}
	// Channel 0: stagebox out 2 -> multi input 0 (a cable_item_id sent here
	// must be rejected, FR-013), multi output 0 -> speaker.
	if status, raw = doJSON(t, http.MethodPost, cablesURL, map[string]any{
		"from_kind": "stagebox", "from_id": sb.ID, "from_port": 1,
		"to_kind": "stage_multi", "to_id": multi.ID, "to_port": 0, "cable_item_id": inputCable,
	}); status != http.StatusBadRequest {
		t.Fatalf("stagebox->multi ch0 with cable_item_id: status %d body %s, want 400", status, raw)
	}
	status, raw = doJSON(t, http.MethodPost, cablesURL, map[string]any{
		"from_kind": "stagebox", "from_id": sb.ID, "from_port": 1,
		"to_kind": "stage_multi", "to_id": multi.ID, "to_port": 0,
	})
	if status != http.StatusCreated {
		t.Fatalf("stagebox->multi ch0: status %d body %s", status, raw)
	}
	mixerToMulti := decodeJSON[domain.OutputCable](t, raw)
	if mixerToMulti.CableItemID != nil {
		t.Errorf("stagebox->multi ch0 cable_item_id = %v, want nil", mixerToMulti.CableItemID)
	}
	if status, raw = doJSON(t, http.MethodPost, cablesURL, map[string]any{
		"from_kind": "stage_multi", "from_id": multi.ID, "from_port": 0,
		"to_kind": "device", "to_id": speaker.ID, "to_port": 0,
	}); status != http.StatusCreated {
		t.Fatalf("multi->speaker ch0: status %d body %s", status, raw)
	}

	// Channel 1: an independent source (the stagebox) into the SAME
	// multi's different channel, with a cable_item_id also rejected, then
	// on to a different destination (the monitor).
	if status, raw = doJSON(t, http.MethodPost, cablesURL, map[string]any{
		"from_kind": "stagebox", "from_id": sb.ID, "from_port": 0,
		"to_kind": "stage_multi", "to_id": multi.ID, "to_port": 1, "cable_item_id": inputCable,
	}); status != http.StatusBadRequest {
		t.Fatalf("stagebox->multi ch1 with cable_item_id: status %d body %s, want 400", status, raw)
	}
	status, raw = doJSON(t, http.MethodPost, cablesURL, map[string]any{
		"from_kind": "stagebox", "from_id": sb.ID, "from_port": 0,
		"to_kind": "stage_multi", "to_id": multi.ID, "to_port": 1,
	})
	if status != http.StatusCreated {
		t.Fatalf("stagebox->multi ch1: status %d body %s", status, raw)
	}
	stageboxToMulti := decodeJSON[domain.OutputCable](t, raw)
	if stageboxToMulti.CableItemID != nil {
		t.Errorf("stagebox->multi ch1 cable_item_id = %v, want nil", stageboxToMulti.CableItemID)
	}
	if status, raw = doJSON(t, http.MethodPost, cablesURL, map[string]any{
		"from_kind": "stage_multi", "from_id": multi.ID, "from_port": 1,
		"to_kind": "device", "to_id": monitor.ID, "to_port": 0,
	}); status != http.StatusCreated {
		t.Fatalf("multi->monitor ch1: status %d body %s", status, raw)
	}

	// Rental: the multi's own line counts once (unchanged), speaker and
	// monitor devices each count once, and neither input-side cable
	// contributes anything (no cable item exists for either).
	status, raw = doJSON(t, http.MethodGet, fmt.Sprintf("%s/events/%d/rentals", server.URL, eventID), nil)
	if status != http.StatusOK {
		t.Fatalf("GET rentals: status %d body %s", status, raw)
	}
	summary := decodeJSON[domain.RentalSummary](t, raw)
	byID := map[int64]domain.EventRental{}
	for _, line := range summary.Items {
		byID[line.InventoryItemID] = line
	}
	if line := byID[multiItem]; line.QuantityAudio != 1 {
		t.Errorf("multi's own rental line audio=%d, want 1 (unaffected by its channels' connections)", line.QuantityAudio)
	}
	if line := byID[speakerItem]; line.QuantityAudio != 1 {
		t.Errorf("speaker device line audio=%d, want 1", line.QuantityAudio)
	}
	if line := byID[monitorItem]; line.QuantityAudio != 1 {
		t.Errorf("monitor device line audio=%d, want 1", line.QuantityAudio)
	}
	if _, found := byID[inputCable]; found {
		t.Errorf("input-side cable item unexpectedly on the rental order: %+v", byID[inputCable])
	}
}

// TestStageboxPassThroughAndMixerFanOut covers the graph-topology
// follow-up: a stagebox is a full pass-through (a channel routes into a
// specific jack with no cable pick, then a real cable carries on from
// that same jack), and a mixer port — a logical channel, not a physical
// jack — can fan out to more than one destination at once.
func TestStageboxPassThroughAndMixerFanOut(t *testing.T) {
	server, database := newTestServer(t)
	eventID := seedEvent(t, server.URL)
	speakerItem := seedItem(t, database, "Speaker", 4, 500)
	cable := seedItem(t, database, "Speakon Cable", 10, 25)

	outputsURL := fmt.Sprintf("%s/events/%d/audio-outputs", server.URL, eventID)
	devicesURL := fmt.Sprintf("%s/events/%d/output-devices", server.URL, eventID)
	cablesURL := fmt.Sprintf("%s/events/%d/output-cables", server.URL, eventID)

	status, raw := doJSON(t, http.MethodPost, outputsURL, map[string]any{"output_number": 1, "output_type": "foh", "width": "mono"})
	if status != http.StatusCreated {
		t.Fatalf("POST output: status %d body %s", status, raw)
	}
	output := decodeJSON[domain.AudioPatchOutput](t, raw)

	status, raw = doJSON(t, http.MethodPost, fmt.Sprintf("%s/events/%d/stageboxes", server.URL, eventID), map[string]any{"name": "SB A", "connection_type": "analog", "output_count": 4})
	if status != http.StatusCreated {
		t.Fatalf("POST stagebox: status %d body %s", status, raw)
	}
	sb := decodeJSON[domain.Stagebox](t, raw)

	status, raw = doJSON(t, http.MethodPost, devicesURL, map[string]any{
		"name": "Monitor", "inventory_item_id": speakerItem, "input_port_count": 1, "input_connector_type": "xlr",
	})
	if status != http.StatusCreated {
		t.Fatalf("POST device: status %d body %s", status, raw)
	}
	monitor := decodeJSON[domain.OutputDevice](t, raw)

	// Channel -> stagebox jack: a cable_item_id is rejected (FR-013, same
	// rule as a stage multi's input side).
	if status, raw = doJSON(t, http.MethodPost, cablesURL, map[string]any{
		"from_kind": "mixer", "from_id": output.ID, "from_port": 0,
		"to_kind": "stagebox", "to_id": sb.ID, "to_port": 2, "cable_item_id": cable,
	}); status != http.StatusBadRequest {
		t.Errorf("mixer->stagebox with cable_item_id: status %d body %s, want 400", status, raw)
	}
	status, raw = doJSON(t, http.MethodPost, cablesURL, map[string]any{
		"from_kind": "mixer", "from_id": output.ID, "from_port": 0,
		"to_kind": "stagebox", "to_id": sb.ID, "to_port": 2,
	})
	if status != http.StatusCreated {
		t.Fatalf("mixer->stagebox: status %d body %s", status, raw)
	}
	channelToStagebox := decodeJSON[domain.OutputCable](t, raw)
	if channelToStagebox.CableItemID != nil {
		t.Errorf("mixer->stagebox cable_item_id = %v, want nil", channelToStagebox.CableItemID)
	}

	// The same stagebox jack now carries on to a device with a real,
	// normally-picked cable.
	if status, raw = doJSON(t, http.MethodPost, cablesURL, map[string]any{
		"from_kind": "stagebox", "from_id": sb.ID, "from_port": 2,
		"to_kind": "device", "to_id": monitor.ID, "to_port": 0, "cable_item_id": cable,
	}); status != http.StatusCreated {
		t.Errorf("stagebox->device: status %d body %s", status, raw)
	}

	// The SAME mixer port also fans out to a second send — two routes from
	// one from_port, allowed only for from_kind=mixer.
	status, raw = doJSON(t, http.MethodPost, devicesURL, map[string]any{
		"name": "Local speaker", "inventory_item_id": speakerItem, "input_port_count": 1, "input_connector_type": "xlr",
	})
	if status != http.StatusCreated {
		t.Fatalf("POST second device: status %d body %s", status, raw)
	}
	localSpeaker := decodeJSON[domain.OutputDevice](t, raw)
	if status, raw = doJSON(t, http.MethodPost, cablesURL, map[string]any{
		"from_kind": "mixer", "from_id": output.ID, "from_port": 0,
		"to_kind": "stagebox", "to_id": sb.ID, "to_port": 3,
	}); status != http.StatusCreated {
		t.Errorf("mixer fan-out to a second destination: status %d body %s, want 201", status, raw)
	}
	if status, raw = doJSON(t, http.MethodPost, cablesURL, map[string]any{
		"from_kind": "stagebox", "from_id": sb.ID, "from_port": 3,
		"to_kind": "device", "to_id": localSpeaker.ID, "to_port": 0,
	}); status != http.StatusCreated {
		t.Errorf("second send on to the local speaker: status %d body %s, want 201", status, raw)
	}

	// A non-mixer from_kind stays restricted to one cable per port.
	if status, raw = doJSON(t, http.MethodPost, devicesURL, map[string]any{
		"name": "Third speaker", "inventory_item_id": speakerItem, "input_port_count": 1, "input_connector_type": "xlr",
	}); status != http.StatusCreated {
		t.Fatalf("POST third device: status %d body %s", status, raw)
	}
	thirdSpeaker := decodeJSON[domain.OutputDevice](t, raw)
	if status, raw = doJSON(t, http.MethodPost, cablesURL, map[string]any{
		"from_kind": "stagebox", "from_id": sb.ID, "from_port": 2,
		"to_kind": "device", "to_id": thirdSpeaker.ID, "to_port": 0,
	}); status != http.StatusConflict {
		t.Errorf("stagebox port reused for a second cable: status %d body %s, want 409", status, raw)
	}

	// Rental: the channel->stagebox cable contributes nothing; the
	// stagebox->device cable and both devices count normally.
	status, raw = doJSON(t, http.MethodGet, fmt.Sprintf("%s/events/%d/rentals", server.URL, eventID), nil)
	if status != http.StatusOK {
		t.Fatalf("GET rentals: status %d body %s", status, raw)
	}
	summary := decodeJSON[domain.RentalSummary](t, raw)
	byID := map[int64]domain.EventRental{}
	for _, line := range summary.Items {
		byID[line.InventoryItemID] = line
	}
	if line := byID[speakerItem]; line.QuantityAudio != 3 {
		t.Errorf("speaker device line audio=%d, want 3 (monitor + local speaker + third speaker)", line.QuantityAudio)
	}
	if line := byID[cable]; line.QuantityAudio != 1 {
		t.Errorf("cable line audio=%d, want 1 (only the stagebox->device leg)", line.QuantityAudio)
	}

	// The desk's canvas position round-trips through the console itself since
	// Slice 23 — the dedicated /output-mixer-position route is gone, along with
	// events.output_mixer_position_y, because two places storing where the desk
	// sits would drift.
	status, raw = doJSON(t, http.MethodGet, fmt.Sprintf("%s/events/%d/audio-patch", server.URL, eventID), nil)
	if status != http.StatusOK {
		t.Fatalf("GET patch: status %d body %s", status, raw)
	}
	consoles := decodeJSON[struct {
		Consoles []domain.Console `json:"consoles"`
	}](t, raw).Consoles
	if len(consoles) != 1 {
		t.Fatalf("consoles = %d, want the one backfilled by migration 042", len(consoles))
	}
	status, raw = doJSON(t, http.MethodPatch, fmt.Sprintf("%s/events/%d/consoles/%d", server.URL, eventID, consoles[0].ID), map[string]any{"position_y": 123.5})
	if status != http.StatusOK {
		t.Fatalf("PATCH console position: status %d body %s", status, raw)
	}
	status, raw = doJSON(t, http.MethodGet, fmt.Sprintf("%s/events/%d/audio-patch", server.URL, eventID), nil)
	if status != http.StatusOK {
		t.Fatalf("GET patch: status %d body %s", status, raw)
	}
	patch := decodeJSON[struct {
		Consoles []domain.Console `json:"consoles"`
	}](t, raw)
	if patch.Consoles[0].PositionY != 123.5 {
		t.Errorf("console position_y = %v, want 123.5", patch.Consoles[0].PositionY)
	}
}

// TestOutputDeviceLinkPorts covers the link-out ports follow-up: a
// destination device (0 output ports) can still declare link-out ports
// (from_kind="device_link") and daisy-chain into another destination
// device's ordinary input — e.g. sub -> sub -> top — with a link cable
// counted as a real, separately rentable cable (unlike stagebox/stage-multi
// routing), the device staying pinned as a destination regardless of its
// link ports, and shrinking link_port_count blocked while a cable still
// references the port being removed.
func TestOutputDeviceLinkPorts(t *testing.T) {
	server, database := newTestServer(t)
	eventID := seedEvent(t, server.URL)
	subItem := seedItem(t, database, "Sub", 4, 600)
	topItem := seedItem(t, database, "Top", 4, 550)
	linkCable := seedItem(t, database, "Speakon Link Cable", 10, 20)

	outputsURL := fmt.Sprintf("%s/events/%d/audio-outputs", server.URL, eventID)
	devicesURL := fmt.Sprintf("%s/events/%d/output-devices", server.URL, eventID)
	cablesURL := fmt.Sprintf("%s/events/%d/output-cables", server.URL, eventID)

	status, raw := doJSON(t, http.MethodPost, outputsURL, map[string]any{"output_number": 1, "output_type": "foh", "width": "mono"})
	if status != http.StatusCreated {
		t.Fatalf("POST output: status %d body %s", status, raw)
	}
	output := decodeJSON[domain.AudioPatchOutput](t, raw)

	status, raw = doJSON(t, http.MethodPost, devicesURL, map[string]any{
		"name": "Sub 1", "inventory_item_id": subItem, "input_port_count": 1, "input_connector_type": "speakon",
		"link_port_count": 1, "link_connector_type": "speakon",
	})
	if status != http.StatusCreated {
		t.Fatalf("POST sub1: status %d body %s", status, raw)
	}
	sub1 := decodeJSON[domain.OutputDevice](t, raw)

	status, raw = doJSON(t, http.MethodPost, devicesURL, map[string]any{
		"name": "Sub 2", "inventory_item_id": subItem, "input_port_count": 1, "input_connector_type": "speakon",
		"link_port_count": 1, "link_connector_type": "speakon",
	})
	if status != http.StatusCreated {
		t.Fatalf("POST sub2: status %d body %s", status, raw)
	}
	sub2 := decodeJSON[domain.OutputDevice](t, raw)

	status, raw = doJSON(t, http.MethodPost, devicesURL, map[string]any{
		"name": "Top", "inventory_item_id": topItem, "input_port_count": 1, "input_connector_type": "speakon",
	})
	if status != http.StatusCreated {
		t.Fatalf("POST top: status %d body %s", status, raw)
	}
	top := decodeJSON[domain.OutputDevice](t, raw)

	// desk -> sub1 (ordinary input, through a send), sub1 link-out -> sub2, sub2 link-out -> top.
	feedFromDesk(t, server.URL, eventID, output.ID, "device", sub1.ID, 0, nil)
	status, raw = doJSON(t, http.MethodPost, cablesURL, map[string]any{
		"from_kind": "device_link", "from_id": sub1.ID, "from_port": 0,
		"to_kind": "device", "to_id": sub2.ID, "to_port": 0, "cable_item_id": linkCable,
	})
	if status != http.StatusCreated {
		t.Fatalf("sub1 link->sub2: status %d body %s", status, raw)
	}
	sub1ToSub2 := decodeJSON[domain.OutputCable](t, raw)
	if sub1ToSub2.FromKind != "device_link" || sub1ToSub2.CableItemID == nil || *sub1ToSub2.CableItemID != linkCable {
		t.Errorf("sub1 link->sub2 cable = %+v, want from_kind=device_link and cable item %d", sub1ToSub2, linkCable)
	}
	if status, raw = doJSON(t, http.MethodPost, cablesURL, map[string]any{
		"from_kind": "device_link", "from_id": sub2.ID, "from_port": 0,
		"to_kind": "device", "to_id": top.ID, "to_port": 0,
	}); status != http.StatusCreated {
		t.Fatalf("sub2 link->top: status %d body %s", status, raw)
	}

	// A link port stays one-cable-per-port, unlike a mixer port.
	status, raw = doJSON(t, http.MethodPost, devicesURL, map[string]any{
		"name": "Another top", "inventory_item_id": topItem, "input_port_count": 1, "input_connector_type": "speakon",
	})
	if status != http.StatusCreated {
		t.Fatalf("POST another top: status %d body %s", status, raw)
	}
	anotherTop := decodeJSON[domain.OutputDevice](t, raw)
	if status, raw = doJSON(t, http.MethodPost, cablesURL, map[string]any{
		"from_kind": "device_link", "from_id": sub1.ID, "from_port": 0,
		"to_kind": "device", "to_id": anotherTop.ID, "to_port": 0,
	}); status != http.StatusConflict {
		t.Errorf("link port reused for a second cable: status %d body %s, want 409", status, raw)
	}

	// Shrinking link_port_count to 0 while a cable still uses port 0 is blocked.
	updateURL := fmt.Sprintf("%s/%d", devicesURL, sub1.ID)
	if status, raw = doJSON(t, http.MethodPatch, updateURL, map[string]any{
		"name": "Sub 1", "inventory_item_id": subItem, "input_port_count": 1, "input_connector_type": "speakon",
		"link_port_count": 0,
	}); status != http.StatusConflict {
		t.Errorf("shrinking link_port_count with an attached cable: status %d body %s, want 409", status, raw)
	}

	// A device stays classified as a destination (0 output ports) even
	// with link ports declared — verified indirectly via GET (no
	// output_port_count leaks a nonzero value just because links exist).
	status, raw = doJSON(t, http.MethodGet, fmt.Sprintf("%s/events/%d/audio-patch", server.URL, eventID), nil)
	if status != http.StatusOK {
		t.Fatalf("GET patch: status %d body %s", status, raw)
	}
	patch := decodeJSON[struct {
		OutputDevices []domain.OutputDevice `json:"output_devices"`
	}](t, raw)
	for _, d := range patch.OutputDevices {
		if d.ID == sub1.ID && d.OutputPortCount != 0 {
			t.Errorf("sub1 output_port_count = %d, want 0 (link ports must not affect it)", d.OutputPortCount)
		}
	}

	// Rental: the link cable counts once (a real physical run), same as
	// any other device-to-device cable.
	status, raw = doJSON(t, http.MethodGet, fmt.Sprintf("%s/events/%d/rentals", server.URL, eventID), nil)
	if status != http.StatusOK {
		t.Fatalf("GET rentals: status %d body %s", status, raw)
	}
	summary := decodeJSON[domain.RentalSummary](t, raw)
	byID := map[int64]domain.EventRental{}
	for _, line := range summary.Items {
		byID[line.InventoryItemID] = line
	}
	if line := byID[linkCable]; line.QuantityAudio != 1 {
		t.Errorf("link cable line audio=%d, want 1", line.QuantityAudio)
	}
	if line := byID[subItem]; line.QuantityAudio != 2 {
		t.Errorf("sub device line audio=%d, want 2", line.QuantityAudio)
	}
}

// stage-multi-returns: an output cable lands only on a return, an input cable
// still on a channel, and a negative return count never saves.
func TestStageMultiReturnsBoundOutputCables(t *testing.T) {
	server, database := newTestServer(t)
	eventID := seedEvent(t, server.URL)
	wedgeItem := seedItem(t, database, "Wedge", 2, 400)
	multisURL := fmt.Sprintf("%s/events/%d/stage-multis", server.URL, eventID)

	if status, raw := doJSON(t, http.MethodPost, multisURL, map[string]any{"name": "Bad", "channels": 24, "returns": -1}); status != http.StatusBadRequest {
		t.Fatalf("POST negative returns: status %d body %s, want 400", status, raw)
	}
	status, raw := doJSON(t, http.MethodPost, multisURL, map[string]any{"name": "Loom", "channels": 24, "returns": 8})
	if status != http.StatusCreated {
		t.Fatalf("POST 24/8 multi: status %d body %s", status, raw)
	}
	multi := decodeJSON[domain.StageMulti](t, raw)
	if multi.Returns != 8 {
		t.Fatalf("created returns = %d, want 8", multi.Returns)
	}
	multi.Returns = -2
	if status, raw = doJSON(t, http.MethodPatch, fmt.Sprintf("%s/%d", multisURL, multi.ID), multi); status != http.StatusBadRequest {
		t.Fatalf("PATCH negative returns: status %d body %s, want 400", status, raw)
	}

	status, raw = doJSON(t, http.MethodPost, fmt.Sprintf("%s/events/%d/output-devices", server.URL, eventID), map[string]any{"name": "Wedge", "inventory_item_id": wedgeItem, "input_port_count": 1, "input_connector_type": "speakon"})
	if status != http.StatusCreated {
		t.Fatalf("POST device: status %d body %s", status, raw)
	}
	wedge := decodeJSON[domain.OutputDevice](t, raw)

	cablesURL := fmt.Sprintf("%s/events/%d/output-cables", server.URL, eventID)
	for port, want := range map[int]int{7: http.StatusCreated, 8: http.StatusBadRequest} {
		if status, raw := doJSON(t, http.MethodPost, cablesURL, map[string]any{
			"from_kind": "stage_multi", "from_id": multi.ID, "from_port": port,
			"to_kind": "device", "to_id": wedge.ID, "to_port": 0,
		}); status != want {
			t.Errorf("output cable from return index %d: status %d body %s, want %d", port, status, raw, want)
		}
	}

	// Ret 8 is patched now, so the count can't drop under it; above it is fine.
	multi.Returns = 7
	if status, raw = doJSON(t, http.MethodPatch, fmt.Sprintf("%s/%d", multisURL, multi.ID), multi); status != http.StatusConflict {
		t.Errorf("PATCH returns under a patched return: status %d body %s, want 409", status, raw)
	}
	multi.Returns = 10
	if status, raw = doJSON(t, http.MethodPatch, fmt.Sprintf("%s/%d", multisURL, multi.ID), multi); status != http.StatusOK {
		t.Errorf("PATCH returns up: status %d body %s, want 200", status, raw)
	}
}
