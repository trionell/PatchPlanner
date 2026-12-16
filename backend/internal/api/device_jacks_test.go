package api

import (
	"fmt"
	"net/http"
	"strings"
	"testing"

	"github.com/trionell/patchplanner/internal/domain"
)

// device-jacks: connector profiles on placed boxes, stereo cables, Y cables
// and how they are counted, end to end through the HTTP API.

func hpAmpProfile() map[string]any {
	routes := []map[string]any{}
	for p := 0; p < 4; p++ {
		routes = append(routes, map[string]any{"to": "out", "port": p, "from": p})
	}
	return map[string]any{
		"kind":    "device",
		"inputs":  []map[string]any{{"count": 4, "connector": "xlr", "width": "mono", "name": "In"}},
		"outputs": []map[string]any{{"count": 2, "connector": "trs", "width": "stereo", "name": "Out"}},
		"links":   []map[string]any{},
		"routes":  routes,
	}
}

func phonesProfile() map[string]any {
	return map[string]any{
		"kind":    "device",
		"inputs":  []map[string]any{{"count": 1, "connector": "trs", "width": "stereo", "name": "In"}},
		"outputs": []map[string]any{},
		"links":   []map[string]any{},
		"routes":  []map[string]any{},
	}
}

func stageGridProfile() map[string]any {
	return map[string]any{
		"kind":   "stagebox",
		"inputs": []map[string]any{{"count": 8, "connector": "xlr", "width": "mono", "name": "In"}},
		"outputs": []map[string]any{
			{"count": 4, "connector": "xlr", "width": "mono", "name": "Out"},
			{"count": 2, "connector": "trs", "width": "stereo", "name": "HP"},
		},
		"links":  []map[string]any{},
		"routes": []map[string]any{},
	}
}

type jackRig struct {
	server       string
	eventID      int64
	devicesURL   string
	cablesURL    string
	trs, yCable  int64
	amp, phones  domain.OutputDevice
	stereoOut    domain.AudioPatchOutput
	monoOut      domain.AudioPatchOutput
	stageGrid    domain.Stagebox
	plainStagebx domain.Stagebox
}

func seedJackRig(t *testing.T) jackRig {
	t.Helper()
	server, database := newTestServer(t)
	rig := jackRig{server: server.URL, eventID: seedEvent(t, server.URL)}
	rig.trs = seedItem(t, database, "TRS 3 m", 10, 5)
	rig.yCable = seedItem(t, database, "Y TRS-2xXLR", 10, 6)
	ampItem := seedItem(t, database, "HP amp", 2, 50)
	phonesItem := seedItem(t, database, "Phones", 8, 5)
	rig.devicesURL = fmt.Sprintf("%s/events/%d/output-devices", rig.server, rig.eventID)
	rig.cablesURL = fmt.Sprintf("%s/events/%d/output-cables", rig.server, rig.eventID)

	status, raw := doJSON(t, http.MethodPost, rig.devicesURL, map[string]any{"name": "HP amp", "inventory_item_id": ampItem, "profile": hpAmpProfile()})
	if status != http.StatusCreated {
		t.Fatalf("POST HP amp: %d %s", status, raw)
	}
	rig.amp = decodeJSON[domain.OutputDevice](t, raw)
	status, raw = doJSON(t, http.MethodPost, rig.devicesURL, map[string]any{"name": "Drum phones", "inventory_item_id": phonesItem, "profile": phonesProfile()})
	if status != http.StatusCreated {
		t.Fatalf("POST phones: %d %s", status, raw)
	}
	rig.phones = decodeJSON[domain.OutputDevice](t, raw)

	outputsURL := fmt.Sprintf("%s/events/%d/audio-outputs", rig.server, rig.eventID)
	status, raw = doJSON(t, http.MethodPost, outputsURL, map[string]any{"output_number": 1, "output_type": "monitor", "width": "stereo", "output_name": "Phones band"})
	if status != http.StatusCreated {
		t.Fatalf("POST stereo output: %d %s", status, raw)
	}
	rig.stereoOut = decodeJSON[domain.AudioPatchOutput](t, raw)
	status, raw = doJSON(t, http.MethodPost, outputsURL, map[string]any{"output_number": 3, "output_type": "monitor", "width": "mono", "output_name": "Click"})
	if status != http.StatusCreated {
		t.Fatalf("POST mono output: %d %s", status, raw)
	}
	rig.monoOut = decodeJSON[domain.AudioPatchOutput](t, raw)

	sbURL := fmt.Sprintf("%s/events/%d/stageboxes", rig.server, rig.eventID)
	status, raw = doJSON(t, http.MethodPost, sbURL, map[string]any{"name": "SB Stage L", "profile": stageGridProfile()})
	if status != http.StatusCreated {
		t.Fatalf("POST StageGrid: %d %s", status, raw)
	}
	rig.stageGrid = decodeJSON[domain.Stagebox](t, raw)
	status, raw = doJSON(t, http.MethodPost, sbURL, map[string]any{"name": "SB Stage R", "input_count": 8, "output_count": 4})
	if status != http.StatusCreated {
		t.Fatalf("POST plain stagebox: %d %s", status, raw)
	}
	rig.plainStagebx = decodeJSON[domain.Stagebox](t, raw)
	return rig
}

func leg(fromKind string, fromID int64, fromPort int, toKind string, toID int64, toPort int) map[string]any {
	return map[string]any{"from_kind": fromKind, "from_id": fromID, "from_port": fromPort, "to_kind": toKind, "to_id": toID, "to_port": toPort}
}

func TestPlacedProfileDerivesCounts(t *testing.T) {
	rig := seedJackRig(t)
	if rig.amp.InputPortCount != 4 || rig.amp.OutputPortCount != 4 || rig.amp.OutputConnectorType != "trs" {
		t.Errorf("HP amp counts = %d in / %d out %q, want 4 / 4 trs", rig.amp.InputPortCount, rig.amp.OutputPortCount, rig.amp.OutputConnectorType)
	}
	if rig.stageGrid.OutputCount != 8 || rig.stageGrid.InputCount != 8 {
		t.Errorf("StageGrid counts = %d in / %d out, want 8 / 8", rig.stageGrid.InputCount, rig.stageGrid.OutputCount)
	}
	// A box placed without a profile reads as one synthesised from its counts.
	if rig.plainStagebx.Profile == nil || rig.plainStagebx.Profile.PortCount(domain.SideOut) != 4 {
		t.Errorf("plain stagebox profile = %+v, want a synthesised 4-out profile", rig.plainStagebx.Profile)
	}
	// A profile of the wrong kind is refused.
	status, raw := doJSON(t, http.MethodPost, rig.devicesURL, map[string]any{"name": "Wrong", "inventory_item_id": *rig.amp.InventoryItemID, "profile": stageGridProfile()})
	if status != http.StatusBadRequest {
		t.Errorf("stagebox profile on a device: %d %s, want 400", status, raw)
	}
}

func TestStereoCableBetweenStereoJacks(t *testing.T) {
	rig := seedJackRig(t)
	status, raw := doJSON(t, http.MethodPost, rig.cablesURL+"/group", map[string]any{
		"shape": "stereo", "cable_item_id": rig.trs,
		"legs": []map[string]any{leg("device", rig.amp.ID, 0, "device", rig.phones.ID, 0), leg("device", rig.amp.ID, 1, "device", rig.phones.ID, 1)},
	})
	if status != http.StatusCreated {
		t.Fatalf("POST stereo cable: %d %s", status, raw)
	}
	rows := decodeJSON[[]domain.OutputCable](t, raw)
	if len(rows) != 2 || rows[0].PairID == nil || rows[1].PairID == nil || *rows[0].PairID != rows[0].ID || *rows[1].PairID != rows[0].ID {
		t.Fatalf("stereo cable rows = %+v, want two rows sharing the first row's id", rows)
	}
	if rows[1].CableItemID == nil || *rows[1].CableItemID != rig.trs {
		t.Errorf("R side carries item %v, want the TRS on both sides", rows[1].CableItemID)
	}

	// One TRS on the rental order, not two.
	if got := rentalQuantity(t, rig, rig.trs); got != 1 {
		t.Errorf("TRS counted %d times, want 1", got)
	}

	// Deleting the R side deletes the L side with it.
	status, raw = doJSON(t, http.MethodDelete, fmt.Sprintf("%s/%d", rig.cablesURL, rows[1].ID), nil)
	if status != http.StatusNoContent {
		t.Fatalf("DELETE R side: %d %s", status, raw)
	}
	if n := len(patchCables(t, rig)); n != 0 {
		t.Errorf("%d cable rows left after deleting one side, want 0", n)
	}
}

func TestStereoAndMonoNeverMeet(t *testing.T) {
	rig := seedJackRig(t)
	// A mono jack into a stereo jack.
	status, raw := doJSON(t, http.MethodPost, rig.cablesURL, leg("stagebox", rig.stageGrid.ID, 0, "device", rig.phones.ID, 0))
	if status != http.StatusConflict || !strings.Contains(string(raw), "SB Stage L Out 1 is mono and Drum phones In is a stereo jack") {
		t.Errorf("mono into stereo: %d %s, want 409 naming both jacks", status, raw)
	}
	// One side of a stereo jack onto a mono jack, as a plain cable.
	status, raw = doJSON(t, http.MethodPost, rig.cablesURL, leg("stagebox", rig.stageGrid.ID, 4, "device", rig.amp.ID, 0))
	if status != http.StatusConflict {
		t.Errorf("one side of a stereo jack: %d %s, want 409", status, raw)
	}
	// A Y leg aimed at a stereo jack.
	status, raw = doJSON(t, http.MethodPost, rig.cablesURL+"/group", map[string]any{
		"shape": "y",
		"legs":  []map[string]any{leg("device", rig.amp.ID, 0, "device", rig.phones.ID, 0)},
	})
	if status != http.StatusConflict || !strings.Contains(string(raw), "legs are mono, and Drum phones In is a stereo jack") {
		t.Errorf("Y leg onto a stereo jack: %d %s, want 409", status, raw)
	}
}

func TestYCableLegsLandAnywhere(t *testing.T) {
	rig := seedJackRig(t)
	// StageGrid HP 2 into the HP amp's In 1 and In 3: a solid Y.
	status, raw := doJSON(t, http.MethodPost, rig.cablesURL+"/group", map[string]any{
		"shape": "y", "cable_item_id": rig.yCable,
		"legs": []map[string]any{leg("stagebox", rig.stageGrid.ID, 6, "device", rig.amp.ID, 0), leg("stagebox", rig.stageGrid.ID, 7, "device", rig.amp.ID, 2)},
	})
	if status != http.StatusCreated {
		t.Fatalf("POST Y: %d %s", status, raw)
	}
	if got := rentalQuantity(t, rig, rig.yCable); got != 1 {
		t.Errorf("Y counted %d times, want 1", got)
	}

	// StageGrid HP 1 (sends 5 and 6) is a stereo jack: a Y from it lands L, is
	// left half landed, and takes R later.
	status, raw = doJSON(t, http.MethodPost, rig.cablesURL+"/group", map[string]any{
		"shape": "y", "cable_item_id": rig.yCable,
		"legs": []map[string]any{leg("stagebox", rig.stageGrid.ID, 4, "device", rig.amp.ID, 1)},
	})
	if status != http.StatusCreated {
		t.Fatalf("POST half Y: %d %s", status, raw)
	}
	half := decodeJSON[[]domain.OutputCable](t, raw)
	if got := rentalQuantity(t, rig, rig.yCable); got != 2 {
		t.Errorf("Ys counted %d, want 2 (a half-landed Y is one cable)", got)
	}
	status, raw = doJSON(t, http.MethodPost, fmt.Sprintf("%s/%d/land", rig.cablesURL, half[0].ID), leg("stagebox", rig.stageGrid.ID, 5, "device", rig.amp.ID, 3))
	if status != http.StatusCreated {
		t.Fatalf("land R: %d %s", status, raw)
	}
	// A whole Y takes no third leg.
	status, _ = doJSON(t, http.MethodPost, fmt.Sprintf("%s/%d/land", rig.cablesURL, half[0].ID), leg("stagebox", rig.stageGrid.ID, 5, "device", rig.amp.ID, 3))
	if status != http.StatusConflict {
		t.Errorf("third leg: %d, want 409", status)
	}
	if got := rentalQuantity(t, rig, rig.yCable); got != 2 {
		t.Errorf("Ys counted %d after landing R, want 2", got)
	}
}

func TestDashedYIntoStageboxSendsIsFree(t *testing.T) {
	rig := seedJackRig(t)
	// A desk's stereo output onto two mono sends on different boxes: a Y with
	// no physical cable, so nothing is billed even if an item is sent.
	status, raw := doJSON(t, http.MethodPost, rig.cablesURL+"/group", map[string]any{
		"shape": "y", "cable_item_id": rig.yCable,
		"legs": []map[string]any{leg("mixer", rig.stereoOut.ID, 0, "stagebox", rig.stageGrid.ID, 0), leg("mixer", rig.stereoOut.ID, 1, "stagebox", rig.plainStagebx.ID, 0)},
	})
	if status != http.StatusCreated {
		t.Fatalf("POST cableless Y: %d %s", status, raw)
	}
	for _, c := range decodeJSON[[]domain.OutputCable](t, raw) {
		if c.CableItemID != nil {
			t.Errorf("cableless leg carries item %d", *c.CableItemID)
		}
	}
	// The sends behind a stereo HP jack are mono slots: a desk's stereo output
	// reaches them as a routing Y, never a stereo cable, and a mono send lands
	// on one alone.
	status, raw = doJSON(t, http.MethodPost, rig.cablesURL+"/group", map[string]any{
		"shape": "stereo",
		"legs":  []map[string]any{leg("mixer", rig.stereoOut.ID, 0, "stagebox", rig.stageGrid.ID, 4), leg("mixer", rig.stereoOut.ID, 1, "stagebox", rig.stageGrid.ID, 5)},
	})
	if status != http.StatusConflict {
		t.Errorf("stereo cable into HP 1's sends: %d %s, want 409", status, raw)
	}
	status, raw = doJSON(t, http.MethodPost, rig.cablesURL+"/group", map[string]any{
		"shape": "y",
		"legs":  []map[string]any{leg("mixer", rig.stereoOut.ID, 0, "stagebox", rig.stageGrid.ID, 4), leg("mixer", rig.stereoOut.ID, 1, "stagebox", rig.stageGrid.ID, 5)},
	})
	if status != http.StatusCreated {
		t.Fatalf("POST stereo output into HP 1's sends: %d %s", status, raw)
	}
	status, raw = doJSON(t, http.MethodPost, rig.cablesURL, leg("mixer", rig.monoOut.ID, 0, "stagebox", rig.stageGrid.ID, 6))
	if status != http.StatusCreated {
		t.Fatalf("POST mono send into HP 2 L: %d %s", status, raw)
	}
}

func TestProfileEditThatStrandsCablesAsks(t *testing.T) {
	rig := seedJackRig(t)
	status, raw := doJSON(t, http.MethodPost, rig.cablesURL+"/group", map[string]any{
		"shape": "stereo", "cable_item_id": rig.trs,
		"legs": []map[string]any{leg("device", rig.amp.ID, 2, "device", rig.phones.ID, 0), leg("device", rig.amp.ID, 3, "device", rig.phones.ID, 1)},
	})
	if status != http.StatusCreated {
		t.Fatalf("POST stereo cable from Out 2: %d %s", status, raw)
	}
	// Cut the outputs to one stereo jack: Out 2 goes, and its cable with it.
	shrunk := hpAmpProfile()
	shrunk["outputs"] = []map[string]any{{"count": 1, "connector": "trs", "width": "stereo", "name": "Out"}}
	shrunk["routes"] = []map[string]any{{"to": "out", "port": 0, "from": 0}, {"to": "out", "port": 1, "from": 1}}
	body := map[string]any{"name": "HP amp", "inventory_item_id": *rig.amp.InventoryItemID, "profile": shrunk}
	url := fmt.Sprintf("%s/%d", rig.devicesURL, rig.amp.ID)
	status, raw = doJSON(t, http.MethodPatch, url, body)
	if status != http.StatusConflict || !strings.Contains(string(raw), "would remove cables") {
		t.Fatalf("unconfirmed stranding edit: %d %s, want 409", status, raw)
	}
	if n := len(patchCables(t, rig)); n != 2 {
		t.Fatalf("%d rows after a refused edit, want 2", n)
	}
	status, raw = doJSON(t, http.MethodPatch, url+"?confirm=1", body)
	if status != http.StatusOK {
		t.Fatalf("confirmed edit: %d %s", status, raw)
	}
	if n := len(patchCables(t, rig)); n != 0 {
		t.Errorf("%d rows after a confirmed edit, want 0", n)
	}
	// A body that leaves the profile out keeps it while the counts hold.
	updated := decodeJSON[domain.OutputDevice](t, raw)
	status, raw = doJSON(t, http.MethodPatch, url, map[string]any{
		"name": "HP amp 2", "inventory_item_id": *rig.amp.InventoryItemID,
		"input_port_count": updated.InputPortCount, "input_connector_type": "xlr",
		"output_port_count": updated.OutputPortCount, "output_connector_type": "trs",
	})
	if status != http.StatusOK {
		t.Fatalf("PUT without profile: %d %s", status, raw)
	}
	kept := decodeJSON[domain.OutputDevice](t, raw)
	if kept.Profile == nil || kept.Profile.Outputs[0].Width != "stereo" {
		t.Errorf("profile after a counts-only PUT = %+v, want the stored stereo one", kept.Profile)
	}
}

func TestInputDeviceLinks(t *testing.T) {
	server, database := newTestServer(t)
	eventID := seedEvent(t, server.URL)
	diItem := seedItem(t, database, "DI", 4, 10)
	ampItem := seedItem(t, database, "Bass amp", 1, 10)
	devicesURL := fmt.Sprintf("%s/events/%d/input-devices", server.URL, eventID)
	di := map[string]any{
		"kind":    "device",
		"inputs":  []map[string]any{{"count": 1, "connector": "jack_ts", "width": "mono", "name": "In"}},
		"outputs": []map[string]any{{"count": 1, "connector": "xlr", "width": "mono", "name": "Out"}},
		"links":   []map[string]any{{"count": 1, "connector": "jack_ts", "width": "mono", "name": "Link"}},
		"routes":  []map[string]any{{"to": "out", "port": 0, "from": 0}, {"to": "link", "port": 0, "from": 0}},
	}
	status, raw := doJSON(t, http.MethodPost, devicesURL, map[string]any{"name": "Bass DI", "inventory_item_id": diItem, "profile": di})
	if status != http.StatusCreated {
		t.Fatalf("POST DI: %d %s", status, raw)
	}
	bassDI := decodeJSON[domain.InputDevice](t, raw)
	if bassDI.LinkPortCount != 1 {
		t.Errorf("DI link count %d, want 1", bassDI.LinkPortCount)
	}
	status, raw = doJSON(t, http.MethodPost, devicesURL, map[string]any{"name": "Bass amp", "inventory_item_id": ampItem, "input_port_count": 1, "input_connector_type": "jack_ts"})
	if status != http.StatusCreated {
		t.Fatalf("POST bass amp: %d %s", status, raw)
	}
	amp := decodeJSON[domain.InputDevice](t, raw)
	status, raw = doJSON(t, http.MethodPost, fmt.Sprintf("%s/events/%d/input-cables", server.URL, eventID), leg("device_link", bassDI.ID, 0, "device", amp.ID, 0))
	if status != http.StatusCreated {
		t.Fatalf("POST link cable: %d %s", status, raw)
	}
	// Deleting the DI clears its link cable too.
	status, raw = doJSON(t, http.MethodDelete, fmt.Sprintf("%s/%d", devicesURL, bassDI.ID), nil)
	if status != http.StatusNoContent {
		t.Fatalf("DELETE DI: %d %s", status, raw)
	}
	status, raw = doJSON(t, http.MethodGet, fmt.Sprintf("%s/events/%d/audio-patch", server.URL, eventID), nil)
	if status != http.StatusOK {
		t.Fatalf("GET patch: %d %s", status, raw)
	}
	patch := decodeJSON[struct {
		InputCables []domain.InputCable `json:"input_cables"`
	}](t, raw)
	if len(patch.InputCables) != 0 {
		t.Errorf("%d input cables left after deleting the DI, want 0", len(patch.InputCables))
	}
}

func TestItemProfileRoundTrip(t *testing.T) {
	server, _ := newTestServer(t)
	status, raw := doJSON(t, http.MethodPost, server.URL+"/owned-items", map[string]any{"name": "HP amp 8ch", "category_type": "audio", "profile": hpAmpProfile()})
	if status != http.StatusCreated {
		t.Fatalf("POST owned item: %d %s", status, raw)
	}
	owned := decodeJSON[domain.OwnedItem](t, raw)
	if owned.Profile == nil || owned.Profile.PortCount(domain.SideOut) != 4 {
		t.Errorf("owned profile = %+v", owned.Profile)
	}
	bad := hpAmpProfile()
	bad["routes"] = []map[string]any{{"to": "out", "port": 9, "from": 0}}
	status, raw = doJSON(t, http.MethodPost, server.URL+"/owned-items", map[string]any{"name": "Bad", "category_type": "audio", "profile": bad})
	if status != http.StatusBadRequest {
		t.Errorf("invalid profile: %d %s, want 400", status, raw)
	}
	status, raw = doJSON(t, http.MethodPost, server.URL+"/owned-items", map[string]any{"name": "Y TRS", "category_type": "audio", "profile": map[string]any{"kind": "ycable"}})
	if status != http.StatusCreated {
		t.Errorf("Y cable profile: %d %s", status, raw)
	}
}

func patchCables(t *testing.T, rig jackRig) []domain.OutputCable {
	t.Helper()
	status, raw := doJSON(t, http.MethodGet, fmt.Sprintf("%s/events/%d/audio-patch", rig.server, rig.eventID), nil)
	if status != http.StatusOK {
		t.Fatalf("GET patch: %d %s", status, raw)
	}
	return decodeJSON[struct {
		OutputCables []domain.OutputCable `json:"output_cables"`
	}](t, raw).OutputCables
}

func rentalQuantity(t *testing.T, rig jackRig, itemID int64) int {
	t.Helper()
	status, raw := doJSON(t, http.MethodGet, fmt.Sprintf("%s/events/%d/rentals", rig.server, rig.eventID), nil)
	if status != http.StatusOK {
		t.Fatalf("GET rentals: %d %s", status, raw)
	}
	for _, line := range decodeJSON[domain.RentalSummary](t, raw).Items {
		if line.InventoryItemID == itemID {
			return line.QuantityAudio
		}
	}
	return 0
}

func TestGroupShapesAreCheckedOnEveryLeg(t *testing.T) {
	rig := seedJackRig(t)
	// A "stereo" cable whose legs are mono at both ends is not a stereo cable.
	status, raw := doJSON(t, http.MethodPost, rig.cablesURL+"/group", map[string]any{
		"shape": "stereo",
		"legs":  []map[string]any{leg("stagebox", rig.stageGrid.ID, 0, "device", rig.amp.ID, 0), leg("stagebox", rig.stageGrid.ID, 1, "device", rig.amp.ID, 1)},
	})
	if status != http.StatusConflict {
		t.Errorf("stereo cable of mono legs: %d %s, want 409", status, raw)
	}
	// Nor is one whose R leg takes one side of a stereo jack onto a mono one.
	status, raw = doJSON(t, http.MethodPost, rig.cablesURL+"/group", map[string]any{
		"shape": "stereo",
		"legs":  []map[string]any{leg("device", rig.amp.ID, 0, "device", rig.phones.ID, 0), leg("stagebox", rig.stageGrid.ID, 0, "device", rig.amp.ID, 1)},
	})
	if status != http.StatusConflict {
		t.Errorf("stereo cable with a mono R leg: %d %s, want 409", status, raw)
	}
	// A Y whose stereo end is a receiving stereo jack: mono into stereo, refused.
	status, raw = doJSON(t, http.MethodPost, rig.cablesURL+"/group", map[string]any{
		"shape": "y",
		"legs":  []map[string]any{leg("stagebox", rig.stageGrid.ID, 0, "device", rig.phones.ID, 0), leg("stagebox", rig.stageGrid.ID, 1, "device", rig.phones.ID, 1)},
	})
	if status != http.StatusConflict || !strings.Contains(string(raw), "is a stereo jack") {
		t.Errorf("Y into a receiving stereo jack: %d %s, want 409", status, raw)
	}
}

func TestAYIsAllCableOrAllRouting(t *testing.T) {
	rig := seedJackRig(t)
	// L into a stagebox send and R into a jack, then the other way round: both
	// refused, so billing never depends on which leg is L.
	for _, legs := range [][]map[string]any{
		{leg("mixer", rig.stereoOut.ID, 0, "stagebox", rig.stageGrid.ID, 0), leg("mixer", rig.stereoOut.ID, 1, "device", rig.amp.ID, 0)},
		{leg("mixer", rig.stereoOut.ID, 0, "device", rig.amp.ID, 0), leg("mixer", rig.stereoOut.ID, 1, "stagebox", rig.stageGrid.ID, 0)},
	} {
		status, raw := doJSON(t, http.MethodPost, rig.cablesURL+"/group", map[string]any{"shape": "y", "cable_item_id": rig.yCable, "legs": legs})
		if status != http.StatusConflict {
			t.Errorf("mixed Y: %d %s, want 409", status, raw)
		}
	}
	// A half-landed routing Y takes no cabled R leg later.
	status, raw := doJSON(t, http.MethodPost, rig.cablesURL+"/group", map[string]any{
		"shape": "y", "legs": []map[string]any{leg("mixer", rig.stereoOut.ID, 0, "stagebox", rig.stageGrid.ID, 0)},
	})
	if status != http.StatusCreated {
		t.Fatalf("POST half routing Y: %d %s", status, raw)
	}
	half := decodeJSON[[]domain.OutputCable](t, raw)
	status, raw = doJSON(t, http.MethodPost, fmt.Sprintf("%s/%d/land", rig.cablesURL, half[0].ID), leg("mixer", rig.stereoOut.ID, 1, "device", rig.amp.ID, 0))
	if status != http.StatusConflict {
		t.Errorf("cabled R onto a routing Y: %d %s, want 409", status, raw)
	}
}

func TestChangingOneSideChangesTheWholeCable(t *testing.T) {
	rig := seedJackRig(t)
	status, raw := doJSON(t, http.MethodPost, rig.cablesURL+"/group", map[string]any{
		"shape": "stereo", "cable_item_id": rig.trs,
		"legs": []map[string]any{leg("device", rig.amp.ID, 0, "device", rig.phones.ID, 0), leg("device", rig.amp.ID, 1, "device", rig.phones.ID, 1)},
	})
	if status != http.StatusCreated {
		t.Fatalf("POST stereo cable: %d %s", status, raw)
	}
	rows := decodeJSON[[]domain.OutputCable](t, raw)
	status, raw = doJSON(t, http.MethodPatch, fmt.Sprintf("%s/%d", rig.cablesURL, rows[1].ID), map[string]any{"cable_item_id": rig.yCable})
	if status != http.StatusOK {
		t.Fatalf("PATCH R side: %d %s", status, raw)
	}
	for _, c := range patchCables(t, rig) {
		if c.CableItemID == nil || *c.CableItemID != rig.yCable {
			t.Errorf("cable %d carries %v after changing the other side, want the new item", c.ID, c.CableItemID)
		}
	}
}
