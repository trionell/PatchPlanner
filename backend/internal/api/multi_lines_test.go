package api

import (
	"fmt"
	"net/http"
	"strings"
	"testing"

	"github.com/trionell/patchplanner/internal/domain"
)

// stage-multi-stereo-lines: a multi line carries what is cabled into it.
// The cable in sets the width, and the cable out follows it.

func seedMultiOnJackRig(t *testing.T, rig jackRig) domain.StageMulti {
	t.Helper()
	return post[domain.StageMulti](t, fmt.Sprintf("%s/events/%d/stage-multis", rig.server, rig.eventID), map[string]any{"name": "Loom", "channels": 16, "returns": 8, "connector_type": "xlr"})
}

func stereoGroup(item *int64, l, r map[string]any) map[string]any {
	body := map[string]any{"shape": "stereo", "legs": []map[string]any{l, r}}
	if item != nil {
		body["cable_item_id"] = *item
	}
	return body
}

func TestStereoJackRidesOneReturn(t *testing.T) {
	rig := seedJackRig(t)
	multi := seedMultiOnJackRig(t, rig)

	// The HP amp's Out 1 (ports 0-1) is one stereo jack: both sides land on Ret 3.
	status, raw := doJSON(t, http.MethodPost, rig.cablesURL+"/group", stereoGroup(nil,
		leg("device", rig.amp.ID, 0, "stage_multi", multi.ID, 2), leg("device", rig.amp.ID, 1, "stage_multi", multi.ID, 2)))
	if status != http.StatusCreated {
		t.Fatalf("stereo jack onto Ret 3: %d %s", status, raw)
	}
	into := decodeJSON[[]domain.OutputCable](t, raw)
	if len(into) != 2 || into[0].ToPort != 2 || into[1].ToPort != 2 {
		t.Fatalf("rows into the multi = %+v, want both on port 2", into)
	}

	// A plain cable from the stereo line is one side alone.
	status, raw = doJSON(t, http.MethodPost, rig.cablesURL, leg("stage_multi", multi.ID, 2, "device", rig.amp.ID, 0))
	if status != http.StatusConflict || !strings.Contains(string(raw), "Loom Ret 3 carries L+R and HP amp In 1 is mono") {
		t.Errorf("plain cable from a stereo line: %d %s, want 409 naming both", status, raw)
	}

	// Ret 3 runs on to the phones' stereo jack, L to L and R to R.
	status, raw = doJSON(t, http.MethodPost, rig.cablesURL+"/group", stereoGroup(&rig.trs,
		leg("stage_multi", multi.ID, 2, "device", rig.phones.ID, 0), leg("stage_multi", multi.ID, 2, "device", rig.phones.ID, 1)))
	if status != http.StatusCreated {
		t.Fatalf("stereo line onto a stereo jack: %d %s", status, raw)
	}
	out := decodeJSON[[]domain.OutputCable](t, raw)
	if got := rentalQuantity(t, rig, rig.trs); got != 1 {
		t.Errorf("TRS counted %d times, want 1", got)
	}

	// A second cable on an occupied side is refused: Out 2 onto Ret 3.
	status, raw = doJSON(t, http.MethodPost, rig.cablesURL+"/group", stereoGroup(nil,
		leg("device", rig.amp.ID, 2, "stage_multi", multi.ID, 2), leg("device", rig.amp.ID, 3, "stage_multi", multi.ID, 2)))
	if status != http.StatusConflict {
		t.Errorf("second stereo cable onto Ret 3: %d %s, want 409", status, raw)
	}

	// The source decides: with the cable in gone, a mono cable in is refused,
	// naming the stereo cable still leaving the line.
	if status, raw = doJSON(t, http.MethodDelete, fmt.Sprintf("%s/%d", rig.cablesURL, into[0].ID), nil); status != http.StatusNoContent {
		t.Fatalf("DELETE near side: %d %s", status, raw)
	}
	status, raw = doJSON(t, http.MethodPost, rig.cablesURL, leg("stagebox", rig.stageGrid.ID, 0, "stage_multi", multi.ID, 2))
	if status != http.StatusConflict || !strings.Contains(string(raw), "Loom Ret 3 sends on in stereo to Drum phones In") {
		t.Errorf("mono into a line sending on in stereo: %d %s, want 409 naming the far cable", status, raw)
	}

	// With the far side gone too, nothing feeds Ret 3: it sends on as mono only.
	if status, raw = doJSON(t, http.MethodDelete, fmt.Sprintf("%s/%d", rig.cablesURL, out[0].ID), nil); status != http.StatusNoContent {
		t.Fatalf("DELETE far side: %d %s", status, raw)
	}
	status, raw = doJSON(t, http.MethodPost, rig.cablesURL+"/group", map[string]any{"shape": "y", "cable_item_id": rig.yCable,
		"legs": []map[string]any{leg("stage_multi", multi.ID, 2, "device", rig.amp.ID, 0)}})
	if status != http.StatusConflict || !strings.Contains(string(raw), "Nothing is cabled into Loom Ret 3 yet") {
		t.Errorf("a Y from an unfed line: %d %s, want 409 asking for the source first", status, raw)
	}
	status, raw = doJSON(t, http.MethodPost, rig.cablesURL+"/group", stereoGroup(&rig.trs,
		leg("stage_multi", multi.ID, 2, "device", rig.phones.ID, 0), leg("stage_multi", multi.ID, 2, "device", rig.phones.ID, 1)))
	if status != http.StatusConflict || !strings.Contains(string(raw), "Nothing is cabled into Loom Ret 3 yet") {
		t.Errorf("a stereo cable from an unfed line: %d %s, want 409 asking for the source first", status, raw)
	}
	plain := post[domain.OutputCable](t, rig.cablesURL, leg("stage_multi", multi.ID, 2, "device", rig.amp.ID, 0))

	// A stereo source now arriving is refused, naming the mono cable out.
	status, raw = doJSON(t, http.MethodPost, rig.cablesURL+"/group", stereoGroup(nil,
		leg("device", rig.amp.ID, 0, "stage_multi", multi.ID, 2), leg("device", rig.amp.ID, 1, "stage_multi", multi.ID, 2)))
	if status != http.StatusConflict || !strings.Contains(string(raw), "Loom Ret 3 already sends on as mono to HP amp In 1") {
		t.Errorf("stereo into a line sending on as mono: %d %s, want 409 naming the far cable", status, raw)
	}
	// With that cable gone, the stereo source goes in, and a Y leaves.
	if status, raw = doJSON(t, http.MethodDelete, fmt.Sprintf("%s/%d", rig.cablesURL, plain.ID), nil); status != http.StatusNoContent {
		t.Fatalf("DELETE the mono cable out: %d %s", status, raw)
	}
	status, raw = doJSON(t, http.MethodPost, rig.cablesURL+"/group", stereoGroup(nil,
		leg("device", rig.amp.ID, 0, "stage_multi", multi.ID, 2), leg("device", rig.amp.ID, 1, "stage_multi", multi.ID, 2)))
	if status != http.StatusCreated {
		t.Fatalf("stereo jack onto an unfed line: %d %s", status, raw)
	}
	status, raw = doJSON(t, http.MethodPost, rig.cablesURL+"/group", map[string]any{"shape": "y", "cable_item_id": rig.yCable,
		"legs": []map[string]any{leg("stage_multi", multi.ID, 2, "device", rig.amp.ID, 2), leg("stage_multi", multi.ID, 2, "device", rig.amp.ID, 3)}})
	if status != http.StatusCreated {
		t.Errorf("a Y from a stereo-fed line: %d %s", status, raw)
	}
}

func TestMonoLineRefusesStereo(t *testing.T) {
	rig := seedJackRig(t)
	multi := seedMultiOnJackRig(t, rig)
	post[domain.OutputCable](t, rig.cablesURL, leg("stagebox", rig.stageGrid.ID, 0, "stage_multi", multi.ID, 0))

	status, raw := doJSON(t, http.MethodPost, rig.cablesURL+"/group", stereoGroup(&rig.trs,
		leg("stage_multi", multi.ID, 0, "device", rig.phones.ID, 0), leg("stage_multi", multi.ID, 0, "device", rig.phones.ID, 1)))
	if status != http.StatusConflict {
		t.Errorf("stereo cable from a mono line: %d %s, want 409", status, raw)
	}
	status, raw = doJSON(t, http.MethodPost, rig.cablesURL+"/group", stereoGroup(nil,
		leg("device", rig.amp.ID, 0, "stage_multi", multi.ID, 0), leg("device", rig.amp.ID, 1, "stage_multi", multi.ID, 0)))
	if status != http.StatusConflict {
		t.Errorf("stereo cable onto a mono line: %d %s, want 409", status, raw)
	}
}

func TestYStillSplitsOntoTwoLines(t *testing.T) {
	rig := seedJackRig(t)
	multi := seedMultiOnJackRig(t, rig)
	status, raw := doJSON(t, http.MethodPost, rig.cablesURL+"/group", map[string]any{"shape": "y",
		"legs": []map[string]any{leg("device", rig.amp.ID, 0, "stage_multi", multi.ID, 0), leg("device", rig.amp.ID, 1, "stage_multi", multi.ID, 1)}})
	if status != http.StatusCreated {
		t.Fatalf("Y onto two lines: %d %s", status, raw)
	}
	// Both legs onto one line is not a Y: it is two cables on one port.
	status, raw = doJSON(t, http.MethodPost, rig.cablesURL+"/group", map[string]any{"shape": "y",
		"legs": []map[string]any{leg("device", rig.amp.ID, 2, "stage_multi", multi.ID, 4), leg("device", rig.amp.ID, 3, "stage_multi", multi.ID, 4)}})
	if status != http.StatusConflict {
		t.Errorf("Y legs onto one line: %d %s, want 409", status, raw)
	}
	// Ret 1 carries one mono leg, so a stereo cable cannot leave it.
	status, raw = doJSON(t, http.MethodPost, rig.cablesURL+"/group", stereoGroup(nil,
		leg("stage_multi", multi.ID, 0, "device", rig.phones.ID, 0), leg("stage_multi", multi.ID, 0, "device", rig.phones.ID, 1)))
	if status != http.StatusConflict {
		t.Errorf("stereo cable from a Y leg's line: %d %s, want 409", status, raw)
	}
}

func TestBatchCarriesStereoThroughALine(t *testing.T) {
	rig := seedJackRig(t)
	multi := seedMultiOnJackRig(t, rig)
	url := rig.cablesURL + "/batch"
	in := stereoGroup(nil, leg("device", rig.amp.ID, 0, "stage_multi", multi.ID, 5), leg("device", rig.amp.ID, 1, "stage_multi", multi.ID, 5))
	out := stereoGroup(&rig.trs, leg("stage_multi", multi.ID, 5, "device", rig.phones.ID, 0), leg("stage_multi", multi.ID, 5, "device", rig.phones.ID, 1))
	status, raw := doJSON(t, http.MethodPost, url, map[string]any{"seen": []any{}, "add": []any{in, out}})
	if status != http.StatusOK {
		t.Fatalf("batch through Ret 6: %d %s", status, raw)
	}
	cables := decodeJSON[[]domain.OutputCable](t, raw)
	if len(cables) != 4 {
		t.Fatalf("rows = %+v, want 4", cables)
	}
	// A plain cable from the line in the same patch is refused.
	status, raw = doJSON(t, http.MethodPost, url, map[string]any{"seen": cables, "remove": []int64{cables[2].ID, cables[3].ID},
		"add": []any{add(leg("stage_multi", multi.ID, 5, "device", rig.amp.ID, 0))}})
	if status != http.StatusConflict || !strings.Contains(string(raw), "carries L+R") {
		t.Errorf("plain cable from a stereo line in a batch: %d %s, want 409", status, raw)
	}
}

func TestStereoSourceRidesOneChannelLine(t *testing.T) {
	server, database := newTestServer(t)
	eventID := seedEvent(t, server.URL)
	base := fmt.Sprintf("%s/events/%d", server.URL, eventID)
	xlr := seedItem(t, database, "XLR 10 m", 40, 5)
	keys := post[domain.InputSource](t, base+"/input-sources", map[string]any{"name": "Keys", "kind": "line", "connector_type": "xlr", "width": "stereo", "jacks": 1})
	pair := post[domain.InputSource](t, base+"/input-sources", map[string]any{"name": "Synth", "kind": "line", "connector_type": "xlr", "width": "stereo", "jacks": 2})
	multi := post[domain.StageMulti](t, base+"/stage-multis", map[string]any{"name": "Loom", "channels": 16, "connector_type": "xlr"})
	box := post[domain.Stagebox](t, base+"/stageboxes", map[string]any{"name": "SB", "input_count": 8, "output_count": 4})
	cables := base + "/input-cables"

	status, raw := doJSON(t, http.MethodPost, cables+"/group", stereoGroup(&xlr,
		leg("source", keys.ID, 0, "stage_multi", multi.ID, 4), leg("source", keys.ID, 1, "stage_multi", multi.ID, 4)))
	if status != http.StatusCreated {
		t.Fatalf("one-jack stereo source onto In 5: %d %s", status, raw)
	}
	// A two-jack source is two connectors: one line cannot take it.
	status, raw = doJSON(t, http.MethodPost, cables+"/group", stereoGroup(&xlr,
		leg("source", pair.ID, 0, "stage_multi", multi.ID, 5), leg("source", pair.ID, 1, "stage_multi", multi.ID, 5)))
	if status != http.StatusConflict {
		t.Errorf("two-jack source onto one line: %d %s, want 409", status, raw)
	}
	// The far end splits onto two mono stagebox jacks with a Y.
	status, raw = doJSON(t, http.MethodPost, cables+"/group", map[string]any{"shape": "y",
		"legs": []map[string]any{leg("stage_multi", multi.ID, 4, "stagebox", box.ID, 0), leg("stage_multi", multi.ID, 4, "stagebox", box.ID, 1)}})
	if status != http.StatusCreated {
		t.Fatalf("Y from a stereo line: %d %s", status, raw)
	}
	// And a plain cable from it is one side alone.
	status, raw = doJSON(t, http.MethodPost, cables, leg("stage_multi", multi.ID, 4, "stagebox", box.ID, 2))
	if status != http.StatusConflict {
		t.Errorf("plain cable from a stereo channel line: %d %s, want 409", status, raw)
	}
}

// A plain cable that claims a group's pair_id cannot share a multi port.
func TestPlainCableCannotClaimAGroup(t *testing.T) {
	rig := seedJackRig(t)
	multi := seedMultiOnJackRig(t, rig)
	status, raw := doJSON(t, http.MethodPost, rig.cablesURL+"/group", map[string]any{"shape": "y",
		"legs": []map[string]any{leg("device", rig.amp.ID, 0, "stage_multi", multi.ID, 0), leg("device", rig.amp.ID, 1, "stage_multi", multi.ID, 1)}})
	if status != http.StatusCreated {
		t.Fatalf("Y onto two lines: %d %s", status, raw)
	}
	y := decodeJSON[[]domain.OutputCable](t, raw)
	forged := leg("stagebox", rig.stageGrid.ID, 0, "stage_multi", multi.ID, 0)
	forged["pair_id"], forged["shape"] = *y[0].PairID, "stereo"
	if status, raw = doJSON(t, http.MethodPost, rig.cablesURL, forged); status != http.StatusConflict {
		t.Errorf("plain cable claiming the Y's pair onto Ret 1: %d %s, want 409", status, raw)
	}
}
