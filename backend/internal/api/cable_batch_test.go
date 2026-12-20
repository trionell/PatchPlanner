package api

import (
	"fmt"
	"io"
	"net/http"
	"slices"
	"strings"
	"testing"

	"github.com/trionell/patchplanner/internal/domain"
)

// matrixRig is a stagebox with channels on it, the matrix's central case.
type matrixRig struct {
	base     string
	eventID  int64
	xlr      int64
	box      domain.Stagebox
	source   domain.InputSource
	channels []domain.InputChannel
}

func seedMatrixRig(t *testing.T) matrixRig {
	t.Helper()
	server, database := newTestServer(t)
	rig := matrixRig{eventID: seedEvent(t, server.URL)}
	rig.base = fmt.Sprintf("%s/events/%d", server.URL, rig.eventID)
	rig.xlr = seedItem(t, database, "XLR 10 m", 40, 5)
	rig.box = post[domain.Stagebox](t, rig.base+"/stageboxes", map[string]any{"name": "SB L", "input_count": 8, "output_count": 4})
	rig.source = post[domain.InputSource](t, rig.base+"/input-sources", map[string]any{"name": "Bass", "kind": "line", "connector_type": "xlr", "width": "mono"})
	for i := 1; i <= 6; i++ {
		rig.channels = append(rig.channels, post[domain.InputChannel](t, rig.base+"/input-channels", map[string]any{"channel_number": i, "channel_name": fmt.Sprintf("C%d", i)}))
	}
	return rig
}

func post[T any](t *testing.T, url string, body any) T {
	t.Helper()
	status, raw := doJSON(t, http.MethodPost, url, body)
	if status != http.StatusCreated {
		t.Fatalf("POST %s: %d %s", url, status, raw)
	}
	return decodeJSON[T](t, raw)
}

func (rig matrixRig) cables(t *testing.T) []domain.InputCable {
	t.Helper()
	status, raw := doJSON(t, http.MethodGet, rig.base+"/audio-patch", nil)
	if status != http.StatusOK {
		t.Fatalf("GET audio-patch: %d %s", status, raw)
	}
	return decodeJSON[struct {
		InputCables []domain.InputCable `json:"input_cables"`
	}](t, raw).InputCables
}

func (rig matrixRig) batch(t *testing.T, body map[string]any) (int, []byte) {
	t.Helper()
	if _, ok := body["seen"]; !ok {
		body["seen"] = rig.cables(t)
	}
	return doJSON(t, http.MethodPost, rig.base+"/input-cables/batch", body)
}

func (rig matrixRig) route(jack, channel int) map[string]any {
	return leg("stagebox", rig.box.ID, jack, "channel", rig.channels[channel].ID, 0)
}

// routes reads the patch back as "jack>channel" for comparing.
func (rig matrixRig) routes(t *testing.T) string {
	t.Helper()
	var out []string
	for _, c := range rig.cables(t) {
		if c.ToKind != "channel" {
			continue
		}
		i := slices.IndexFunc(rig.channels, func(ch domain.InputChannel) bool { return ch.ID == c.ToID })
		out = append(out, fmt.Sprintf("%d>%d", c.FromPort, i))
	}
	slices.Sort(out)
	return strings.Join(out, " ")
}

func add(legs ...map[string]any) map[string]any { return map[string]any{"legs": legs} }

func TestInputJackFeedsSeveralChannels(t *testing.T) {
	rig := seedMatrixRig(t)
	desks := rig.base + "/consoles"
	foh := post[domain.Console](t, desks, map[string]any{"name": "FOH", "desk_model": "m32"})
	mon := post[domain.Console](t, desks, map[string]any{"name": "Mon", "desk_model": "m32"})
	onMon := post[domain.InputChannel](t, rig.base+"/input-channels", map[string]any{"channel_number": 1, "channel_name": "Far", "console_id": mon.ID})
	url := rig.base + "/input-cables"

	for _, c := range []struct {
		kind string
		id   int64
	}{{"stagebox", rig.box.ID}, {"console_local", foh.ID}, {"console_aux", foh.ID}} {
		n := map[string]int{"stagebox": 0, "console_local": 2, "console_aux": 4}[c.kind]
		for i := range 2 {
			if status, raw := doJSON(t, http.MethodPost, url, leg(c.kind, c.id, 1, "channel", rig.channels[n+i].ID, 0)); status != http.StatusCreated {
				t.Errorf("%s jack 2 to channel %d: %d %s", c.kind, n+i, status, raw)
			}
		}
	}
	// Networked desks share their inputs, so another desk's channel may listen.
	if status, raw := doJSON(t, http.MethodPost, url, leg("console_local", foh.ID, 3, "channel", onMon.ID, 0)); status != http.StatusCreated {
		t.Errorf("FOH's LOCAL to Mon's channel: %d %s", status, raw)
	}
	// A channel still takes one jack.
	if status, raw := doJSON(t, http.MethodPost, url, rig.route(5, 0)); status != http.StatusConflict {
		t.Errorf("second jack into a channel: %d %s, want 409", status, raw)
	}
	// Every other sending port still takes one cable.
	di := post[domain.InputDevice](t, rig.base+"/input-devices", map[string]any{"name": "DI", "inventory_item_id": rig.xlr, "input_port_count": 1, "input_connector_type": "jack", "output_port_count": 1, "output_connector_type": "xlr"})
	post[domain.InputCable](t, url, leg("device", di.ID, 0, "stagebox", rig.box.ID, 0))
	if status, raw := doJSON(t, http.MethodPost, url, leg("device", di.ID, 0, "stagebox", rig.box.ID, 2)); status != http.StatusConflict {
		t.Errorf("second cable from a DI output: %d %s, want 409", status, raw)
	}
}

func TestCableBatchShiftsARunByOne(t *testing.T) {
	rig := seedMatrixRig(t)
	status, raw := rig.batch(t, map[string]any{"add": []any{add(rig.route(0, 0)), add(rig.route(1, 1)), add(rig.route(2, 2))}})
	if status != http.StatusOK {
		t.Fatalf("patch a run: %d %s", status, raw)
	}
	before := rig.cables(t)
	// Down one jack: jack 1 and 2 are only free once the block has moved.
	set := slices.Clone(before)
	for i := range set {
		set[i].FromPort++
	}
	if status, raw = rig.batch(t, map[string]any{"set": set}); status != http.StatusOK {
		t.Fatalf("shift jacks: %d %s", status, raw)
	}
	if got := rig.routes(t); got != "1>0 2>1 3>2" {
		t.Errorf("after the shift: %s", got)
	}
	// A swap of two channels, which no order of single changes allows.
	now := rig.cables(t)
	now[0].ToID, now[1].ToID = now[1].ToID, now[0].ToID
	if status, raw = rig.batch(t, map[string]any{"set": now[:2]}); status != http.StatusOK {
		t.Fatalf("swap channels: %d %s", status, raw)
	}
	if got := rig.routes(t); got != "1>1 2>0 3>2" {
		t.Errorf("after the swap: %s", got)
	}
	if after := rig.cables(t); after[0].ID != before[0].ID {
		t.Errorf("a moved cable changed id: %d, was %d", after[0].ID, before[0].ID)
	}
}

func TestCableBatchKeepsItemsAndReplaces(t *testing.T) {
	rig := seedMatrixRig(t)
	plug := map[string]any{"legs": []any{leg("source", rig.source.ID, 0, "stagebox", rig.box.ID, 0)}, "cable_item_id": rig.xlr}
	if status, raw := rig.batch(t, map[string]any{"add": []any{plug, add(rig.route(0, 0)), add(rig.route(1, 1))}}); status != http.StatusOK {
		t.Fatalf("patch: %d %s", status, raw)
	}
	cables := rig.cables(t)
	moved, old := cables[0], cables[2]
	moved.ToPort = 4
	status, raw := rig.batch(t, map[string]any{"set": []any{moved}, "remove": []int64{old.ID}, "add": []any{add(rig.route(5, 1))}})
	if status != http.StatusOK {
		t.Fatalf("move and replace: %d %s", status, raw)
	}
	got := decodeJSON[[]domain.InputCable](t, raw)
	i := slices.IndexFunc(got, func(c domain.InputCable) bool { return c.ID == moved.ID })
	if i < 0 || got[i].ToPort != 4 || got[i].CableItemID == nil || *got[i].CableItemID != rig.xlr {
		t.Errorf("moved cable = %+v, want jack 5 with its XLR", got)
	}
	if r := rig.routes(t); r != "0>0 5>1" {
		t.Errorf("routes = %s, want 0>0 5>1", r)
	}
}

func TestCableBatchIsAllOrNothing(t *testing.T) {
	rig := seedMatrixRig(t)
	if status, raw := rig.batch(t, map[string]any{"add": []any{add(rig.route(0, 0)), add(rig.route(1, 1))}}); status != http.StatusOK {
		t.Fatalf("patch: %d %s", status, raw)
	}
	cables := rig.cables(t)
	off, taken := cables[1], cables[1]
	off.FromPort = 8
	taken.ToID = cables[0].ToID
	for name, body := range map[string]map[string]any{
		"past the last jack":       {"set": []any{off}, "remove": []int64{cables[0].ID}},
		"a taken channel":          {"set": []any{taken}},
		"a source to a channel":    {"remove": []int64{cables[0].ID}, "add": []any{add(leg("source", rig.source.ID, 0, "channel", rig.channels[4].ID, 0))}},
		"a cable from elsewhere":   {"remove": []int64{cables[0].ID, 9999}},
		"a plain cable of two":     {"add": []any{add(rig.route(3, 3), rig.route(4, 4))}},
		"removed and set together": {"remove": []int64{cables[0].ID}, "set": []any{cables[0]}},
	} {
		if status, raw := rig.batch(t, body); status != http.StatusConflict && status != http.StatusBadRequest {
			t.Errorf("%s: %d %s, want a refusal", name, status, raw)
		}
		if got := rig.routes(t); got != "0>0 1>1" {
			t.Fatalf("%s left %s, want the patch untouched", name, got)
		}
	}
}

func TestCableBatchRefusesAStalePatch(t *testing.T) {
	rig := seedMatrixRig(t)
	seen := rig.cables(t)
	post[domain.InputCable](t, rig.base+"/input-cables", rig.route(0, 0))
	status, raw := rig.batch(t, map[string]any{"seen": seen, "add": []any{add(rig.route(1, 1))}})
	if status != http.StatusConflict || !strings.Contains(string(raw), `"stale":true`) {
		t.Errorf("stale batch: %d %s, want 409 marked stale", status, raw)
	}
	if got := rig.routes(t); got != "0>0" {
		t.Errorf("stale batch wrote: %s", got)
	}
}

func TestCableBatchMovesWholeGroups(t *testing.T) {
	rig := seedJackRig(t)
	url := rig.cablesURL + "/batch"
	y := map[string]any{"shape": "y", "cable_item_id": rig.yCable, "legs": []any{
		leg("stagebox", rig.stageGrid.ID, 6, "device", rig.amp.ID, 0), leg("stagebox", rig.stageGrid.ID, 7, "device", rig.amp.ID, 1)}}
	half := map[string]any{"shape": "y", "legs": []any{leg("stagebox", rig.stageGrid.ID, 4, "device", rig.amp.ID, 3)}}
	status, raw := doJSON(t, http.MethodPost, url, map[string]any{"seen": []any{}, "add": []any{y, half}})
	if status != http.StatusOK {
		t.Fatalf("add a Y and half a Y: %d %s", status, raw)
	}
	cables := decodeJSON[[]domain.OutputCable](t, raw)
	if len(cables) != 3 || *cables[1].PairID != cables[0].ID || *cables[2].PairID != cables[2].ID || cables[0].Shape != "y" {
		t.Fatalf("groups = %+v", cables)
	}
	if got := rentalQuantity(t, rig, rig.yCable); got != 1 {
		t.Errorf("Y counted %d times, want 1", got)
	}

	legs := slices.Clone(cables[:2])
	legs[0].ToPort, legs[1].ToPort = 1, 2
	if status, raw = doJSON(t, http.MethodPost, url, map[string]any{"seen": cables, "set": legs}); status != http.StatusOK {
		t.Fatalf("shift the Y: %d %s", status, raw)
	}
	cables = decodeJSON[[]domain.OutputCable](t, raw)
	// Half a group may not go, and one side may not carry an item of its own.
	if status, raw = doJSON(t, http.MethodPost, url, map[string]any{"seen": cables, "remove": []int64{cables[0].ID}}); status != http.StatusConflict {
		t.Errorf("removing L alone: %d %s, want 409", status, raw)
	}
	one := cables[1]
	one.CableItemID = &rig.trs
	if status, raw = doJSON(t, http.MethodPost, url, map[string]any{"seen": cables, "set": []any{one}}); status != http.StatusBadRequest {
		t.Errorf("an item on one side: %d %s, want 400", status, raw)
	}
	// Mono into a stereo jack stays refused, in the same words.
	status, raw = doJSON(t, http.MethodPost, url, map[string]any{"seen": cables, "add": []any{add(leg("stagebox", rig.stageGrid.ID, 0, "device", rig.phones.ID, 0))}})
	if status != http.StatusConflict || !strings.Contains(string(raw), "is mono and Drum phones In is a stereo jack") {
		t.Errorf("mono into stereo: %d %s", status, raw)
	}
}

// Two channels on one jack: each resolves the jack in the console export,
// and nothing about the second one changes what the first reads.
func TestSharedJackReadsFromBothChannels(t *testing.T) {
	f, desk := newDeskFixture(t)
	f.switchTo(desk, "m32", true)
	base := fmt.Sprintf("%s/events/%d", f.base, f.eventID)
	source := post[domain.InputSource](t, base+"/input-sources", map[string]any{"name": "Bass", "kind": "line", "connector_type": "xlr", "width": "mono"})
	post[domain.InputCable](t, base+"/input-cables", leg("source", source.ID, 0, "console_local", desk.ID, 4))
	for i, name := range []string{"Clean", "Dirty"} {
		channel := f.mustAddChannel(map[string]any{"channel_number": i + 1, "channel_name": name})
		post[domain.InputCable](t, base+"/input-cables", leg("console_local", desk.ID, 4, "channel", channel.ID, 0))
	}
	response, err := httpClient.Get(exportURL(f, desk.ID, "", false))
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = response.Body.Close() }()
	body, _ := io.ReadAll(response.Body)
	found := false
	for _, line := range strings.Split(string(body), "\n") {
		if strings.HasPrefix(line, "/config/userrout/in ") {
			found = true
			if codes := strings.Fields(line); codes[1] != "5" || codes[2] != "5" {
				t.Errorf("user in 1 and 2 = %s and %s, want LOCAL 5 for both", codes[1], codes[2])
			}
		}
	}
	if !found {
		t.Errorf("no user in routing in the scene: %d", response.StatusCode)
	}
}

func TestSharedJackCableIsBilledOnce(t *testing.T) {
	rig := seedMatrixRig(t)
	plug := map[string]any{"legs": []any{leg("source", rig.source.ID, 0, "stagebox", rig.box.ID, 0)}, "cable_item_id": rig.xlr}
	if status, raw := rig.batch(t, map[string]any{"add": []any{plug, add(rig.route(0, 0)), add(rig.route(0, 1))}}); status != http.StatusOK {
		t.Fatalf("patch: %d %s", status, raw)
	}
	status, raw := doJSON(t, http.MethodGet, rig.base+"/rentals", nil)
	if status != http.StatusOK {
		t.Fatalf("GET rentals: %d %s", status, raw)
	}
	for _, line := range decodeJSON[domain.RentalSummary](t, raw).Items {
		if line.InventoryItemID == rig.xlr && line.QuantityAudio != 1 {
			t.Errorf("XLR counted %d times, want 1", line.QuantityAudio)
		}
	}
}

func TestCableBatchRefusesOneCableTwice(t *testing.T) {
	rig := seedMatrixRig(t)
	one := post[domain.InputCable](t, rig.base+"/input-cables", rig.route(0, 0))
	seen := rig.cables(t)
	for name, body := range map[string]map[string]any{
		"set twice":    {"seen": seen, "set": []any{one, one}},
		"remove twice": {"seen": seen, "remove": []any{one.ID, one.ID}},
	} {
		if status, raw := rig.batch(t, body); status != http.StatusBadRequest {
			t.Errorf("%s: %d %s, want 400", name, status, raw)
		}
	}
	if got := rig.routes(t); got != "0>0" {
		t.Errorf("a refused batch wrote: %s", got)
	}
}
