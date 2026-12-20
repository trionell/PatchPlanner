package api

import (
	"fmt"
	"net/http"
	"strings"
	"testing"

	"github.com/trionell/patchplanner/internal/domain"
)

func (f *deskFixture) mixRoutes(desk domain.Console) []domain.DeskRoute {
	out := []domain.DeskRoute{}
	for _, route := range f.patch().Routes {
		if route.ConsoleID == desk.ID && route.DstKind == domain.PortMix {
			out = append(out, route)
		}
	}
	return out
}

func (f *deskFixture) routeBatch(desk domain.Console, body map[string]any) (int, []byte) {
	if _, ok := body["seen"]; !ok {
		body["seen"] = f.mixRoutes(desk)
	}
	return doJSON(f.t, http.MethodPost, fmt.Sprintf("%s/%d/routes/batch", f.consoles, desk.ID), body)
}

func channelInto(channel, mix int64) domain.DeskRoute {
	return domain.DeskRoute{SrcKind: domain.PortChannel, SrcID: channel, DstKind: domain.PortMix, DstID: mix}
}

func into(routes []domain.DeskRoute, mix int64) []int64 {
	var ids []int64
	for _, route := range routes {
		if route.DstID == mix {
			ids = append(ids, route.SrcID)
		}
	}
	return ids
}

func TestRouteBatchAddsAndMovesInOneSave(t *testing.T) {
	f, desk := newDeskFixture(t)
	f.switchTo(desk, "m32", true)
	mon1 := f.mustAddMix(desk, "monitor", "mono")
	mon2 := f.mustAddMix(desk, "monitor", "mono")
	kick := f.mustAddChannel(map[string]any{"channel_number": 1, "channel_name": "Kick"})
	snare := f.mustAddChannel(map[string]any{"channel_number": 2, "channel_name": "Snare"})

	status, raw := f.routeBatch(desk, map[string]any{"add": []domain.DeskRoute{channelInto(kick.ID, mon1.ID), channelInto(snare.ID, mon1.ID)}})
	if status != http.StatusOK {
		t.Fatalf("add: %d %s", status, raw)
	}
	saved := decodeJSON[[]domain.DeskRoute](t, raw)
	if got := into(saved, mon1.ID); len(got) != 2 {
		t.Fatalf("Mon 1 sources = %v, want Kick and Snare", got)
	}

	// Both one mix over: the rows keep their ids.
	var set []domain.DeskRoute
	for _, route := range saved {
		if route.DstID == mon1.ID {
			route.DstID = mon2.ID
			set = append(set, route)
		}
	}
	status, raw = f.routeBatch(desk, map[string]any{"set": set})
	if status != http.StatusOK {
		t.Fatalf("move: %d %s", status, raw)
	}
	after := f.mixRoutes(desk)
	if len(into(after, mon1.ID)) != 0 || len(into(after, mon2.ID)) != 2 {
		t.Errorf("after the move Mon 1 %v, Mon 2 %v", into(after, mon1.ID), into(after, mon2.ID))
	}
}

func TestRouteBatchIsStaleWhenTheDeskChanged(t *testing.T) {
	f, desk := newDeskFixture(t)
	mon := f.mustAddMix(desk, "monitor", "mono")
	kick := f.mustAddChannel(map[string]any{"channel_number": 1})
	seen := f.mixRoutes(desk)
	if status, raw := f.setSources(mon, channelSource(kick.ID)); status != http.StatusOK {
		t.Fatalf("set sources: %d %s", status, raw)
	}
	status, raw := f.routeBatch(desk, map[string]any{"seen": seen, "remove": []int64{}})
	if status != http.StatusConflict || !strings.Contains(string(raw), `"stale":true`) {
		t.Errorf("stale batch: %d %s", status, raw)
	}
}

func TestRouteBatchRefusesWhatTheDeskCannotRoute(t *testing.T) {
	f, desk := newDeskFixture(t)
	f.switchTo(desk, "m32", true)
	matrix := f.mustAddMix(desk, "matrix", "mono")
	bus := f.mustAddMix(desk, "subgroup", "mono")
	kick := f.mustAddChannel(map[string]any{"channel_number": 1})
	before := f.mixRoutes(desk)

	cases := []struct {
		name  string
		route domain.DeskRoute
		want  string
	}{
		{"channel into an X32 matrix", channelInto(kick.ID, matrix.ID), "not channels"},
		{"a mix into itself", domain.DeskRoute{SrcKind: domain.PortMix, SrcID: bus.ID, DstKind: domain.PortMix, DstID: bus.ID}, "itself"},
		{"a channel off the desk", channelInto(99999, bus.ID), "not on this desk"},
	}
	for _, c := range cases {
		status, raw := f.routeBatch(desk, map[string]any{"add": []domain.DeskRoute{c.route}})
		if status != http.StatusBadRequest || !strings.Contains(string(raw), c.want) {
			t.Errorf("%s: %d %s", c.name, status, raw)
		}
	}
	status, raw := f.routeBatch(desk, map[string]any{"add": []domain.DeskRoute{channelInto(kick.ID, bus.ID), channelInto(kick.ID, bus.ID)}})
	if status != http.StatusBadRequest || !strings.Contains(string(raw), "same source") {
		t.Errorf("one route twice: %d %s", status, raw)
	}
	if after := f.mixRoutes(desk); len(after) != len(before) {
		t.Errorf("a refused batch wrote: %d routes, had %d", len(after), len(before))
	}
}

func TestRouteBatchKeepsAnLV1MatrixToTwelve(t *testing.T) {
	f, desk := newDeskFixture(t)
	f.switchTo(desk, "lv1_64", true)
	matrix := f.mustAddMix(desk, "matrix", "mono")
	var adds []domain.DeskRoute
	for n := 1; n <= 13; n++ {
		adds = append(adds, channelInto(f.mustAddChannel(map[string]any{"channel_number": n}).ID, matrix.ID))
	}
	if status, raw := f.routeBatch(desk, map[string]any{"add": adds}); status != http.StatusConflict || !strings.Contains(string(raw), "12 sources") {
		t.Errorf("13 sources: %d %s", status, raw)
	}
	if status, raw := f.routeBatch(desk, map[string]any{"add": adds[:12]}); status != http.StatusOK {
		t.Errorf("12 sources: %d %s", status, raw)
	}
}

func TestRouteBatchRefusesOneRouteTwice(t *testing.T) {
	f, desk := newDeskFixture(t)
	f.mustAddChannel(map[string]any{"channel_number": 1})
	routes := f.mixRoutes(desk)
	if len(routes) == 0 {
		t.Fatal("a new channel should be on Main LR")
	}
	id := routes[0].ID
	if status, raw := f.routeBatch(desk, map[string]any{"remove": []int64{id, id}}); status != http.StatusBadRequest {
		t.Errorf("remove twice: %d %s", status, raw)
	}
	if status, raw := f.routeBatch(desk, map[string]any{"set": []domain.DeskRoute{routes[0], routes[0]}}); status != http.StatusBadRequest {
		t.Errorf("set twice: %d %s", status, raw)
	}
	if status, raw := f.routeBatch(desk, map[string]any{"remove": []int64{id}}); status != http.StatusOK {
		t.Errorf("remove once: %d %s", status, raw)
	}
}

func TestRouteBatchLetsAnOverfullMatrixBeEmptied(t *testing.T) {
	f, desk := newDeskFixture(t)
	f.switchTo(desk, "m32", true)
	matrix := f.mustAddMix(desk, "matrix", "mono")
	other := f.mustAddMix(desk, "matrix", "mono")
	lr := mainOf(f.patch(), desk, 1)
	var buses []domain.DeskRoute
	for i := 0; i < 13; i++ {
		bus := f.mustAddMix(desk, "subgroup", "mono")
		buses = append(buses, domain.DeskRoute{SrcKind: domain.PortMix, SrcID: bus.ID, DstKind: domain.PortMix, DstID: matrix.ID})
	}
	if status, raw := f.routeBatch(desk, map[string]any{"add": buses}); status != http.StatusOK {
		t.Fatalf("13 buses on an M32 matrix: %d %s", status, raw)
	}
	// The switch keeps the 13 routes the LV1 would refuse.
	f.switchTo(desk, "lv1_64", true)
	routes := f.mixRoutes(desk)
	var one int64
	for _, route := range routes {
		if route.DstID == matrix.ID {
			one = route.ID
			break
		}
	}
	if one == 0 {
		t.Skip("the switch did not keep the matrix routes")
	}
	if n := len(into(routes, matrix.ID)); n <= 12 {
		t.Skipf("the switch left %d sources", n)
	}
	if status, raw := f.routeBatch(desk, map[string]any{"add": []domain.DeskRoute{{SrcKind: domain.PortMix, SrcID: lr.ID, DstKind: domain.PortMix, DstID: other.ID}}}); status != http.StatusOK {
		t.Errorf("an unrelated matrix: %d %s", status, raw)
	}
	if status, raw := f.routeBatch(desk, map[string]any{"remove": []int64{one}}); status != http.StatusOK {
		t.Errorf("a removal from the full matrix: %d %s", status, raw)
	}
}
